import { Inject, Injectable, NgZone, OnDestroy, Optional, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { toObservable } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { APP_CAPABILITIES, AppCapabilities } from '../config/app-capabilities';
import { PGliteWebBridgeService } from './pglite-web-bridge.service';

export interface NembusEngineStartOptions {
  cloudBaseUrl?: string;
  grpcAddress?: string;
  dbName?: string;
  forceRestart?: boolean;
}

export interface NembusEngineStatus {
  running: boolean;
  port: number;
  baseUrl?: string;
  localToken: string;
}

export type MobileEngineStatus = NembusEngineStatus;

export interface NembusEnginePluginInterface {
  start(options?: NembusEngineStartOptions): Promise<NembusEngineStatus>;
  stop(): Promise<void>;
  getStatus(): Promise<NembusEngineStatus>;
  setSecureItem(options: { key: string; value: string }): Promise<void>;
  getSecureItem(options: { key: string }): Promise<{ value: string | null }>;
  removeSecureItem(options: { key: string }): Promise<void>;
  addListener?(
    eventName: 'engineRestarted',
    listenerFunc: (status: MobileEngineStatus) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

interface CapacitorGlobal {
  Plugins?: {
    NembusEngine?: NembusEnginePluginInterface;
  };
  isNativePlatform?: () => boolean;
}

const JWT_STORAGE_KEY = 'nembus_mobile_jwt';
const HEALTH_CHECK_TIMEOUT_MS = 3500;

@Injectable({ providedIn: 'root' })
export class MobileEngineService implements OnDestroy {
  readonly baseUrl = signal<string>(this.normalizeBaseUrl(environment.baseUrl || 'http://127.0.0.1:8080'));
  readonly localToken = signal<string>('');
  readonly port = signal<number>(this.extractPort(environment.baseUrl || 'http://127.0.0.1:8080'));
  readonly isReady = signal<boolean>(false);
  readonly isOnline = signal<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  readonly requiresOnlineReauth = signal<boolean>(false);
  readonly offlineOnlyNotice = signal<string | null>(null);
  readonly isNativeRuntime = signal<boolean>(false);

  readonly baseUrl$: Observable<string> = toObservable(this.baseUrl);
  readonly localToken$: Observable<string> = toObservable(this.localToken);
  readonly port$: Observable<number> = toObservable(this.port);
  readonly isReady$: Observable<boolean> = toObservable(this.isReady);
  readonly isOnline$: Observable<boolean> = toObservable(this.isOnline);
  readonly requiresOnlineReauth$: Observable<boolean> = toObservable(this.requiresOnlineReauth);
  readonly offlineOnlyNotice$: Observable<string | null> = toObservable(this.offlineOnlyNotice);

  private cachedJwt: string | null = null;
  private initialized = false;
  private initInFlight: Promise<void> | null = null;
  private healthCheckInFlight: Promise<boolean> | null = null;
  private listenersAttached = false;
  private engineRestartedHandle: { remove: () => Promise<void> } | null = null;

  private readonly onOnline = () => {
    this.ngZone.run(() => {
      this.isOnline.set(true);
      this.offlineOnlyNotice.set(null);
    });
  };

  private readonly onOffline = () => {
    this.ngZone.run(() => {
      this.isOnline.set(false);
    });
  };

  private readonly onVisibilityChange = () => {
    if (this.document.visibilityState === 'visible') {
      void this.ensureHealthy();
    }
  };

  constructor(
    private readonly ngZone: NgZone,
    @Inject(DOCUMENT) private readonly document: Document,
    @Optional() @Inject(APP_CAPABILITIES) private readonly capabilities?: AppCapabilities,
    @Optional() private readonly pgliteBridge?: PGliteWebBridgeService
  ) {}

  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }
    if (this.initInFlight) {
      return this.initInFlight;
    }

    this.initInFlight = this.performInitialize().finally(() => {
      this.initInFlight = null;
    });

    return this.initInFlight;
  }

  private async performInitialize(): Promise<void> {
    this.attachLifecycleListeners();

    const plugin = this.getNativePlugin();
    this.isNativeRuntime.set(!!plugin);

    if (plugin) {
      try {
        if (plugin.addListener && !this.engineRestartedHandle) {
          this.engineRestartedHandle = await plugin.addListener('engineRestarted', (status) => {
            this.ngZone.run(() => {
              this.applyEngineStatus(status);
              if (status?.running && (status.port ?? 0) > 0 && this.pgliteBridge) {
                void this.pgliteBridge
                  .connectAndInit(status.port, status.localToken || '')
                  .then(() => this.ngZone.run(() => this.isReady.set(true)))
                  .catch((err) => {
                    console.error('[MobileEngineService] PGlite reconnect failed:', err);
                    this.ngZone.run(() => this.isReady.set(false));
                  });
              } else {
                this.isReady.set(!!status?.running && (status.port ?? 0) > 0);
              }
            });
          });
        }
        let status = await plugin.getStatus();
        if (!status?.running || !status.port) {
          status = await plugin.start({
            cloudBaseUrl: environment.cloudBaseUrl,
            grpcAddress: environment.grpcAddress,
          });
        }
        this.applyEngineStatus(status);
        if (this.pgliteBridge && status.port) {
          await this.pgliteBridge.connectAndInit(status.port, status.localToken || '');
        }
        await this.loadJwtIntoCache();
        this.isReady.set(true);
        this.initialized = true;
        return;
      } catch (err) {
        console.error('[MobileEngineService] Failed to start native NembusEngine plugin:', err);
        this.isReady.set(false);
        return;
      }
    }

    // Browser development fallback when running outside native Capacitor
    const fallbackUrl = this.normalizeBaseUrl(environment.baseUrl || 'http://127.0.0.1:8080');
    this.baseUrl.set(fallbackUrl);
    this.port.set(this.extractPort(fallbackUrl));
    this.localToken.set('');
    await this.loadJwtIntoCache();
    this.isReady.set(true);
    this.initialized = true;
  }

  async ensureHealthy(): Promise<boolean> {
    if (this.healthCheckInFlight) {
      return this.healthCheckInFlight;
    }

    this.healthCheckInFlight = this.runHealthCheck().finally(() => {
      this.healthCheckInFlight = null;
    });

    return this.healthCheckInFlight;
  }

  async stop(): Promise<void> {
    this.pgliteBridge?.disconnect();
    const plugin = this.getNativePlugin();
    if (plugin) {
      await plugin.stop();
    }
    this.isReady.set(false);
    this.initialized = false;
  }

  getCachedJwt(): string | null {
    if (this.cachedJwt) {
      return this.cachedJwt;
    }
    if (!this.getNativePlugin() && typeof sessionStorage !== 'undefined') {
      const stored = sessionStorage.getItem(JWT_STORAGE_KEY);
      if (stored) {
        this.cachedJwt = stored;
        return stored;
      }
    }
    return null;
  }

  async getJwt(): Promise<string | null> {
    const plugin = this.getNativePlugin();
    if (plugin) {
      try {
        const result = await plugin.getSecureItem({ key: JWT_STORAGE_KEY });
        this.cachedJwt = result?.value ?? null;
        return this.cachedJwt;
      } catch (err) {
        console.error('[MobileEngineService] Failed to read JWT from native secure storage:', err);
        return this.cachedJwt;
      }
    }

    if (typeof sessionStorage !== 'undefined') {
      this.cachedJwt = sessionStorage.getItem(JWT_STORAGE_KEY);
    }
    return this.cachedJwt;
  }

  async setJwt(token: string): Promise<void> {
    const trimmed = (token || '').trim();
    if (!trimmed) {
      await this.clearJwt();
      return;
    }

    const plugin = this.getNativePlugin();
    if (plugin) {
      await plugin.setSecureItem({ key: JWT_STORAGE_KEY, value: trimmed });
      this.cachedJwt = trimmed;
      this.requiresOnlineReauth.set(false);
      return;
    }

    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(JWT_STORAGE_KEY, trimmed);
    }
    this.cachedJwt = trimmed;
    this.requiresOnlineReauth.set(false);
  }

  async clearJwt(): Promise<void> {
    this.cachedJwt = null;

    const plugin = this.getNativePlugin();
    if (plugin) {
      await plugin.removeSecureItem({ key: JWT_STORAGE_KEY });
      return;
    }

    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(JWT_STORAGE_KEY);
    }
  }

  markRequiresOnlineReauth(required = true): void {
    this.requiresOnlineReauth.set(required);
  }

  markOfflineOnlyNotice(message: string | null): void {
    this.offlineOnlyNotice.set(message);
  }

  ngOnDestroy(): void {
    this.detachLifecycleListeners();
    if (this.engineRestartedHandle) {
      const handle = this.engineRestartedHandle;
      this.engineRestartedHandle = null;
      void handle.remove();
    }
  }

  private async runHealthCheck(): Promise<boolean> {
    if (this.capabilities && !this.capabilities.usesLocalEngine) {
      return true;
    }

    const healthy = await this.pingHealthEndpoint(this.baseUrl(), this.localToken());
    if (healthy) {
      this.isReady.set(true);
      return true;
    }

    const plugin = this.getNativePlugin();
    if (!plugin) {
      return false;
    }

    try {
      try {
        await plugin.stop();
      } catch {
        // Proceed with force restart even if stop fails on an already-dead socket
      }
      const restarted = await plugin.start({
        cloudBaseUrl: environment.cloudBaseUrl,
        grpcAddress: environment.grpcAddress,
        forceRestart: true,
      });
      this.applyEngineStatus(restarted);
      if (this.pgliteBridge && restarted.port) {
        await this.pgliteBridge.connectAndInit(restarted.port, restarted.localToken || '');
      }
      const recovered = await this.pingHealthEndpoint(this.baseUrl(), this.localToken());
      this.isReady.set(recovered);
      return recovered;
    } catch (err) {
      console.error('[MobileEngineService] Engine restart after failed health check failed:', err);
      this.isReady.set(false);
      return false;
    }
  }

  private async pingHealthEndpoint(baseUrl: string, token: string): Promise<boolean> {
    if (typeof fetch !== 'function') {
      return false;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS)
      : null;

    try {
      const headers: Record<string, string> = {};
      if (token) {
        headers['X-Local-Engine-Token'] = token;
      }
      const response = await fetch(`${this.normalizeBaseUrl(baseUrl)}/health`, {
        method: 'GET',
        headers,
        signal: controller?.signal,
      });
      return response.ok;
    } catch {
      return false;
    } finally {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    }
  }

  private async loadJwtIntoCache(): Promise<void> {
    await this.getJwt();
  }

  private applyEngineStatus(status: NembusEngineStatus): void {
    const resolvedPort = status.port || 8080;
    const resolvedBaseUrl = this.normalizeBaseUrl(
      status.baseUrl || `http://127.0.0.1:${resolvedPort}`
    );
    this.port.set(resolvedPort);
    this.baseUrl.set(resolvedBaseUrl);
    this.localToken.set(status.localToken || '');
  }

  private getNativePlugin(): NembusEnginePluginInterface | null {
    if (typeof window === 'undefined') {
      return null;
    }
    const capacitor = (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor;
    return capacitor?.Plugins?.NembusEngine ?? null;
  }

  private attachLifecycleListeners(): void {
    if (this.listenersAttached || typeof window === 'undefined') {
      return;
    }
    window.addEventListener('online', this.onOnline);
    window.addEventListener('offline', this.onOffline);
    this.document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.listenersAttached = true;
  }

  private detachLifecycleListeners(): void {
    if (!this.listenersAttached || typeof window === 'undefined') {
      return;
    }
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('offline', this.onOffline);
    this.document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.listenersAttached = false;
  }

  private normalizeBaseUrl(url: string): string {
    return (url || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  }

  private extractPort(url: string): number {
    try {
      const parsed = new URL(url);
      if (parsed.port) {
        return Number(parsed.port);
      }
      return parsed.protocol === 'https:' ? 443 : 80;
    } catch {
      return 8080;
    }
  }
}
