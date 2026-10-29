import { Injectable } from '@angular/core';
import {
  HttpEvent,
  HttpHandler,
  HttpInterceptor,
  HttpRequest,
} from '@angular/common/http';
import { Observable } from 'rxjs';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  intercept(req: HttpRequest<any>,next: HttpHandler): Observable<HttpEvent<any>> {
    const token = localStorage.getItem('token') || localStorage.getItem('pos_m2m_token');
    let authReq = req;
    const isM2mTokenRequest = req.url.includes('/api/m2m/tokens');

    if (token && !isM2mTokenRequest && !req.headers.has('Authorization') && !req.url.includes('/api/auth/login')) {
      authReq = req.clone({
        setHeaders: { Authorization: `Bearer ${token}` },
      });
    }

    // Keep API failures local to the calling screen. A rejected request must
    // not tear down POS navigation; route guards handle protected navigation.
    return next.handle(authReq);
  }
}
