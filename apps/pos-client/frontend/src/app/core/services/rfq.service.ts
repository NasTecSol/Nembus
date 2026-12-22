import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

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

/**
 * POS RFQ / quotation client. Mirrors the backoffice `RfqService`
 * (`apps/frontend/src/app/core/services/rfq.service.ts`) against the
 * same `/api/rfqs` handlers (`packages/core/routing/rfq.go`).
 */
@Injectable({ providedIn: 'root' })
export class RfqService {
  private readonly baseUrl = environment.baseUrl;

  constructor(private readonly http: HttpClient) {}

  list(params?: { status?: string; search?: string; page?: number; limit?: number }): Observable<any> {
    let httpParams = new HttpParams();
    if (params?.status && params.status !== 'all') httpParams = httpParams.set('status', params.status);
    if (params?.search) httpParams = httpParams.set('search', params.search);
    if (params?.page) httpParams = httpParams.set('page', String(params.page));
    if (params?.limit) httpParams = httpParams.set('limit', String(params.limit));
    return this.http.get<any>(`${this.baseUrl}/api/rfqs`, { params: httpParams });
  }

  get(id: string): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/api/rfqs/${encodeURIComponent(id)}`);
  }

  create(payload: CreateRFQPayload): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/api/rfqs`, payload);
  }

  publish(id: string, expiresAtISO: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/api/rfqs/${encodeURIComponent(id)}/publish`, {
      expires_at: expiresAtISO,
    });
  }

  close(id: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/api/rfqs/${encodeURIComponent(id)}/close`, {});
  }

  responses(id: string): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/api/rfqs/${encodeURIComponent(id)}/responses`);
  }

  publicGet(token: string, tenantSlug: string): Observable<any> {
    const params = new HttpParams().set('tenant', tenantSlug);
    return this.http.get<any>(`${this.baseUrl}/api/public/rfqs/${encodeURIComponent(token)}`, { params });
  }

  publicSubmit(token: string, tenantSlug: string, payload: PublicRFQSubmitPayload): Observable<any> {
    const params = new HttpParams().set('tenant', tenantSlug);
    return this.http.post<any>(
      `${this.baseUrl}/api/public/rfqs/${encodeURIComponent(token)}/responses`,
      payload,
      { params }
    );
  }
}
