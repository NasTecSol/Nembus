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

  private readonly tenantId = 'qitaf';
  private readonly masterTenantId = 'masterdb';

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {

    // Determine which tenant ID to use based on the URL
    const isTenantManagementApi = req.url.includes('/api/tenants');
    const tenantIdToUse = isTenantManagementApi ? this.masterTenantId : this.tenantId;

    // ✅ LOGIN call → NO Authorization header, but still set x-tenant-id (use normal tenant for login)
    if (req.url.includes('/api/auth/login')) {
      const loginRequest = req.clone({
        setHeaders: {
          'x-tenant-id': this.tenantId, // login usually uses the default tenant
          'Content-Type': 'application/json'
        }
      });
      return next.handle(loginRequest);
    }

    // ✅ All other calls → use token from localStorage + correct tenant ID
    const token = localStorage.getItem('token');

    const authRequest = req.clone({
      setHeaders: {
        'x-tenant-id': tenantIdToUse,
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    });

    return next.handle(authRequest);
  }
}