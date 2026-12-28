import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from './chart-of-accounts.service';

export interface SapSyncScope {
  id: number;
  organization_id: number;
  entity_domain: string;
  direction: 'sap_to_nembus' | 'nembus_to_sap' | 'bidirectional' | 'disabled';
  mode: 'staging' | 'auto_post';
  quarantine_policy: 'quarantine_on_error' | 'reject' | 'allow';
  is_enabled: boolean;
  auto_post: boolean;
  approval_required: boolean;
  metadata?: Record<string, unknown>;
  is_customized?: boolean;
  updated_at?: string;
}

export interface SapApprovalGovernance {
  domain: string;
  action: string;
  is_enabled: boolean;
  requires_approval: boolean;
  required_permission?: string | null;
  rules?: Record<string, unknown>;
}

export interface SapAgentHealth {
  agent_id: string;
  agent_name?: string | null;
  status: string;
  agent_version?: string | null;
  hostname?: string | null;
  last_error?: string | null;
  queue_depth: number;
  last_seen_at?: string | null;
  reported_at?: string | null;
  details?: Record<string, unknown>;
}

export interface SapQuarantineEvent {
  id: number;
  organization_id: number;
  entity_domain: string;
  source_ref?: string | null;
  batch_id?: string | null;
  status: 'quarantined' | 'retried' | 'resolved' | 'ignored' | string;
  severity: string;
  error_message?: string | null;
  payload?: Record<string, unknown>;
  resolution_note?: string | null;
  resolved_by?: number | null;
  resolved_at?: string | null;
  created_at?: string | null;
}

export interface SapReconciliationSummary {
  sync_scope_total: number;
  sync_scope_enabled: number;
  quarantine_by_status: Record<string, number>;
  latest_batch_by_domain: Array<{
    domain: string;
    batch_id: string;
    status: string;
    record_count: number;
    created_at: string;
  }>;
}

@Injectable({ providedIn: 'root' })
export class SapControlPlaneService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;

  private readonly root = `${this.baseUrl}/api/v1/sap/control-panel`;

  constructor(private http: HttpClient) {}

  listSyncScope(): Observable<ApiResponse<SapSyncScope[]>> {
    return this.http.get<ApiResponse<SapSyncScope[]>>(`${this.root}/sync-scope`);
  }

  updateSyncScope(domain: string, body: Partial<SapSyncScope>): Observable<ApiResponse<SapSyncScope>> {
    return this.http.put<ApiResponse<SapSyncScope>>(`${this.root}/sync-scope/${encodeURIComponent(domain)}`, body);
  }

  listApprovals(): Observable<ApiResponse<SapApprovalGovernance[]>> {
    return this.http.get<ApiResponse<SapApprovalGovernance[]>>(`${this.root}/approvals`);
  }

  updateApproval(domain: string, action: string, body: Partial<SapApprovalGovernance>): Observable<ApiResponse<SapApprovalGovernance>> {
    return this.http.put<ApiResponse<SapApprovalGovernance>>(
      `${this.root}/approvals/${encodeURIComponent(domain)}/${encodeURIComponent(action)}`,
      body
    );
  }

  listAgentHealth(): Observable<ApiResponse<SapAgentHealth[]>> {
    return this.http.get<ApiResponse<SapAgentHealth[]>>(`${this.root}/agent-health`);
  }

  listQuarantine(params?: { status?: string; domain?: string; limit?: number; offset?: number }): Observable<ApiResponse<SapQuarantineEvent[]>> {
    let httpParams = new HttpParams();
    if (params?.status) httpParams = httpParams.set('status', params.status);
    if (params?.domain) httpParams = httpParams.set('domain', params.domain);
    if (params?.limit != null) httpParams = httpParams.set('limit', String(params.limit));
    if (params?.offset != null) httpParams = httpParams.set('offset', String(params.offset));
    return this.http.get<ApiResponse<SapQuarantineEvent[]>>(`${this.root}/quarantine`, { params: httpParams });
  }

  resolveQuarantine(id: number, body: { status: 'retried' | 'resolved' | 'ignored'; resolution_note?: string }): Observable<ApiResponse<SapQuarantineEvent>> {
    return this.http.post<ApiResponse<SapQuarantineEvent>>(`${this.root}/quarantine/${id}/resolve`, body);
  }

  reconciliationSummary(): Observable<ApiResponse<SapReconciliationSummary>> {
    return this.http.get<ApiResponse<SapReconciliationSummary>>(`${this.root}/reconciliation`);
  }
}
