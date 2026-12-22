import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from './chart-of-accounts.service';

export interface OrgPolicyOutput {
  definition_id: number;
  policy_key: string;
  domain: string;
  name: string;
  description: string;
  value_type: string;
  default_value: unknown;
  override_level: string;
  effective_value: unknown;
  catalog_origin: string;
  is_customized: boolean;
  updated_at?: string | null;
}

@Injectable({ providedIn: 'root' })
export class OrgPoliciesService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;

  constructor(private readonly http: HttpClient) {}

  listPolicies(orgId: number): Observable<ApiResponse<OrgPolicyOutput[]>> {
    return this.http.get<ApiResponse<OrgPolicyOutput[]>>(
      `${this.baseUrl}/api/organizations/${orgId}/policies`
    );
  }

  updatePolicy(orgId: number, policyKey: string, value: unknown): Observable<ApiResponse<OrgPolicyOutput>> {
    return this.http.patch<ApiResponse<OrgPolicyOutput>>(
      `${this.baseUrl}/api/organizations/${orgId}/policies/${encodeURIComponent(policyKey)}`,
      { value }
    );
  }
}
