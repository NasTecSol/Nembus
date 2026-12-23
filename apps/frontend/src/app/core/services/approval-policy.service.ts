import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface ApiApprovalPolicy {
  id: number;
  organization_id?: number;
  domain: string;
  action: string;
  is_enabled: boolean;
  requires_approval: boolean;
  required_permission: string;
  rules: Record<string, unknown> | null;
  created_at?: string;
  updated_at?: string;
}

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
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    window.location.port !== '9876'
      ? ''
      : environment.baseUrl;
  private readonly url = `${this.baseUrl}/api/approvals/policies`;
  constructor(private readonly http: HttpClient) {}

  list(): Observable<ApiApprovalPolicy[]> {
    return this.http
      .get<unknown>(this.url, { headers: this.buildHeaders() })
      .pipe(
        map((response) => {
          const body = response as {
            data?: unknown;
            success?: boolean;
            message?: string;
          };
          if (body?.success === false) {
            throw new Error(body.message || 'Failed to load approval policies.');
          }
          const rows = Array.isArray(body) ? body : body?.data;
          return Array.isArray(rows) ? (rows as ApiApprovalPolicy[]) : [];
        }),
      );
  }

  save(domain: string, payload: ApprovalPolicyPayload): Observable<unknown> {
    return this.http.put<unknown>(
      `${this.url}/${encodeURIComponent(domain.trim())}`,
      payload,
      { headers: this.buildHeaders() },
    );
  }

  delete(domain: string, action?: string): Observable<unknown> {
    const trimmedAction = action?.trim();
    return this.http.delete<unknown>(
      `${this.url}/${encodeURIComponent(domain.trim())}`,
      {
        headers: this.buildHeaders(),
        ...(trimmedAction ? { params: { action: trimmedAction } } : {}),
      },
    );
  }

  private buildHeaders(): HttpHeaders {
    const token =
      localStorage.getItem('authToken') || localStorage.getItem('token') || '';
    let headers = new HttpHeaders({
      'Content-Type': 'application/json',
      'x-tenant-id': localStorage.getItem('tenantId') || '',
    });
    if (token) headers = headers.set('Authorization', `Bearer ${token}`);
    return headers;
  }
}
