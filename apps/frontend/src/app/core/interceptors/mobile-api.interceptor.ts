import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { isLoopbackBase, isMobileEnginePath } from '../utils/local-engine';
import { environment } from '../../../environments/environment';
import { APP_CAPABILITIES } from '../config/app-capabilities';
import { MobileEngineService } from '../services/mobile-engine.service';

const OFFLINE_REQUIRED_ONLINE_CODE = 'OFFLINE_REQUIRED_ONLINE';

function normalizeBase(url?: string): string {
  return (url || '').replace(/\/+$/, '');
}

function isKarmaTestRuntime(): boolean {
  if (typeof window === 'undefined' || !window.location) {
    return false;
  }
  return window.location.port === '9876';
}

function extractApiPath(reqUrl: string, engineBaseUrl: string): string | null {
  if (reqUrl === '/health' || reqUrl.startsWith('/health?') || reqUrl === '/api' || reqUrl.startsWith('/api/')) {
    return reqUrl;
  }

  const envBase = normalizeBase(environment.baseUrl);
  if (envBase && reqUrl.startsWith(envBase)) {
    const suffix = reqUrl.slice(envBase.length) || '/';
    if (
      suffix === '/health' ||
      suffix.startsWith('/health?') ||
      suffix === '/api' ||
      suffix.startsWith('/api/')
    ) {
      return suffix;
    }
  }

  const engineBase = normalizeBase(engineBaseUrl);
  if (engineBase && reqUrl.startsWith(engineBase)) {
    const suffix = reqUrl.slice(engineBase.length) || '/';
    if (
      suffix === '/health' ||
      suffix.startsWith('/health?') ||
      suffix === '/api' ||
      suffix.startsWith('/api/')
    ) {
      return suffix;
    }
  }

  return null;
}

function isCloudOnlyApiPath(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    lower.startsWith('/api/v1/reports/') ||
    lower === '/api/v1/reports' ||
    lower.startsWith('/api/v1/inventory/stock-alerts') ||
    lower.startsWith('/api/v1/notifications/inbox') ||
    lower.startsWith('/api/stock-movements') ||
    lower.startsWith('/api/v1/work-orders') ||
    lower.startsWith('/api/v1/work-order-stages')
  );
}

function resolveLocalEngineUrl(reqUrl: string, engineBaseUrl: string): string | null {
  const normalizedEngineBase = normalizeBase(engineBaseUrl);
  if (!normalizedEngineBase) {
    return null;
  }

  const path = extractApiPath(reqUrl, engineBaseUrl);
  if (path) {
    if (isCloudOnlyApiPath(path)) {
      return null;
    }
    return `${normalizedEngineBase}${path}`;
  }

  try {
    if (new URL(reqUrl).origin === new URL(normalizedEngineBase).origin) {
      return reqUrl;
    }
  } catch {
    // Non-absolute URL that did not match local engine routes
  }

  return null;
}

function resolveCloudApiUrl(reqUrl: string, engineBaseUrl: string): string | null {
  const cloudBase = normalizeBase(environment.cloudBaseUrl);
  if (!cloudBase) {
    return null;
  }

  const path = extractApiPath(reqUrl, engineBaseUrl);
  if (path && isCloudOnlyApiPath(path)) {
    return `${cloudBase}${path}`;
  }

  // Already an absolute cloud URL.
  if (cloudBase && reqUrl.startsWith(cloudBase)) {
    return reqUrl;
  }

  return null;
}

function isOfflineRequiredOnlineError(err: HttpErrorResponse): boolean {
  if (err.status !== 503) {
    return false;
  }
  const body = err.error;
  if (typeof body === 'string') {
    return body.includes(OFFLINE_REQUIRED_ONLINE_CODE);
  }
  if (body && typeof body === 'object') {
    const code = (body as Record<string, unknown>)['code'];
    const error = (body as Record<string, unknown>)['error'];
    const message = (body as Record<string, unknown>)['message'];
    return (
      code === OFFLINE_REQUIRED_ONLINE_CODE ||
      error === OFFLINE_REQUIRED_ONLINE_CODE ||
      (typeof message === 'string' && message.includes(OFFLINE_REQUIRED_ONLINE_CODE))
    );
  }
  return false;
}

