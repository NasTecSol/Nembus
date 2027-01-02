import { isLoopbackBase } from '../utils/local-engine';
import { Inject, Injectable, OnDestroy, Optional } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { MobileEngineService } from './mobile-engine.service';

export type MobilePlatform = 'ios' | 'android' | 'web' | 'unknown';
export type MobileEventCategory =
  | 'lifecycle'
  | 'navigation'
  | 'checkout'
  | 'hardware'
  | 'sync'
  | 'auth'
  | 'error'
  | 'custom';

export interface MobileAnalyticsEventPayload {
  name: string;
  category?: MobileEventCategory;
  status?: 'ok' | 'error' | 'cancelled' | 'offline' | 'online' | 'info';
  platform?: MobilePlatform;
  app_version?: string;
  screen?: string;
  tenant_slug?: string;
  duration_ms?: number;
  mode?: string;
  payment_method?: string;
  transport?: string;
  offline?: boolean;
  error_type?: string;
  error_message?: string;
  stack?: string;
  properties?: Record<string, unknown>;
}

interface CapacitorPlatformGlobal {
  getPlatform?: () => string;
}

const MAX_QUEUE_SIZE = 200;
const FLUSH_BATCH_SIZE = 15;
const FLUSH_DEBOUNCE_MS = 5000;

@Injectable({ providedIn: 'root' })
export class MobileAnalyticsService implements OnDestroy {
  private readonly queue: MobileAnalyticsEventPayload[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private flushInFlight: Promise<void> | null = null;
  private listenersAttached = false;
  private currentScreen = '';
  private appVersion = '1.0.0';

  private readonly onVisibilityChange = () => {
    if (this.document?.visibilityState === 'hidden') {
      void this.flush();
    }
  };

  private readonly onPageHide = () => {
    void this.flush();
  };

  private readonly onWindowError = (event: ErrorEvent) => {
    this.trackError(event.error ?? event.message, {
      errorType: 'window_error',
      screen: this.currentScreen,
    });
  };

  private readonly onUnhandledRejection = (event: PromiseRejectionEvent) => {
    this.trackError(event.reason, {
      errorType: 'unhandled_rejection',
      screen: this.currentScreen,
    });
  };

  constructor(
    @Optional() private readonly mobileEngine?: MobileEngineService,
    @Optional() @Inject(DOCUMENT) private readonly document?: Document
  ) {}

  initialize(appVersion?: string): void {
    if (appVersion) {
      this.appVersion = appVersion;
    }
    this.attachGlobalListeners();
    this.track({
      name: 'app_launch',
      category: 'lifecycle',
      status: 'ok',
    });
  }

  detectPlatform(): MobilePlatform {
    if (typeof window !== 'undefined') {
      const cap = (window as unknown as { Capacitor?: CapacitorPlatformGlobal }).Capacitor;
      const p = cap?.getPlatform?.()?.toLowerCase();
      if (p === 'ios' || p === 'android' || p === 'web') {
        return p;
      }
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
      if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')) {
        return 'ios';
      }
      if (ua.includes('android')) {
        return 'android';
      }
      return 'web';
    }
    return 'unknown';
  }

  track(event: MobileAnalyticsEventPayload): void {
    if (!event?.name) {
      return;
    }

    const enriched: MobileAnalyticsEventPayload = {
      ...event,
      platform: event.platform ?? this.detectPlatform(),
      app_version: event.app_version ?? this.appVersion,
      screen: event.screen ?? (this.currentScreen || this.resolveCurrentPath()),
      tenant_slug: event.tenant_slug ?? this.resolveTenantSlug(),
    };

    if (this.queue.length >= MAX_QUEUE_SIZE) {
      this.queue.shift();
    }
    this.queue.push(enriched);

    if (event.category === 'error' || this.queue.length >= FLUSH_BATCH_SIZE) {
      void this.flush();
    } else {
      this.scheduleFlush();
    }
  }

  trackScreenView(screen: string): void {
    const clean = (screen || '').split('?')[0] || '/';
    this.currentScreen = clean;
    this.track({
      name: 'screen_view',
      category: 'navigation',
      status: 'ok',
      screen: clean,
    });
  }

  trackCheckout(options: {
    mode: 'retail' | 'restaurant';
    paymentMethod: string;
    offline: boolean;
    status: 'ok' | 'error';
    total?: number;
  }): void {
    this.track({
      name: options.status === 'ok' ? 'checkout_completed' : 'checkout_failed',
      category: 'checkout',
      status: options.status,
      mode: options.mode,
      payment_method: options.paymentMethod,
      offline: options.offline,
      properties: options.total !== undefined ? { total: options.total } : undefined,
    });
  }

  trackPrint(options: {
    transport: 'bluetooth' | 'lan';
    status: 'ok' | 'error';
    durationMs?: number;
    errorMessage?: string;
  }): void {
    this.track({
      name: 'receipt_printed',
      category: 'hardware',
      status: options.status,
      transport: options.transport,
      duration_ms: options.durationMs,
      error_message: options.errorMessage,
    });
  }

  trackBarcodeScan(status: 'ok' | 'error'): void {
    this.track({
      name: 'barcode_scanned',
      category: 'hardware',
      status,
    });
  }

  trackNetworkChange(online: boolean): void {
    this.track({
      name: 'network_transition',
      category: 'lifecycle',
      status: online ? 'online' : 'offline',
      offline: !online,
    });
  }

  trackReauthPrompt(): void {
    this.track({
      name: 'reauth_prompted',
      category: 'auth',
      status: 'info',
    });
  }

