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

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {

    // ✅ LOGIN call → NO Authorization header
    if (req.url.includes('/api/auth/login')) {
      const loginRequest = req.clone({
        setHeaders: {
          'x-tenant-id': this.tenantId,
          // 'ngrok-skip-browser-warning': 'true',
          'Content-Type': 'application/json'
        }
      });
      return next.handle(loginRequest);
    }

    // ✅ All other calls → use token from localStorage
    const token = localStorage.getItem('token');

    const authRequest = req.clone({
      setHeaders: {
        'x-tenant-id': this.tenantId,
        // 'ngrok-skip-browser-warning': 'true',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    });

    return next.handle(authRequest);
  }
}
