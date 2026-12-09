import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Observable, Subscription, catchError, interval, of, switchMap, tap } from 'rxjs';

export type MobileCloneStatus = 'idle' | 'running' | 'completed' | 'failed';

export interface MobileCloneRequest {
  tenantSlug?: string;
  storeId?: number | string;
  force?: boolean;
  authToken?: string;
}

export interface MobileCloneStatusPayload {
  status?: string;
  progress?: number;
  recordsRestored?: number;
  records_restored?: number;
  deltaPulled?: number;
  delta_pulled?: number;
  error?: string | null;
  message?: string | null;
}

interface WrappedApiResponse<T> {
  code?: number;
  message?: string;
  data?: T;
}

export const MOBILE_CLONE_POLL_INTERVAL_MS = 1000;

@Injectable({ providedIn: 'root' })
export class MobileCloneService {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);

  readonly status = signal<MobileCloneStatus>('idle');
  readonly progress = signal<number>(0);
  readonly recordsRestored = signal<number>(0);
  readonly deltaPulled = signal<number>(0);
  readonly error = signal<string | null>(null);
  readonly isCloning = computed<boolean>(() => this.status() === 'running');

  private pollSub: Subscription | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.stopPolling();
    });
  }

  startClone(request: MobileCloneRequest = {}): Observable<MobileCloneStatusPayload> {
    this.stopPolling();
    this.status.set('running');
    this.progress.set(0);
    this.recordsRestored.set(0);
    this.deltaPulled.set(0);
    this.error.set(null);

    const payload: Record<string, unknown> = { tenant_slug: request.tenantSlug };
    if (request.storeId !== undefined) payload['store_id'] = request.storeId;
    if (request.force !== undefined) payload['force'] = request.force;

    const options = request.authToken?.trim()
      ? { headers: { Authorization: `Bearer ${request.authToken.trim()}` } }
      : undefined;

    return this.http
      .post<WrappedApiResponse<MobileCloneStatusPayload> | MobileCloneStatusPayload>(
        '/api/mobile/clone',
        payload,
        options
      )
      .pipe(
        switchMap((raw) => {
          const payload = this.unwrapPayload(raw);
          this.applyPayload(payload, 'running');
          if (this.status() === 'running') {
            this.beginPolling();
          }
          return of(payload);
        }),
        catchError((err: unknown) => {
          const message = this.extractErrorMessage(err, 'Failed to start mobile database clone.');
          this.status.set('failed');
          this.error.set(message);
          this.stopPolling();
          return of({ status: 'failed', error: message } as MobileCloneStatusPayload);
        })
      );
  }

  refreshStatus(): Observable<MobileCloneStatusPayload> {
    return this.fetchStatusOnce().pipe(
      tap(() => {
        if (this.status() === 'running' && !this.pollSub) {
          this.beginPolling();
        }
      })
    );
  }

  stopPolling(): void {
    if (this.pollSub) {
      this.pollSub.unsubscribe();
      this.pollSub = null;
    }
  }

  reset(): void {
    this.stopPolling();
    this.status.set('idle');
    this.progress.set(0);
    this.recordsRestored.set(0);
    this.deltaPulled.set(0);
    this.error.set(null);
  }

  private beginPolling(): void {
    this.stopPolling();
    this.pollSub = interval(MOBILE_CLONE_POLL_INTERVAL_MS)
      .pipe(switchMap(() => this.fetchStatusOnce()))
      .subscribe();
  }

  private fetchStatusOnce(): Observable<MobileCloneStatusPayload> {
    return this.http
      .get<WrappedApiResponse<MobileCloneStatusPayload> | MobileCloneStatusPayload>(
        '/api/mobile/clone/status'
      )
      .pipe(
        switchMap((raw) => {
          const payload = this.unwrapPayload(raw);
          this.applyPayload(payload, this.status());
          if (this.status() === 'completed' || this.status() === 'failed' || this.status() === 'idle') {
            this.stopPolling();
          }
          return of(payload);
        }),
        catchError((err: unknown) => {
          const message = this.extractErrorMessage(err, 'Failed to check mobile database clone status.');
          this.status.set('failed');
          this.error.set(message);
          this.stopPolling();
          return of({ status: 'failed', error: message } as MobileCloneStatusPayload);
        })
      );
  }

  private unwrapPayload(
    raw: WrappedApiResponse<MobileCloneStatusPayload> | MobileCloneStatusPayload | null | undefined
  ): MobileCloneStatusPayload {
    if (!raw || typeof raw !== 'object') {
      return {};
    }
    const maybeWrapped = raw as WrappedApiResponse<MobileCloneStatusPayload>;
    if (maybeWrapped.data && typeof maybeWrapped.data === 'object') {
      return maybeWrapped.data;
    }
    return raw as MobileCloneStatusPayload;
  }

  private applyPayload(payload: MobileCloneStatusPayload, fallbackStatus: MobileCloneStatus): void {
    const nextStatus = this.normalizeStatus(payload.status, fallbackStatus);
    this.status.set(nextStatus);

    if (typeof payload.progress === 'number' && Number.isFinite(payload.progress)) {
      this.progress.set(Math.max(0, Math.min(100, Math.round(payload.progress))));
    } else if (nextStatus === 'completed') {
      this.progress.set(100);
    }

    const restored = payload.recordsRestored ?? payload.records_restored;
    if (typeof restored === 'number' && Number.isFinite(restored)) {
      this.recordsRestored.set(Math.max(0, Math.floor(restored)));
    }

    const delta = payload.deltaPulled ?? payload.delta_pulled;
    if (typeof delta === 'number' && Number.isFinite(delta)) {
      this.deltaPulled.set(Math.max(0, Math.floor(delta)));
    }

    if (nextStatus === 'failed') {
      this.error.set(payload.error || payload.message || 'Database clone failed.');
    } else if (nextStatus === 'completed' || nextStatus === 'running') {
      this.error.set(null);
    }
  }

  private normalizeStatus(raw: string | undefined, fallback: MobileCloneStatus): MobileCloneStatus {
    const normalized = (raw || '').trim().toLowerCase();
    if (normalized === 'running' || normalized === 'in_progress' || normalized === 'pending') {
      return 'running';
    }
    if (normalized === 'completed' || normalized === 'done' || normalized === 'success') {
      return 'completed';
    }
    if (normalized === 'failed' || normalized === 'error') {
      return 'failed';
    }
    if (normalized === 'idle') {
      return 'idle';
    }
    return fallback;
  }

  private extractErrorMessage(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      const body = err.error;
      if (typeof body === 'string' && body.trim()) {
        return body.trim();
      }
      if (body && typeof body === 'object') {
        const record = body as Record<string, unknown>;
        if (typeof record['error'] === 'string' && record['error'].trim()) {
          return record['error'].trim();
        }
        if (typeof record['message'] === 'string' && record['message'].trim()) {
          return record['message'].trim();
        }
      }
      if (err.message) {
        return err.message;
      }
    } else if (err instanceof Error && err.message) {
      return err.message;
    }
    return fallback;
  }
}
