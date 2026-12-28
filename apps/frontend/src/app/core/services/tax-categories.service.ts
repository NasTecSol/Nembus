import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from './chart-of-accounts.service';

export interface TaxCategoryComponent {
  id?: number;
  tax_category_id?: number;
  code: string;
  name: string;
  rate_percent: number;
  sequence: number;
  is_inclusive: boolean;
  applies_on: 'base' | 'base_plus_previous';
  gl_role_key?: string;
  gl_account_id?: number | null;
  compliance_code?: string;
  exemption_reason_code?: string;
  is_active: boolean;
}

export interface TaxCategory {
  id: number;
  organization_id: number;
  code: string;
  name: string;
  rate_percent: number;
  gl_account_id?: number | null;
  gl_role_key?: string;
  compliance_code?: string;
  exemption_reason_code?: string;
  exemption_reason_text?: string;
  is_compound?: boolean;
  catalog_origin?: string;
  is_customized?: boolean;
  is_active: boolean;
  components?: TaxCategoryComponent[];
}

@Injectable({ providedIn: 'root' })
export class TaxCategoriesService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;

  constructor(private http: HttpClient) {}

  list(orgId: number): Observable<ApiResponse<TaxCategory[]>> {
    return this.http.get<ApiResponse<TaxCategory[]>>(
      `${this.baseUrl}/api/organizations/${orgId}/tax-categories`,
      { params: new HttpParams().set('include_components', 'true') }
    );
  }

  create(orgId: number, body: Partial<TaxCategory>): Observable<ApiResponse<TaxCategory>> {
    return this.http.post<ApiResponse<TaxCategory>>(`${this.baseUrl}/api/organizations/${orgId}/tax-categories`, body);
  }

  update(orgId: number, id: number, body: Partial<TaxCategory>): Observable<ApiResponse<TaxCategory>> {
    return this.http.patch<ApiResponse<TaxCategory>>(`${this.baseUrl}/api/organizations/${orgId}/tax-categories/${id}`, body);
  }

  listComponents(orgId: number, taxCategoryId: number): Observable<ApiResponse<TaxCategoryComponent[]>> {
    return this.http.get<ApiResponse<TaxCategoryComponent[]>>(
      `${this.baseUrl}/api/organizations/${orgId}/tax-categories/${taxCategoryId}/components`
    );
  }

  upsertComponent(orgId: number, taxCategoryId: number, body: Partial<TaxCategoryComponent>): Observable<ApiResponse<TaxCategoryComponent>> {
    return this.http.post<ApiResponse<TaxCategoryComponent>>(
      `${this.baseUrl}/api/organizations/${orgId}/tax-categories/${taxCategoryId}/components`,
      body
    );
  }
}