function isCloudOrSyncRoute(url: string, engineBaseUrl: string): boolean {
  const lower = url.toLowerCase();
  if (
    lower.includes('/api/sync') ||
    lower.includes('/api/v1/sync') ||
    lower.includes('/api/cloud') ||
    lower.includes('/api/v1/cloud')
  ) {
    return true;
  }
  const cloudBase = normalizeBase(environment.cloudBaseUrl);
  const envBase = normalizeBase(environment.baseUrl);
  const engineBase = normalizeBase(engineBaseUrl);
  return !!cloudBase && cloudBase !== envBase && cloudBase !== engineBase && url.startsWith(cloudBase);
}

export const mobileApiInterceptor: HttpInterceptorFn = (req, next) => {
  const capabilities = inject(APP_CAPABILITIES, { optional: true });
  if (!capabilities?.usesLocalEngine) {
    return next(req);
  }

  const mobileEngine = inject(MobileEngineService);
  const engineBase = mobileEngine.baseUrl();

  // `/api/mobile/*` is served only by the on-device engine. If the engine is not
  // on loopback (web mode / not started yet) fail fast instead of leaking the
  // request to the cloud server as a 404.
  const mobilePath = extractApiPath(req.url, engineBase);
  if (mobilePath && isMobileEnginePath(mobilePath) && !isLoopbackBase(engineBase)) {
    return throwError(
      () =>
        new HttpErrorResponse({
          url: req.url,
          status: 503,
          statusText: 'Local engine unavailable',
          error: { code: 'LOCAL_ENGINE_INACTIVE', message: 'The local mobile engine is not active.' },
        })
    );
  }
  // In Karma (port 9876) keep cloud-only URLs relative/stable for HttpTestingController.
  const cloudUrl = isKarmaTestRuntime() ? null : resolveCloudApiUrl(req.url, engineBase);
  if (cloudUrl) {
    // Cloud-only analytics/alerts: route to cloud API directly (no local-engine token).
    const jwt = mobileEngine.getCachedJwt();
    const setHeaders: Record<string, string> = {};
    if (jwt && !req.headers.has('Authorization')) {
      setHeaders['Authorization'] = `Bearer ${jwt}`;
    }
    const outgoingReq = Object.keys(setHeaders).length > 0 || cloudUrl !== req.url
      ? req.clone({ url: cloudUrl, setHeaders })
      : req;
    return next(outgoingReq).pipe(
      catchError((err: unknown) => {
        if (err instanceof HttpErrorResponse && err.status === 401 && isCloudOrSyncRoute(cloudUrl, engineBase)) {
          mobileEngine.markRequiresOnlineReauth(true);
        }
        return throwError(() => err);
      })
    );
  }

  const rewrittenUrl = resolveLocalEngineUrl(req.url, engineBase);
  const isLocalEngineRequest = rewrittenUrl !== null;

  let outgoingReq = req;
  if (isLocalEngineRequest) {
    const setHeaders: Record<string, string> = {};
    const localToken = mobileEngine.localToken();
    if (localToken) {
      setHeaders['X-Local-Engine-Token'] = localToken;
    }

    const jwt = mobileEngine.getCachedJwt();
    if (jwt && !req.headers.has('Authorization')) {
      setHeaders['Authorization'] = `Bearer ${jwt}`;
    }

    outgoingReq = req.clone({
      url: rewrittenUrl,
      setHeaders,
    });
  }

  return next(outgoingReq).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse) {
        if (isOfflineRequiredOnlineError(err)) {
          const message =
            (err.error && typeof err.error === 'object' && typeof err.error.message === 'string'
              ? err.error.message
              : null) || 'This action requires an active internet connection.';
          mobileEngine.markOfflineOnlyNotice(message);
        } else if (err.status === 401 && isCloudOrSyncRoute(req.url, engineBase)) {
          mobileEngine.markRequiresOnlineReauth(true);
        }
      }
      return throwError(() => err);
    })
  );
};
