import { Injectable } from '@angular/core';
import {
  HttpEvent,
  HttpHandler,
  HttpInterceptor,
  HttpRequest,
  HttpErrorResponse,
} from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { Router } from '@angular/router';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  constructor(private router: Router) {}

  intercept(req: HttpRequest<any>,next: HttpHandler): Observable<HttpEvent<any>> {
    const token = localStorage.getItem('token') || localStorage.getItem('pos_m2m_token');
    let authReq = req;
    const isM2mTokenRequest = req.url.includes('/api/m2m/tokens');

    if (token && !isM2mTokenRequest && !req.headers.has('Authorization') && !req.url.includes('/api/auth/login')) {
      authReq = req.clone({
        setHeaders: { Authorization: `Bearer ${token}` },
      });
    }

    return next.handle(authReq).pipe(
      catchError((error: HttpErrorResponse) => {
        const isAuthAction = req.url.includes('/authorize-action');
        const isSetupRoute = this.router.url.startsWith('/auth/setup');
        const isAuthRoute = this.router.url.startsWith('/auth');
        if (error.status === 401 && !isAuthAction && !isM2mTokenRequest && !isSetupRoute && !isAuthRoute && !req.url.includes('/auth/login')) {
          this.router.navigate(['/auth/login']);
        }
        return throwError(() => error);
      })
    );
  }
}
