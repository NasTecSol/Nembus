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
    const tenantId = localStorage.getItem('last_cloned_tenant') || '';

    const headers: { [name: string]: string } = {
      'Content-Type': 'application/json'
    };

    if (tenantId) {
      headers['x-tenant-id'] = tenantId;
    }

    if (req.url.includes('/api/auth/login')) {
      const loginRequest = req.clone({
        setHeaders: headers
      });
      return next.handle(loginRequest);
    }
    const token = localStorage.getItem('token');
    const authRequest = req.clone({
      setHeaders: {
        ...headers,
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    });

    return next.handle(authRequest);
  }
}
