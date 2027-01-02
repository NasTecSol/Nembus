import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface SapSyncScopeRow {
  domain: string;
  direction: string;
  mode: string;
  is_enabled: boolean;
  auto_post: boolean;
  approval_required: boolean;
  quarantine_policy: string;
}

export interface SapApprovalRow {
  domain: string;
  action: string;
  required: boolean;
  min_approvals: number;
  approver_role_codes: string[];
}

export interface SapAgentHealthRow {
  agent_id: string;
  status: string;
  last_seen_at?: string;
  last_error?: string;
  version?: string;
  metadata?: Record<string, unknown>;
}

export interface SapQuarantineRow {
  id: number;
  domain: string;
  direction: string;
  status: string;
  error_message?: string;
  payload?: unknown;
  created_at?: string;
  resolved_at?: string;
  resolution_note?: string;
}

export interface SapReconciliationSummary {
  total_scopes: number;
  enabled_scopes: number;
  quarantined_open: number;
  agents_total: number;
  agents_online: number;
  agents_offline: number;
}

interface ApiResponse<T> { code: number; message: string; data: T; }

@Injectable({ providedIn: 'root' })
export class SapControlPlaneService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;
  private readonly base = `${this.baseUrl}/api/v1/sap/control-panel`;
  constructor(private http: HttpClient) {}

  listSyncScope(): Observable<ApiResponse<SapSyncScopeRow[]>> {
    return this.http.get<ApiResponse<SapSyncScopeRow[]>>(`${this.base}/sync-scope`);
  }
  updateSyncScope(domain: string, body: Partial<SapSyncScopeRow>): Observable<ApiResponse<SapSyncScopeRow>> {
    return this.http.put<ApiResponse<SapSyncScopeRow>>(`${this.base}/sync-scope/${encodeURIComponent(domain)}`, body);
  }
  listApprovals(): Observable<ApiResponse<SapApprovalRow[]>> {
    return this.http.get<ApiResponse<SapApprovalRow[]>>(`${this.base}/approvals`);
  }
  updateApproval(domain: string, action: string, body: Partial<SapApprovalRow>): Observable<ApiResponse<SapApprovalRow>> {
    return this.http.put<ApiResponse<SapApprovalRow>>(`${this.base}/approvals/${encodeURIComponent(domain)}/${encodeURIComponent(action)}`, body);
  }
  listAgentHealth(): Observable<ApiResponse<SapAgentHealthRow[]>> {
    return this.http.get<ApiResponse<SapAgentHealthRow[]>>(`${this.base}/agent-health`);
  }
  listQuarantine(status = '', domain = '', limit = 50, offset = 0): Observable<ApiResponse<SapQuarantineRow[]>> {
    let params = new HttpParams().set('limit', limit).set('offset', offset);
    if (status) params = params.set('status', status);
    if (domain) params = params.set('domain', domain);
    return this.http.get<ApiResponse<SapQuarantineRow[]>>(`${this.base}/quarantine`, { params });
  }
  resolveQuarantine(id: number, status: string, resolution_note: string): Observable<ApiResponse<SapQuarantineRow>> {
    return this.http.post<ApiResponse<SapQuarantineRow>>(`${this.base}/quarantine/${id}/resolve`, { status, resolution_note });
  }
  reconciliation(): Observable<ApiResponse<SapReconciliationSummary>> {
    return this.http.get<ApiResponse<SapReconciliationSummary>>(`${this.base}/reconciliation`);
  }
}
