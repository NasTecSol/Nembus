import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  SapAgentHealthRow,
  SapApprovalRow,
  SapControlPlaneService,
  SapQuarantineRow,
  SapReconciliationSummary,
  SapSyncScopeRow,
} from '../../core/services/sap-control-plane.service';

type TabKey = 'sync-scope' | 'approvals' | 'health';

@Component({
  selector: 'app-sap-control-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
  <section class="p-6 animate-fade-in">
    <div class="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">Integration Pack</p>
        <h2 class="mt-1 text-2xl font-bold tracking-tight text-slate-900" data-testid="sap-control-panel-title">SAP Integration Control Plane</h2>
        <p class="mt-2 max-w-3xl text-sm text-slate-500">Manage SAP sync scope, approval governance, agent health, and quarantine. Isolated to SAP-entitled tenants only.</p>
      </div>
      <button type="button" (click)="reload()" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700" data-testid="sap-reload">Refresh</button>
    </div>

    <div *ngIf="error" class="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" data-testid="sap-error">{{ error }}</div>

    <div class="mb-4 grid gap-3 md:grid-cols-5" *ngIf="summary as s" data-testid="sap-summary">
      <div class="rounded-xl border border-slate-200 bg-white p-4"><div class="text-xs text-slate-500">Scopes</div><div class="text-xl font-bold text-slate-900">{{ s.enabled_scopes }}/{{ s.total_scopes }}</div></div>
      <div class="rounded-xl border border-slate-200 bg-white p-4"><div class="text-xs text-slate-500">Open Quarantine</div><div class="text-xl font-bold" [class.text-rose-700]="s.quarantined_open > 0" [class.text-slate-900]="s.quarantined_open === 0">{{ s.quarantined_open }}</div></div>
      <div class="rounded-xl border border-slate-200 bg-white p-4"><div class="text-xs text-slate-500">Agents Online</div><div class="text-xl font-bold text-emerald-700">{{ s.agents_online }}</div></div>
      <div class="rounded-xl border border-slate-200 bg-white p-4"><div class="text-xs text-slate-500">Agents Offline</div><div class="text-xl font-bold text-slate-900">{{ s.agents_offline }}</div></div>
      <div class="rounded-xl border border-slate-200 bg-white p-4"><div class="text-xs text-slate-500">Agents Total</div><div class="text-xl font-bold text-slate-900">{{ s.agents_total }}</div></div>
    </div>

    <div class="mb-4 flex flex-wrap gap-2" data-testid="sap-tabs">
      <button type="button" (click)="tab='sync-scope'" class="rounded-lg px-3 py-2 text-sm font-medium" [class.bg-slate-900]="tab==='sync-scope'" [class.text-white]="tab==='sync-scope'" [class.bg-white]="tab!=='sync-scope'" [class.border]="tab!=='sync-scope'" [class.border-slate-200]="tab!=='sync-scope'">Sync Scope Matrix</button>
      <button type="button" (click)="tab='approvals'" class="rounded-lg px-3 py-2 text-sm font-medium" [class.bg-slate-900]="tab==='approvals'" [class.text-white]="tab==='approvals'" [class.bg-white]="tab!=='approvals'" [class.border]="tab!=='approvals'" [class.border-slate-200]="tab!=='approvals'">Approval Governance</button>
      <button type="button" (click)="tab='health'" class="rounded-lg px-3 py-2 text-sm font-medium" [class.bg-slate-900]="tab==='health'" [class.text-white]="tab==='health'" [class.bg-white]="tab!=='health'" [class.border]="tab!=='health'" [class.border-slate-200]="tab!=='health'">Agent Health &amp; Quarantine</button>
    </div>

    <!-- Sync Scope -->
    <div *ngIf="tab==='sync-scope'" class="overflow-x-auto rounded-xl border border-slate-200 bg-white" data-testid="sap-sync-scope-table">
      <table class="min-w-full divide-y divide-slate-100 text-sm">
        <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
          <tr><th class="px-4 py-3">Domain</th><th class="px-4 py-3">Direction</th><th class="px-4 py-3">Mode</th><th class="px-4 py-3">Enabled</th><th class="px-4 py-3">Auto Post</th><th class="px-4 py-3">Approval</th><th class="px-4 py-3">Quarantine</th><th class="px-4 py-3">Action</th></tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr *ngFor="let row of syncScopes">
            <td class="px-4 py-3 font-medium text-slate-900">{{ row.entity_domain }}</td>
            <td class="px-4 py-3">
              <select [(ngModel)]="row.direction" class="rounded border border-slate-200 px-2 py-1 text-xs">
                <option value="sap_to_nembus">sap_to_nembus</option>
                <option value="nembus_to_sap">nembus_to_sap</option>
                <option value="bidirectional">bidirectional</option>
                <option value="disabled">disabled</option>
              </select>
            </td>
            <td class="px-4 py-3">
              <select [(ngModel)]="row.mode" class="rounded border border-slate-200 px-2 py-1 text-xs">
                <option value="staging">staging</option>
                <option value="auto_post">auto_post</option>
              </select>
            </td>
            <td class="px-4 py-3"><input type="checkbox" [(ngModel)]="row.is_enabled" /></td>
            <td class="px-4 py-3"><input type="checkbox" [(ngModel)]="row.auto_post" /></td>
            <td class="px-4 py-3"><input type="checkbox" [(ngModel)]="row.approval_required" /></td>
            <td class="px-4 py-3 text-xs text-slate-600">{{ row.quarantine_policy }}</td>
            <td class="px-4 py-3"><button type="button" (click)="saveScope(row)" class="rounded bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white">Save</button></td>
          </tr>
          <tr *ngIf="syncScopes.length === 0"><td colspan="8" class="px-4 py-8 text-center text-sm text-slate-500">No sync scope rows found.</td></tr>
        </tbody>
      </table>
    </div>

    <!-- Approvals -->
    <div *ngIf="tab==='approvals'" class="overflow-x-auto rounded-xl border border-slate-200 bg-white" data-testid="sap-approvals-table">
      <table class="min-w-full divide-y divide-slate-100 text-sm">
        <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
          <tr><th class="px-4 py-3">Domain</th><th class="px-4 py-3">Action</th><th class="px-4 py-3">Required</th><th class="px-4 py-3">Min Approvals</th><th class="px-4 py-3">Approver Roles</th><th class="px-4 py-3">Action</th></tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr *ngFor="let row of approvals">
            <td class="px-4 py-3 font-medium text-slate-900">{{ row.domain }}</td>
            <td class="px-4 py-3 text-xs text-slate-700">{{ row.action }}</td>
            <td class="px-4 py-3"><input type="checkbox" [(ngModel)]="row.required" /></td>
            <td class="px-4 py-3"><input type="number" min="1" [(ngModel)]="row.min_approvals" class="w-20 rounded border border-slate-200 px-2 py-1 text-xs" /></td>
            <td class="px-4 py-3 text-xs text-slate-600">{{ (row.approver_role_codes || []).join(', ') || '—' }}</td>
            <td class="px-4 py-3"><button type="button" (click)="saveApproval(row)" class="rounded bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white">Save</button></td>
          </tr>
          <tr *ngIf="approvals.length === 0"><td colspan="6" class="px-4 py-8 text-center text-sm text-slate-500">No SAP approval rows found.</td></tr>
        </tbody>
      </table>
    </div>

    <!-- Health + Quarantine -->
    <div *ngIf="tab==='health'" class="space-y-4" data-testid="sap-health-panel">
      <div class="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div class="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-800">Agent Health</div>
        <table class="min-w-full divide-y divide-slate-100 text-sm">
          <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr><th class="px-4 py-3">Agent</th><th class="px-4 py-3">Status</th><th class="px-4 py-3">Last Seen</th><th class="px-4 py-3">Version</th><th class="px-4 py-3">Last Error</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr *ngFor="let a of agents">
              <td class="px-4 py-3 font-mono text-xs text-slate-800">{{ a.agent_id }}</td>
              <td class="px-4 py-3"><span class="rounded-full px-2 py-0.5 text-xs font-semibold" [class.bg-emerald-100]="a.status==='online'" [class.text-emerald-800]="a.status==='online'" [class.bg-slate-100]="a.status!=='online'" [class.text-slate-700]="a.status!=='online'">{{ a.status || 'unknown' }}</span></td>
              <td class="px-4 py-3 text-xs text-slate-600">{{ a.last_seen_at || '—' }}</td>
              <td class="px-4 py-3 text-xs text-slate-600">{{ a.version || '—' }}</td>
              <td class="px-4 py-3 text-xs text-rose-700">{{ a.last_error || '—' }}</td>
            </tr>
            <tr *ngIf="agents.length === 0"><td colspan="5" class="px-4 py-6 text-center text-sm text-slate-500">No agent heartbeats recorded.</td></tr>
          </tbody>
        </table>
      </div>

      <div class="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div class="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div class="text-sm font-semibold text-slate-800">Quarantine Queue</div>
          <div class="flex items-center gap-2 text-xs">
            <select [(ngModel)]="quarantineStatus" class="rounded border border-slate-200 px-2 py-1">
              <option value="">all</option>
              <option value="open">open</option>
              <option value="resolved">resolved</option>
              <option value="ignored">ignored</option>
            </select>
            <button type="button" (click)="loadQuarantine()" class="rounded border border-slate-200 px-2 py-1">Filter</button>
          </div>
        </div>
        <table class="min-w-full divide-y divide-slate-100 text-sm">
          <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr><th class="px-4 py-3">ID</th><th class="px-4 py-3">Domain</th><th class="px-4 py-3">Direction</th><th class="px-4 py-3">Status</th><th class="px-4 py-3">Error</th><th class="px-4 py-3">Resolve</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr *ngFor="let q of quarantine">
              <td class="px-4 py-3 font-mono text-xs">{{ q.id }}</td>
              <td class="px-4 py-3 text-xs">{{ q.domain }}</td>
              <td class="px-4 py-3 text-xs">{{ q.direction }}</td>
              <td class="px-4 py-3 text-xs">{{ q.status }}</td>
              <td class="px-4 py-3 text-xs text-rose-700">{{ q.error_message || '—' }}</td>
              <td class="px-4 py-3">
                <div class="flex items-center gap-2" *ngIf="q.status === 'open'">
                  <input [(ngModel)]="resolutionNotes[q.id]" placeholder="Resolution note" class="w-40 rounded border border-slate-200 px-2 py-1 text-xs" />
                  <button type="button" (click)="resolve(q, 'resolved')" class="rounded bg-emerald-600 px-2 py-1 text-xs font-semibold text-white">Resolve</button>
                  <button type="button" (click)="resolve(q, 'ignored')" class="rounded bg-slate-200 px-2 py-1 text-xs font-semibold text-slate-700">Ignore</button>
                </div>
                <span *ngIf="q.status !== 'open'" class="text-xs text-slate-500">{{ q.resolution_note || '—' }}</span>
              </td>
            </tr>
            <tr *ngIf="quarantine.length === 0"><td colspan="6" class="px-4 py-6 text-center text-sm text-slate-500">No quarantine rows.</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="mt-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" data-testid="sap-control-panel-note">
      SAP endpoints and controls are entitlement-gated. Non-SAP tenants cannot access SAP routes or data.
    </div>
  </section>
  `,
})
export class SapControlPanelComponent implements OnInit {
  tab: TabKey = 'sync-scope';
  loading = false;
  error = '';
  summary: SapReconciliationSummary | null = null;
  syncScopes: SapSyncScopeRow[] = [];
  approvals: SapApprovalRow[] = [];
  agents: SapAgentHealthRow[] = [];
  quarantine: SapQuarantineRow[] = [];
  quarantineStatus = 'open';
  resolutionNotes: Record<number, string> = {};

  constructor(private api: SapControlPlaneService) {}

  async ngOnInit(): Promise<void> {
    await this.reload();
  }

  async reload(): Promise<void> {
    this.loading = true;
    this.error = '';
    try {
      const [scopeRes, approvalRes, healthRes, reconRes] = await Promise.all([
        firstValueFrom(this.api.listSyncScope()),
        firstValueFrom(this.api.listApprovals()),
        firstValueFrom(this.api.listAgentHealth()),
        firstValueFrom(this.api.reconciliation()),
      ]);
      this.syncScopes = scopeRes?.data || [];
      this.approvals = approvalRes?.data || [];
      this.agents = healthRes?.data || [];
      this.summary = reconRes?.data || null;
      await this.loadQuarantine();
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || 'Failed to load SAP control plane';
    } finally {
      this.loading = false;
    }
  }

  async loadQuarantine(): Promise<void> {
    try {
      const res = await firstValueFrom(this.api.listQuarantine(this.quarantineStatus));
      this.quarantine = res?.data || [];
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || 'Failed to load quarantine';
    }
  }

  async saveScope(row: SapSyncScopeRow): Promise<void> {
    this.error = '';
    try {
      await firstValueFrom(this.api.updateSyncScope(row.entity_domain, {
        direction: row.direction,
        mode: row.mode,
        is_enabled: row.is_enabled,
        auto_post: row.auto_post,
        approval_required: row.approval_required,
        quarantine_policy: row.quarantine_policy,
      }));
      await this.reload();
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || `Failed to save scope ${row.entity_domain}`;
    }
  }

  async saveApproval(row: SapApprovalRow): Promise<void> {
    this.error = '';
    try {
      await firstValueFrom(this.api.updateApproval(row.domain, row.action, {
        required: row.required,
        min_approvals: row.min_approvals,
        approver_role_codes: row.approver_role_codes || [],
      }));
      await this.reload();
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || `Failed to save approval ${row.domain}/${row.action}`;
    }
  }

  async resolve(row: SapQuarantineRow, status: string): Promise<void> {
    this.error = '';
    try {
      await firstValueFrom(this.api.resolveQuarantine(row.id, status, this.resolutionNotes[row.id] || ''));
      await this.loadQuarantine();
      const recon = await firstValueFrom(this.api.reconciliation());
      this.summary = recon?.data || this.summary;
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || `Failed to resolve quarantine ${row.id}`;
    }
  }
}
