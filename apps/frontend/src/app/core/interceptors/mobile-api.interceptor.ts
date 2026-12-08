import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { APP_CAPABILITIES } from '../config/app-capabilities';
import { MobileEngineService } from '../services/mobile-engine.service';

const OFFLINE_REQUIRED_ONLINE_CODE = 'OFFLINE_REQUIRED_ONLINE';

function normalizeBase(url?: string): string {
  return (url || '').replace(/\/+$/, '');
}

function resolveLocalEngineUrl(reqUrl: string, engineBaseUrl: string): string | null {
  const normalizedEngineBase = normalizeBase(engineBaseUrl);
  if (!normalizedEngineBase) {
    return null;
  }

  if (reqUrl === '/health' || reqUrl.startsWith('/health?') || reqUrl === '/api' || reqUrl.startsWith('/api/')) {
    return `${normalizedEngineBase}${reqUrl}`;
  }

  const envBase = normalizeBase(environment.baseUrl);
  if (envBase && reqUrl.startsWith(envBase)) {
    const suffix = reqUrl.slice(envBase.length);
    if (
      suffix === '' ||
      suffix === '/health' ||
      suffix.startsWith('/health?') ||
      suffix === '/api' ||
      suffix.startsWith('/api/')
    ) {
      return `${normalizedEngineBase}${suffix}`;
    }
  }

  try {
    if (new URL(reqUrl).origin === new URL(normalizedEngineBase).origin) {
      return reqUrl;
    }
  } catch {
    // Non-absolute URL that did not match relative local engine routes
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
  const rewrittenUrl = resolveLocalEngineUrl(req.url, mobileEngine.baseUrl());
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
        } else if (err.status === 401 && isCloudOrSyncRoute(req.url, mobileEngine.baseUrl())) {
          mobileEngine.markRequiresOnlineReauth(true);
        }
      }
      return throwError(() => err);
    })
  );
};