  trackError(
    error: unknown,
    context?: { errorType?: string; screen?: string }
  ): void {
    const errObj = error instanceof Error ? error : null;
    const errorType =
      context?.errorType ||
      errObj?.name ||
      (typeof error === 'object' && error !== null ? 'ErrorObject' : 'UnknownError');
    const errorMessage = this.formatErrorMessage(error, errObj);
    const stack = errObj?.stack ? errObj.stack.slice(0, 2000) : undefined;

    this.track({
      name: 'ui_error',
      category: 'error',
      status: 'error',
      screen: context?.screen ?? this.currentScreen,
      error_type: errorType,
      error_message: errorMessage.slice(0, 1000),
      stack,
    });
  }

  private formatErrorMessage(error: unknown, errObj: Error | null): string {
    if (errObj?.message) {
      return errObj.message;
    }
    if (typeof error === 'string') {
      return error;
    }
    if (error && typeof error === 'object') {
      const rec = error as Record<string, any>;
      if (rec['rejection'] && rec['rejection'] !== error) {
        const inner = rec['rejection'];
        return this.formatErrorMessage(inner, inner instanceof Error ? inner : null);
      }
      const nested = rec['error'];
      const msg =
        (typeof rec['message'] === 'string' && rec['message']) ||
        (typeof nested?.message === 'string' && nested.message) ||
        (typeof nested === 'string' && nested) ||
        (typeof rec['statusText'] === 'string' && rec['status'] !== undefined
          ? `HTTP ${rec['status']} ${rec['statusText']}${rec['url'] ? ` (${rec['url']})` : ''}`
          : '');
      if (msg) {
        return msg;
      }
      try {
        const seen = new WeakSet<object>();
        const serialized = JSON.stringify(error, (_k, v) => {
          if (v && typeof v === 'object') {
            if (seen.has(v)) {
              return '[Circular]';
            }
            seen.add(v);
          }
          return v;
        });
        if (serialized && serialized !== '{}') {
          return serialized;
        }
      } catch {
        // Fall through to descriptor fallback
      }
      const ctor = rec['constructor']?.name;
      const keys = Object.keys(rec).slice(0, 8);
      if (ctor && ctor !== 'Object') {
        return keys.length ? `${ctor} {${keys.join(', ')}}` : ctor;
      }
      return keys.length ? `Object {${keys.join(', ')}}` : 'Unknown object error';
    }
    return String(error ?? 'Unknown error');
  }

  async flush(): Promise<void> {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    if (this.queue.length === 0) {
      return;
    }
    if (this.flushInFlight) {
      return this.flushInFlight;
    }

    const baseUrl = this.mobileEngine?.baseUrl?.() || '';
    const token = this.mobileEngine?.localToken?.() || '';
    if (!baseUrl || typeof fetch !== 'function') {
      return;
    }
    // Telemetry is a local-engine route; never send it to the cloud origin.
    if (!isLoopbackBase(baseUrl)) {
      this.queue.length = 0;
      return;
    }

    const batch = this.queue.splice(0, FLUSH_BATCH_SIZE);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['X-Local-Engine-Token'] = token;
    }
    const tenantSlug = this.resolveTenantSlug();
    if (tenantSlug) {
      headers['x-tenant-id'] = tenantSlug;
    }

    this.flushInFlight = fetch(`${baseUrl.replace(/\/+$/, '')}/api/mobile/telemetry/events`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ events: batch }),
      keepalive: true,
    })
      .then((res) => {
        if (!res.ok) {
          this.requeue(batch);
        }
      })
      .catch(() => {
        this.requeue(batch);
      })
      .finally(() => {
        this.flushInFlight = null;
        if (this.queue.length > 0 && this.flushTimer === null) {
          this.scheduleFlush();
        }
      });

    return this.flushInFlight;
  }

  getQueuedCount(): number {
    return this.queue.length;
  }

  ngOnDestroy(): void {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.detachGlobalListeners();
    void this.flush();
  }

  private scheduleFlush(): void {
    if (this.flushTimer !== null) {
      return;
    }
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, FLUSH_DEBOUNCE_MS);
  }

  private requeue(batch: MobileAnalyticsEventPayload[]): void {
    if (batch.length === 0) {
      return;
    }
    const available = MAX_QUEUE_SIZE - this.queue.length;
    if (available <= 0) {
      return;
    }
    this.queue.unshift(...batch.slice(0, available));
  }

  private attachGlobalListeners(): void {
    if (this.listenersAttached || typeof window === 'undefined') {
      return;
    }
    this.listenersAttached = true;
    this.document?.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('pagehide', this.onPageHide);
    window.addEventListener('error', this.onWindowError);
    window.addEventListener('unhandledrejection', this.onUnhandledRejection);
  }

  private detachGlobalListeners(): void {
    if (!this.listenersAttached || typeof window === 'undefined') {
      return;
    }
    this.listenersAttached = false;
    this.document?.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('error', this.onWindowError);
    window.removeEventListener('unhandledrejection', this.onUnhandledRejection);
  }

  private resolveTenantSlug(): string {
    try {
      return (
        localStorage.getItem('last_cloned_tenant') ||
        localStorage.getItem('tenantId') ||
        ''
      ).trim();
    } catch {
      return '';
    }
  }

  private resolveCurrentPath(): string {
    if (typeof window !== 'undefined' && window.location) {
      return window.location.pathname || '/';
    }
    return '/';
  }
}
