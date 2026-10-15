import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface ApprovalPolicyPayload {
  action: string;
  is_enabled: boolean;
  required_permission: string;
  requires_approval: boolean;
  rules: Record<string, unknown>;
}

export interface ApprovalPolicyFields {
  action: string;
  active: boolean;
  requiredPermission: string;
  requiresApproval: boolean;
  rules: Record<string, unknown>;
}

// Explicitly whitelist the API fields so editor-only settings never reach the API.
export function toApprovalPolicyPayload(
  policy: ApprovalPolicyFields,
): ApprovalPolicyPayload {
  return {
    action: policy.action.trim(),
    is_enabled: policy.active,
    required_permission: policy.requiredPermission.trim(),
    requires_approval: policy.requiresApproval,
    rules: policy.rules,
  };
}

@Injectable({ providedIn: 'root' })
export class ApprovalPolicyService {
  constructor(private readonly http: HttpClient) {}

  save(domain: string, payload: ApprovalPolicyPayload): Observable<unknown> {
    const token =
      localStorage.getItem('authToken') || localStorage.getItem('token') || '';
    let headers = new HttpHeaders({
      'Content-Type': 'application/json',
      'x-tenant-id': localStorage.getItem('tenantId') || '',
    });
    if (token) headers = headers.set('Authorization', `Bearer ${token}`);
    return this.http.put<unknown>(
      `${environment.baseUrl}/api/approvals/policies/${encodeURIComponent(domain.trim())}`,
      payload,
      { headers },
    );
  }
}
