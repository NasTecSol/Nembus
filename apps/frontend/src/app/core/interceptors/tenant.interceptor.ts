import { Injectable } from '@angular/core';
import {
  HttpEvent,
  HttpHandler,
  HttpInterceptor,
  HttpRequest
} from '@angular/common/http';
import { Observable } from 'rxjs';
@Injectable()
export class TenantInterceptor implements HttpInterceptor {

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    const stationDisplayRequest = !!sessionStorage.getItem('kitchen_display_token') && req.url.includes('/api/kitchen/display/');
    const tenantId = stationDisplayRequest ? '' : (localStorage.getItem('last_cloned_tenant') || localStorage.getItem('tenantId') || localStorage.getItem('pos_m2m_tenant_id') || '');

    if (req.url.includes('/api/auth/login')) {
      const loginRequest = req.clone({
        setHeaders: {
          ...(tenantId && !req.headers.has('x-tenant-id') ? { 'x-tenant-id': tenantId } : {}),
          'Content-Type': 'application/json',
        }
      });
      return next.handle(loginRequest);
    }
    const token = localStorage.getItem('token') || localStorage.getItem('pos_m2m_token');
    const isM2mTokenRequest = req.url.includes('/api/m2m/tokens');
    const authRequest = req.clone({
      setHeaders: {
        ...(tenantId && !req.headers.has('x-tenant-id') ? { 'x-tenant-id': tenantId } : {}),
        'Content-Type': 'application/json',
        ...(token && !isM2mTokenRequest && !req.headers.has('Authorization') ? { Authorization: `Bearer ${token}` } : {})
      }
    });

    return next.handle(authRequest);
  }
}
