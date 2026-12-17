import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

export interface Organization {
  id?: number;
  name: string;
  code: string;
  legal_name: string | null;
  tax_id: string | null;
  default_tax_category_id?: number | null;
  currency_code: string;
  fiscal_year_variant: string | null;
  is_active: boolean;
  metadata?: any;
  created_at?: string;
  updated_at?: string;
}

export interface ZatcaSeller {
  city: string;
  street: string;
  district: string;
  postal_code: string;
  country_code: string;
  building_number: string;
  commercial_registration_number: string;
}

export interface ZatcaConfig {
  enabled: boolean;
  seller?: ZatcaSeller;
  [key: string]: any;
}

export interface OrganizationListParams {
  limit?: number;
  offset?: number;
  is_active?: boolean;
}

export interface ReceiptTemplateConfig {
  version: number;
  paper_width_mm: number;
  show_tax: boolean;
  show_date: boolean;
  show_items: boolean;
  show_total: boolean;
  show_tax_id: boolean;
  show_barcode: boolean;
  show_cashier: boolean;
  show_customer: boolean;
  show_discount: boolean;
  show_subtotal: boolean;
  show_terminal: boolean;
  show_legal_name: boolean;
  show_paid_change: boolean;
  show_payment_method: boolean;
  show_receipt_number: boolean;
  show_organization_name: boolean;
  header_lines: string[];
  footer_lines: string[];
  [key: string]: any;
}

export interface ReceiptTemplate {
  id: number;
  organization_id: number;
  name: string;
  type: string;
  language: string;
  config: ReceiptTemplateConfig;
  is_active: boolean;
  is_default: boolean;
  updated_at: string;
}

export interface EffectiveStoreReceiptTemplate {
  source: string;
  template: ReceiptTemplate | null;
}

export interface ReceiptTemplateSavePayload {
  name: string;
  type: string;
  language: string;
  config: ReceiptTemplateConfig;
  is_active: boolean;
}

// Matches the envelope your API returns
export interface ApiResponse<T> {
  statusCode: number;
  message: string;
  data: T;
}

@Injectable({
  providedIn: 'root'
})
export class OrganizationService {
  private apiUrl = `${environment.baseUrl}/api/organizations`;

  constructor(private http: HttpClient) {}

  private getHeaders(): HttpHeaders {
    const tenantId = localStorage.getItem('tenantId') || '';
    const token = localStorage.getItem('token') || localStorage.getItem('authToken') || '';

    return new HttpHeaders({
      'Content-Type': 'application/json',
      'x-tenant-id': tenantId,
      'Authorization': `Bearer ${token}`
    });
  }

  /**
   * Get all organizations
   * GET /api/organizations
   * FIX: unwrap the { statusCode, message, data } envelope via .pipe(map(...))
   */
  getOrganizations(params?: OrganizationListParams): Observable<Organization[]> {
    let httpParams = new HttpParams();

    if (params) {
      if (params.limit !== undefined) {
        httpParams = httpParams.set('limit', params.limit.toString());
      }
      if (params.offset !== undefined) {
        httpParams = httpParams.set('offset', params.offset.toString());
      }
      if (params.is_active !== undefined) {
        httpParams = httpParams.set('is_active', params.is_active.toString());
      }
    }

    return this.http.get<ApiResponse<Organization[]>>(this.apiUrl, {
      headers: this.getHeaders(),
      params: httpParams
    }).pipe(
      map(response => response.data)  // <-- extract the actual array
    );
  }

  /**
   * Get a single organization by ID
   * GET /api/organizations/:id
   */
  getOrganization(id: number): Observable<Organization> {
    return this.http.get<ApiResponse<Organization>>(`${this.apiUrl}/${id}`, {
      headers: this.getHeaders()
    }).pipe(
      map(response => response.data)
    );
  }

  /** Get receipt templates configured for an organization. */
  getReceiptTemplates(organizationId: number): Observable<ReceiptTemplate[]> {
    return this.http
      .get<ApiResponse<ReceiptTemplate[]>>(`${this.apiUrl}/${organizationId}/receipt-templates`, {
        headers: this.getHeaders(),
      })
      .pipe(map(response => response.data ?? []));
  }

