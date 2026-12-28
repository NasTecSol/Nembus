import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface ChartOfAccount {
  id: number;
  organization_id: number;
  account_code: string;
  account_name: string;
  name_ar?: string;
  labels?: Record<string, string>;
  account_type: string;
  parent_account_id?: number | null;
  system_role_key?: string;
  catalog_origin?: string;
  is_customized?: boolean;
  is_active: boolean;
  created_at?: string;
}

export interface ApiResponse<T> {
  statusCode: number;
  message: string;
  data: T;
}

@Injectable({ providedIn: 'root' })
export class ChartOfAccountsService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;

  constructor(private http: HttpClient) {}

  list(orgId: number, isActive?: boolean): Observable<ApiResponse<ChartOfAccount[]>> {
    let params = new HttpParams();
    if (isActive !== undefined) {
      params = params.set('is_active', String(isActive));
    }
    return this.http.get<ApiResponse<ChartOfAccount[]>>(
      `${this.baseUrl}/api/organizations/${orgId}/chart-of-accounts`,
      { params }
    );
  }

  create(orgId: number, body: Partial<ChartOfAccount>): Observable<ApiResponse<ChartOfAccount>> {
    return this.http.post<ApiResponse<ChartOfAccount>>(
      `${this.baseUrl}/api/organizations/${orgId}/chart-of-accounts`,
      body
    );
  }

  update(orgId: number, id: number, body: Partial<ChartOfAccount>): Observable<ApiResponse<ChartOfAccount>> {
    return this.http.patch<ApiResponse<ChartOfAccount>>(
      `${this.baseUrl}/api/organizations/${orgId}/chart-of-accounts/${id}`,
      body
    );
  }
}