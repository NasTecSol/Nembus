import { isLoopbackBase } from '../utils/local-engine';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, NgZone, OnDestroy, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CAPABILITIES, AppCapabilities } from '../config/app-capabilities';
import { MobileEngineService } from './mobile-engine.service';

export interface MobileSyncStatus {
  pendingCount: number;
  syncedCount: number;
  failedCount: number;
  isSyncing: boolean;
  pausedForAuth: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
}

interface RawSyncStatusPayload {
  pending_count?: number;
  synced_count?: number;
  failed_count?: number;
  pendingCount?: number;
  syncedCount?: number;
  failedCount?: number;
  pending?: number;
  synced?: number;
  failed?: number;
  is_syncing?: boolean;
  isSyncing?: boolean;
  syncing?: boolean;
  paused_for_auth?: boolean;
  pausedForAuth?: boolean;
  last_sync_at?: string | null;
  lastSyncAt?: string | null;
  last_error?: string | null;
  lastError?: string | null;
  data?: RawSyncStatusPayload;
}

const DEFAULT_POLL_INTERVAL_MS = 10_000;

@Injectable({ providedIn: 'root' })
export class MobileSyncService implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly mobileEngine = inject(MobileEngineService);
  private readonly ngZone = inject(NgZone);
  private readonly capabilities: AppCapabilities | null = inject(APP_CAPABILITIES, { optional: true });

  readonly pendingCount = signal<number>(0);
  readonly syncedCount = signal<number>(0);
  readonly failedCount = signal<number>(0);
  readonly isSyncing = signal<boolean>(false);
  readonly pausedForAuth = signal<boolean>(false);
  readonly lastSyncAt = signal<string | null>(null);
  readonly lastError = signal<string | null>(null);

  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private refreshInFlight: Promise<MobileSyncStatus> | null = null;
  private syncInFlight: Promise<MobileSyncStatus> | null = null;
  private onlineListenerAttached = false;

  private readonly onOnline = () => {
    if (!this.capabilities?.usesLocalEngine) {
      return;
    }
    this.ngZone.run(() => {
      void this.refreshStatus();
    });
  };

  constructor() {
    this.attachOnlineListener();
  }

  startPolling(intervalMs = DEFAULT_POLL_INTERVAL_MS): void {
    this.attachOnlineListener();
    void this.refreshStatus();

    if (this.pollTimer !== null) {
      return;
    }

    const safeInterval = Math.max(1000, intervalMs);
    this.pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      void this.refreshStatus();
    }, safeInterval);
  }

  stopPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async refreshStatus(): Promise<MobileSyncStatus> {
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }

    this.refreshInFlight = this.fetchStatus().finally(() => {
      this.refreshInFlight = null;
    });

    return this.refreshInFlight;
  }

  async syncNow(): Promise<MobileSyncStatus> {
    if (this.syncInFlight) {
      return this.syncInFlight;
    }

    this.syncInFlight = this.executeSyncNow().finally(() => {
      this.syncInFlight = null;
    });

    return this.syncInFlight;
  }

  private async executeSyncNow(): Promise<MobileSyncStatus> {
    this.isSyncing.set(true);
    this.lastError.set(null);

    try {
      const raw = await firstValueFrom(
        this.http.post<RawSyncStatusPayload>('/api/mobile/sync/now', {})
      );
      if (this.hasStatusFields(raw)) {
        return this.applyStatus(raw);
      }
      return await this.fetchStatus();
    } catch (err: unknown) {
      this.handleSyncError(err);
      return this.snapshot();
    } finally {
      this.isSyncing.set(false);
    }
  }

  snapshot(): MobileSyncStatus {
    return {
      pendingCount: this.pendingCount(),
      syncedCount: this.syncedCount(),
      failedCount: this.failedCount(),
      isSyncing: this.isSyncing(),
      pausedForAuth: this.pausedForAuth(),
      lastSyncAt: this.lastSyncAt(),
      lastError: this.lastError(),
    };
  }

  ngOnDestroy(): void {
    this.stopPolling();
    this.detachOnlineListener();
  }

  private async fetchStatus(): Promise<MobileSyncStatus> {
    if (!isLoopbackBase(this.mobileEngine.baseUrl())) {
      return this.snapshot();
    }
    try {
      const raw = await firstValueFrom(
        this.http.get<RawSyncStatusPayload>('/api/mobile/sync/status')
      );
      return this.applyStatus(raw);
    } catch (err: unknown) {
      this.handleSyncError(err);
      return this.snapshot();
    }
  }

  private applyStatus(raw: RawSyncStatusPayload | null | undefined): MobileSyncStatus {
    const payload = (raw?.data && typeof raw.data === 'object' ? raw.data : raw) ?? {};

    const pending = this.readCount(payload.pending_count, payload.pendingCount, payload.pending, this.pendingCount());
    const synced = this.readCount(payload.synced_count, payload.syncedCount, payload.synced, this.syncedCount());
    const failed = this.readCount(payload.failed_count, payload.failedCount, payload.failed, this.failedCount());
    const syncing = Boolean(payload.is_syncing ?? payload.isSyncing ?? payload.syncing ?? false);
    const paused = Boolean(payload.paused_for_auth ?? payload.pausedForAuth ?? false);
    const lastSync = payload.last_sync_at ?? payload.lastSyncAt ?? null;
    const lastErr = payload.last_error ?? payload.lastError ?? null;

    const wasPaused = this.pausedForAuth();

    this.pendingCount.set(pending);
    this.syncedCount.set(synced);
    this.failedCount.set(failed);
    this.isSyncing.set(syncing);
    this.pausedForAuth.set(paused);
    this.lastSyncAt.set(lastSync);
    this.lastError.set(lastErr);

    if (paused) {
      this.mobileEngine.markRequiresOnlineReauth(true);
    } else if (wasPaused) {
      this.mobileEngine.markRequiresOnlineReauth(false);
    }

    return this.snapshot();
  }

  private handleSyncError(err: unknown): void {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 401) {
        this.pausedForAuth.set(true);
        this.mobileEngine.markRequiresOnlineReauth(true);
        this.lastError.set('Cloud session expired. Sign in online to resume sync.');
        return;
      }
      const serverMsg =
        err.error && typeof err.error === 'object' && typeof err.error.message === 'string'
          ? err.error.message
          : err.message;
      this.lastError.set(serverMsg || 'Unable to reach local sync engine.');
      return;
    }

    this.lastError.set(err instanceof Error ? err.message : 'Unexpected sync error.');
  }

  private hasStatusFields(raw: RawSyncStatusPayload | null | undefined): boolean {
    const payload = (raw?.data && typeof raw.data === 'object' ? raw.data : raw) ?? {};
    return (
      payload.pending_count !== undefined ||
      payload.pendingCount !== undefined ||
      payload.pending !== undefined ||
      payload.synced_count !== undefined ||
      payload.syncedCount !== undefined ||
      payload.failed_count !== undefined ||
      payload.failedCount !== undefined ||
      payload.paused_for_auth !== undefined ||
      payload.pausedForAuth !== undefined
    );
  }

  private readCount(a?: number, b?: number, c?: number, fallback = 0): number {
    const val = a ?? b ?? c;
    return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? Math.trunc(val) : fallback;
  }

  private attachOnlineListener(): void {
    if (this.onlineListenerAttached || typeof window === 'undefined') {
      return;
    }
    window.addEventListener('online', this.onOnline);
    this.onlineListenerAttached = true;
  }

  private detachOnlineListener(): void {
    if (!this.onlineListenerAttached || typeof window === 'undefined') {
      return;
    }
    window.removeEventListener('online', this.onOnline);
    this.onlineListenerAttached = false;
  }
}
