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

  private readonly MASTER_TENANT_ID = 'masterdb';

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    
    let tenantId: string;

    // ✅ For /api/tenants call → use masterdb
    if (req.url.includes('/api/tenants')) {
      tenantId = this.MASTER_TENANT_ID;
    } else {
      // ✅ For all other calls → get from localStorage
      tenantId = localStorage.getItem('x-tenant-id') || this.MASTER_TENANT_ID;
    }

    // ✅ LOGIN call → NO Authorization header
    if (req.url.includes('/api/auth/login')) {
      const loginRequest = req.clone({
        setHeaders: {
          'x-tenant-id': tenantId,
          'Content-Type': 'application/json'
        }
      });
      return next.handle(loginRequest);
    }

    // ✅ All other calls → use token from localStorage
    const token = localStorage.getItem('token');

    const authRequest = req.clone({
      setHeaders: {
        'x-tenant-id': tenantId,
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    });

    return next.handle(authRequest);
  }
}