  /** Get the default receipt template assigned to a store. */
  getStoreDefaultReceiptTemplate(storeId: number, type = 'receipt', language = 'en'): Observable<EffectiveStoreReceiptTemplate> {
    const params = new HttpParams().set('type', type).set('language', language);
    return this.http
      .get<ApiResponse<EffectiveStoreReceiptTemplate>>(`${environment.baseUrl}/api/stores/${storeId}/receipt-template-default`, {
        headers: this.getHeaders(),
        params,
      })
      .pipe(map(response => response?.data ?? { source: "unknown", template: null }));
  }

  createReceiptTemplate(organizationId: number, payload: ReceiptTemplateSavePayload): Observable<ReceiptTemplate> {
    return this.http
      .post<ApiResponse<ReceiptTemplate>>(`${this.apiUrl}/${organizationId}/receipt-templates`, payload, {
        headers: this.getHeaders(),
      })
      .pipe(map(response => response.data));
  }

  updateReceiptTemplate(
    organizationId: number,
    templateId: number,
    payload: ReceiptTemplateSavePayload
  ): Observable<ReceiptTemplate> {
    return this.http
      .put<ApiResponse<ReceiptTemplate>>(`${this.apiUrl}/${organizationId}/receipt-templates/${templateId}`, payload, {
        headers: this.getHeaders(),
      })
      .pipe(map(response => response.data));
  }

  setOrganizationDefaultReceiptTemplate(organizationId: number, templateId: number): Observable<unknown> {
    return this.http.put(`${this.apiUrl}/${organizationId}/receipt-template-default`, { template_id: templateId }, {
      headers: this.getHeaders(),
    });
  }

  setStoreDefaultReceiptTemplate(
    storeId: number,
    templateId: number | null,
    type = 'receipt',
    language = 'en'
  ): Observable<unknown> {
    return this.http.put(
      `${environment.baseUrl}/api/stores/${storeId}/receipt-template-default`,
      { template_id: templateId, type, language },
      {
        headers: this.getHeaders(),
      }
    );
  }

  /**
   * Create a new organization
   * POST /api/organizations
   */
  createOrganization(organization: Organization): Observable<Organization> {
    return this.http.post<ApiResponse<Organization>>(this.apiUrl, organization, {
      headers: this.getHeaders()
    }).pipe(
      map(response => response.data)
    );
  }

  /**
   * Update an existing organization
   * PATCH /api/organizations/:id
   */
updateOrganization(id: number, organization: Organization): Observable<Organization> {
  return this.http.put<ApiResponse<Organization>>(`${this.apiUrl}/${id}`, organization, {
    headers: this.getHeaders()
  }).pipe(
    map(response => response.data)
  );
}

  /**
   * Delete an organization
   * DELETE /api/organizations/:id
   */
  deleteOrganization(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`, {
      headers: this.getHeaders()
    });
  }

  /**
   * Bulk delete organizations
   * DELETE /api/organizations
   */
  deleteOrganizations(ids: number[]): Observable<void> {
    return this.http.request<void>('delete', this.apiUrl, {
      headers: this.getHeaders(),
      body: { ids }
    });
  }

  /**
   * Export organizations
   * GET /api/organizations/export
   */
  exportOrganizations(format: 'csv' | 'xlsx' = 'xlsx'): Observable<Blob> {
    return this.http.get(`${this.apiUrl}/export`, {
      headers: this.getHeaders(),
      params: { format },
      responseType: 'blob'
    });
  }

  /**
   * Get ZATCA configuration for an organization
   * GET /api/organizations/:id/zatca
   */
  getZatcaConfig(id: number): Observable<ZatcaConfig> {
    return this.http.get<ApiResponse<ZatcaConfig> | ZatcaConfig>(`${this.apiUrl}/${id}/zatca`, {
      headers: this.getHeaders()
    }).pipe(
      map((response: any) => {
        if (response && typeof response === 'object' && 'data' in response && response.data) {
          return response.data;
        }
        return response;
      })
    );
  }

  /**
   * Update ZATCA configuration for an organization
   * PUT /api/organizations/:id/zatca
   * Payload: { enabled: boolean }
   */
  updateZatcaConfig(id: number, config: { enabled: boolean }): Observable<any> {
    return this.http.put<ApiResponse<any> | any>(`${this.apiUrl}/${id}/zatca`, config, {
      headers: this.getHeaders()
    }).pipe(
      map((response: any) => {
        if (response && typeof response === 'object' && 'data' in response && response.data) {
          return response.data;
        }
        return response;
      })
    );
  }
}
