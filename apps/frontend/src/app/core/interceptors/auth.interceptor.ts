import { Injectable, Injector } from '@angular/core';
import {
  HttpEvent,
  HttpHandler,
  HttpInterceptor,
  HttpRequest,
} from '@angular/common/http';
import { Observable, catchError, from, switchMap, throwError } from 'rxjs';
import { M2mTokenService } from '../services/m2m-token.service';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  private readonly knownCloudTokens = new Map<string, string>();
  constructor(private injector: Injector) {}

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    const cloudToken = localStorage.getItem('pos_m2m_token');
    const tenantId = localStorage.getItem('last_cloned_tenant') ||
      localStorage.getItem('tenantId') || localStorage.getItem('pos_m2m_tenant_id') || '';
    const token = localStorage.getItem('token') || cloudToken;
    let authReq = req;
    const isM2mTokenRequest = req.url.includes('/api/m2m/tokens');

    if (token && !isM2mTokenRequest && !req.headers.has('Authorization') && !req.url.includes('/api/auth/login')) {
      authReq = req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
    }

    const runtimeOrigin = typeof window !== 'undefined' && window.location.origin.startsWith('http')
      ? window.location.origin
      : 'https://nembus.nashrms.com';
    const isLocalHost = typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    const cloudBase = isLocalHost ? runtimeOrigin : 'https://nembus.nashrms.com';
    const isCloudApi = (req.url.startsWith('https://nembus.nashrms.com/api/') || req.url.startsWith(`${cloudBase}/api/`) || (isLocalHost && req.url.startsWith('/api/'))) &&
      !req.url.startsWith('https://nembus.nashrms.com/api/auth/') && !req.url.startsWith(`${cloudBase}/api/auth/`) && !isM2mTokenRequest;
    const hasCloudTenant = !!tenantId && !!cloudToken &&
      localStorage.getItem('pos_m2m_tenant_id') === tenantId &&
      (!req.headers.has('x-tenant-id') || req.headers.get('x-tenant-id') === tenantId);
    if (isCloudApi && hasCloudTenant) {
      this.knownCloudTokens.set(`Bearer ${cloudToken}`, tenantId);
      // A screen may reuse headers captured before a previous request refreshed
      // the token. Upgrade only credentials known to belong to this tenant.
      const authorization = authReq.headers.get('Authorization') || '';
      if (this.knownCloudTokens.get(authorization) === tenantId) {
        authReq = authReq.clone({ setHeaders: { Authorization: `Bearer ${cloudToken}` } });
      }
    }
    const canRefresh = isCloudApi && hasCloudTenant &&
      authReq.headers.get('Authorization') === `Bearer ${cloudToken}`;

    return next.handle(authReq).pipe(catchError(error => {
      if (error?.status !== 401 || !canRefresh) return throwError(() => error);
      // Resolve lazily: this service uses HttpClient and token listing passes
      // through the interceptors too. Token endpoints are excluded above.
      const tokens = this.injector.get(M2mTokenService);
      if (tokens.getSelectedTenantId() !== tenantId) return throwError(() => error);
      const current = tokens.getToken(tenantId);
      const refresh = current && current !== cloudToken
        ? Promise.resolve(current)
        : tokens.ensureToken(tenantId, true);
      return from(refresh).pipe(switchMap(freshToken => {
        if (tokens.getSelectedTenantId() !== tenantId) {
          return throwError(() => new Error('The selected tenant changed. Please retry the request.'));
        }
        // Using next.handle keeps this replay outside the recovery handler:
        // a second 401 is returned to the caller without another refresh.
        return next.handle(authReq.clone({ setHeaders: {
          Authorization: `Bearer ${freshToken}`, 'x-tenant-id': tenantId
        } }));
      }));
    }));
  }
}
