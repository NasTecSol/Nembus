import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from './chart-of-accounts.service';

export interface GlAccountMapping {
  id: number;
  organization_id: number;
  mapping_type: string;
  store_id?: number | null;
  gl_account_id: number;
}

@Injectable({ providedIn: 'root' })
export class GlAccountMappingsService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;

  constructor(private http: HttpClient) {}

  list(orgId: number): Observable<ApiResponse<GlAccountMapping[]>> {
    return this.http.get<ApiResponse<GlAccountMapping[]>>(
      `${this.baseUrl}/api/organizations/${orgId}/gl-account-mappings`
    );
  }

  create(orgId: number, body: Partial<GlAccountMapping>): Observable<ApiResponse<GlAccountMapping>> {
    return this.http.post<ApiResponse<GlAccountMapping>>(
      `${this.baseUrl}/api/organizations/${orgId}/gl-account-mappings`,
      body
    );
  }

  update(orgId: number, id: number, body: Partial<GlAccountMapping>): Observable<ApiResponse<GlAccountMapping>> {
    return this.http.patch<ApiResponse<GlAccountMapping>>(
      `${this.baseUrl}/api/organizations/${orgId}/gl-account-mappings/${id}`,
      body
    );
  }

  delete(orgId: number, id: number): Observable<ApiResponse<unknown>> {
    return this.http.delete<ApiResponse<unknown>>(
      `${this.baseUrl}/api/organizations/${orgId}/gl-account-mappings/${id}`
    );
  }
}