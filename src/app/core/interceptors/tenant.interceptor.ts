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
  private readonly token = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJleHAiOjE3Njk2NzA0NjAsImlhdCI6MTc2OTU4NDA2MCwidXNlcl9pZCI6IjAwMDAwMDAwLTAwMDAtMDAwMC0wMDAwLTAwMDAwMDAwMDAwMCIsInVzZXJfbG9naW4iOiJkZXZfdXNlciJ9.TJtp_N4srlNybRfGAACQQRDvKhjWrECmmdwKPo6Wju4';

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {

    const clonedRequest = req.clone({
      setHeaders: {
        'x-tenant-id': this.tenantId,
        'Authorization': `Bearer ${this.token}`,
        'ngrok-skip-browser-warning': 'true', // ✅ ngrok skip warning
        'Content-Type': 'application/json'
      }
    });

    return next.handle(clonedRequest);
  }
}
