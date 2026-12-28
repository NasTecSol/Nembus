import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from './chart-of-accounts.service';

export interface TenantPaymentMethod {
  id: number;
  organization_id: number;
  code: string;
  name: string;
  method_kind: 'instrument' | 'gateway';
  provider: string;
  is_enabled: boolean;
  clearing_gl_role_key?: string;
  clearing_account_id?: number | null;
  config?: Record<string, unknown>;
  catalog_origin?: string;
  is_customized?: boolean;
}

@Injectable({ providedIn: 'root' })
export class PaymentMethodsService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;

  constructor(private http: HttpClient) {}

  list(orgId: number): Observable<ApiResponse<TenantPaymentMethod[]>> {
    return this.http.get<ApiResponse<TenantPaymentMethod[]>>(
      `${this.baseUrl}/api/organizations/${orgId}/payment-methods`
    );
  }

  update(orgId: number, id: number, body: Partial<TenantPaymentMethod>): Observable<ApiResponse<TenantPaymentMethod>> {
    return this.http.patch<ApiResponse<TenantPaymentMethod>>(
      `${this.baseUrl}/api/organizations/${orgId}/payment-methods/${id}`,
      body
    );
  }
}
