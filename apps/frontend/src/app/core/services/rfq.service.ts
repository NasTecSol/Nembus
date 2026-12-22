import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from './chart-of-accounts.service';

export interface RFQItemPayload {
  product_id: number;
  product_variant_id?: number | null;
  item_name: string;
  item_description?: string;
  quantity: number;
  uom_id: number;
  target_price?: number | null;
  notes?: string;
}

export interface CreateRFQPayload {
  organization_id: number;
  vendor_name: string;
  title: string;
  description?: string;
  store_id?: number | null;
  invited_partner_id?: number | null;
  items: RFQItemPayload[];
}

export interface PublicRFQQuoteItem {
  rfq_item_id: string;
  product_id: number;
  uom_id: number;
  quantity: number;
  unit_price: number;
  tax_amount: number;
  delivery_lead_time_days?: number | null;
  notes?: string;
}

export interface PublicRFQSubmitPayload {
  supplier_name: string;
  supplier_email: string;
  supplier_phone?: string;
  valid_until?: string;
  notes?: string;
  items: PublicRFQQuoteItem[];
}

@Injectable({ providedIn: 'root' })
export class RfqService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    window.location.port !== '9876'
      ? ''
      : environment.baseUrl;

  constructor(private readonly http: HttpClient) {}

  list(params?: { status?: string; search?: string; page?: number; limit?: number }): Observable<ApiResponse<any>> {
    let httpParams = new HttpParams();
    if (params?.status && params.status !== 'all') httpParams = httpParams.set('status', params.status);
    if (params?.search) httpParams = httpParams.set('search', params.search);
    if (params?.page) httpParams = httpParams.set('page', String(params.page));
    if (params?.limit) httpParams = httpParams.set('limit', String(params.limit));
    return this.http.get<ApiResponse<any>>(`${this.baseUrl}/api/rfqs`, { params: httpParams });
  }

  get(id: string): Observable<ApiResponse<any>> {
    return this.http.get<ApiResponse<any>>(`${this.baseUrl}/api/rfqs/${encodeURIComponent(id)}`);
  }

  create(payload: CreateRFQPayload): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.baseUrl}/api/rfqs`, payload);
  }

  publish(id: string, expiresAtISO: string): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.baseUrl}/api/rfqs/${encodeURIComponent(id)}/publish`, {
      expires_at: expiresAtISO,
    });
  }

  close(id: string): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.baseUrl}/api/rfqs/${encodeURIComponent(id)}/close`, {});
  }

  responses(id: string): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.baseUrl}/api/rfqs/${encodeURIComponent(id)}/responses`);
  }

  publicGet(token: string, tenantSlug: string): Observable<ApiResponse<any>> {
    const params = new HttpParams().set('tenant', tenantSlug);
    return this.http.get<ApiResponse<any>>(`${this.baseUrl}/api/public/rfqs/${encodeURIComponent(token)}`, { params });
  }

  publicSubmit(token: string, tenantSlug: string, payload: PublicRFQSubmitPayload): Observable<ApiResponse<any>> {
    const params = new HttpParams().set('tenant', tenantSlug);
    return this.http.post<ApiResponse<any>>(
      `${this.baseUrl}/api/public/rfqs/${encodeURIComponent(token)}/responses`,
      payload,
      { params }
    );
  }
}
