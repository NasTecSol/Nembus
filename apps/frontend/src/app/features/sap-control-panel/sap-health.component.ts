import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { SapAgentHealth, SapControlPlaneService, SapQuarantineEvent, SapReconciliationSummary } from '../../core/services/sap-control-plane.service';

@Component({
  selector: 'app-sap-health',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
  <section class="p-6 animate-fade-in space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-bold tracking-tight text-slate-900" data-testid="sap-health-title">SAP Agent Health &amp; Quarantine</h2>
        <p class="text-sm text-slate-500">Operational visibility for SAP agent connectivity, staging/reconciliation, and quarantine resolution.</p>
      </div>
      <div class="flex gap-2">
        <a routerLink="/sap/control-panel" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700">Control Panel</a>
        <button type="button" (click)="loadAll()" class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white" data-testid="sap-health-refresh">Refresh</button>
      </div>
    </div>

    <div *ngIf="error" class="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="sap-health-error">{{ error }}</div>

    <!-- Reconciliation summary -->
    <div class="grid gap-4 md:grid-cols-4" data-testid="sap-recon-summary">
      <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Sync Scope</div>
        <div class="mt-2 text-2xl font-bold text-slate-900">{{ summary?.sync_scope_enabled ?? 0 }} <span class="text-sm font-medium text-slate-400">/ {{ summary?.sync_scope_total ?? 0 }}</span></div>
        <div class="text-xs text-slate-500">enabled domains</div>
      </div>
      <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Quarantined</div>
        <div class="mt-2 text-2xl font-bold text-amber-600">{{ summary?.quarantine_by_status?.['quarantined'] ?? 0 }}</div>
        <div class="text-xs text-slate-500">needs attention</div>
      </div>
      <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Resolved</div>
        <div class="mt-2 text-2xl font-bold text-emerald-600">{{ (summary?.quarantine_by_status?.['resolved'] ?? 0) + (summary?.quarantine_by_status?.['retried'] ?? 0) }}</div>
        <div class="text-xs text-slate-500">resolved/retried</div>
      </div>
      <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Agents</div>
        <div class="mt-2 text-2xl font-bold text-slate-900">{{ agents.length }}</div>
        <div class="text-xs text-slate-500">paired agent(s)</div>
      </div>
    </div>

    <!-- Agent health -->
    <div class="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div class="border-b border-slate-100 px-4 py-3">
        <h3 class="text-sm font-semibold text-slate-900">Agent Health</h3>
      </div>
      <div class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="sap-agent-health-table">
          <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th class="px-4 py-3">Agent</th>
              <th class="px-4 py-3">Status</th>
              <th class="px-4 py-3">Version</th>
              <th class="px-4 py-3">Queue</th>
              <th class="px-4 py-3">Last Seen</th>
              <th class="px-4 py-3">Last Error</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr *ngFor="let a of agents" [attr.data-testid]="'sap-agent-row-' + a.agent_id">
              <td class="px-4 py-3">
                <div class="font-medium text-slate-900">{{ a.agent_name || a.agent_id }}</div>
                <div class="text-[11px] text-slate-400 font-mono">{{ a.agent_id }}</div>
              </td>
              <td class="px-4 py-3">
                <span class="rounded-full px-2 py-0.5 text-xs font-semibold"
                  [class.bg-emerald-50]="a.status === 'healthy' || a.status === 'ok'"
                  [class.text-emerald-700]="a.status === 'healthy' || a.status === 'ok'"
                  [class.bg-amber-50]="a.status === 'unknown' || a.status === 'degraded'"
                  [class.text-amber-700]="a.status === 'unknown' || a.status === 'degraded'"
                  [class.bg-red-50]="a.status === 'error' || a.status === 'offline'"
                  [class.text-red-700]="a.status === 'error' || a.status === 'offline'">{{ a.status }}</span>
              </td>
              <td class="px-4 py-3 text-xs text-slate-600">{{ a.agent_version || '—' }}</td>
              <td class="px-4 py-3 text-xs text-slate-600">{{ a.queue_depth }}</td>
              <td class="px-4 py-3 text-xs text-slate-600">{{ a.last_seen_at || a.reported_at || '—' }}</td>
              <td class="px-4 py-3 text-xs text-red-600 max-w-xs truncate" [title]="a.last_error || ''">{{ a.last_error || '—' }}</td>
            </tr>
            <tr *ngIf="agents.length === 0">
              <td colspan="6" class="px-4 py-8 text-center text-sm text-slate-500">No SAP agent pairings found.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Latest batch by domain -->
    <div class="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div class="border-b border-slate-100 px-4 py-3">
        <h3 class="text-sm font-semibold text-slate-900">Latest Staging Batch by Domain</h3>
      </div>
      <div class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="sap-batches-table">
          <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr><th class="px-4 py-3">Domain</th><th class="px-4 py-3">Batch</th><th class="px-4 py-3">Status</th><th class="px-4 py-3">Records</th><th class="px-4 py-3">Created</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr *ngFor="let b of (summary?.latest_batch_by_domain || [])">
              <td class="px-4 py-3 font-medium text-slate-900">{{ b.domain }}</td>
              <td class="px-4 py-3 font-mono text-xs text-slate-600">{{ b.batch_id }}</td>
              <td class="px-4 py-3 text-xs text-slate-700">{{ b.status }}</td>
              <td class="px-4 py-3 text-xs text-slate-700">{{ b.record_count }}</td>
              <td class="px-4 py-3 text-xs text-slate-500">{{ b.created_at }}</td>
            </tr>
            <tr *ngIf="!(summary?.latest_batch_by_domain?.length)">
              <td colspan="5" class="px-4 py-8 text-center text-sm text-slate-500">No staging batches recorded yet.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Quarantine -->
    <div class="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <h3 class="text-sm font-semibold text-slate-900">Quarantine Queue</h3>
        <div class="flex items-center gap-2">
          <select [(ngModel)]="quarantineStatus" (change)="loadQuarantine()" class="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs" data-testid="sap-quarantine-filter">
            <option value="">All statuses</option>
            <option value="quarantined">Quarantined</option>
            <option value="retried">Retried</option>
            <option value="resolved">Resolved</option>
            <option value="ignored">Ignored</option>
          </select>
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="sap-quarantine-table">
          <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th class="px-4 py-3">ID</th>
              <th class="px-4 py-3">Domain</th>
              <th class="px-4 py-3">Status</th>
              <th class="px-4 py-3">Error</th>
              <th class="px-4 py-3">Created</th>
              <th class="px-4 py-3">Resolution</th>
              <th class="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr *ngFor="let q of quarantine" [attr.data-testid]="'sap-quarantine-row-' + q.id">
              <td class="px-4 py-3 font-mono text-xs text-slate-600">#{{ q.id }}</td>
              <td class="px-4 py-3 text-slate-800">{{ q.entity_domain }}<div class="text-[11px] text-slate-400">{{ q.source_ref || q.batch_id || '' }}</div></td>
              <td class="px-4 py-3">
                <span class="rounded-full px-2 py-0.5 text-xs font-semibold"
                  [class.bg-amber-50]="q.status === 'quarantined'" [class.text-amber-700]="q.status === 'quarantined'"
                  [class.bg-emerald-50]="q.status === 'resolved' || q.status === 'retried'" [class.text-emerald-700]="q.status === 'resolved' || q.status === 'retried'"
                  [class.bg-slate-100]="q.status === 'ignored'" [class.text-slate-700]="q.status === 'ignored'">{{ q.status }}</span>
              </td>
              <td class="px-4 py-3 text-xs text-red-600 max-w-xs truncate" [title]="q.error_message || ''">{{ q.error_message || '—' }}</td>
              <td class="px-4 py-3 text-xs text-slate-500">{{ q.created_at || '—' }}</td>
              <td class="px-4 py-3 text-xs text-slate-500 max-w-xs truncate" [title]="q.resolution_note || ''">{{ q.resolution_note || '—' }}</td>
              <td class="px-4 py-3">
                <div class="flex gap-1" *ngIf="q.status === 'quarantined'">
                  <button type="button" (click)="resolve(q, 'retried')" class="rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50" [attr.data-testid]="'sap-q-retry-' + q.id">Retry</button>
                  <button type="button" (click)="resolve(q, 'resolved')" class="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100" [attr.data-testid]="'sap-q-resolve-' + q.id">Resolve</button>
                  <button type="button" (click)="resolve(q, 'ignored')" class="rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-50" [attr.data-testid]="'sap-q-ignore-' + q.id">Ignore</button>
                </div>
                <span *ngIf="q.status !== 'quarantined'" class="text-xs text-slate-400">—</span>
              </td>
            </tr>
            <tr *ngIf="quarantine.length === 0">
              <td colspan="7" class="px-4 py-8 text-center text-sm text-slate-500">No quarantine events found.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
  `,
})
export class SapHealthComponent implements OnInit {
  private readonly svc = inject(SapControlPlaneService);
  private readonly toasty = inject(ToastrService);

  agents: SapAgentHealth[] = [];
  quarantine: SapQuarantineEvent[] = [];
  summary: SapReconciliationSummary | null = null;
  quarantineStatus = '';
  isLoading = false;
  error = '';

  ngOnInit(): void { void this.loadAll(); }

  async loadAll(): Promise<void> {
    this.isLoading = true;
    this.error = '';
    try {
      await Promise.all([this.loadHealth(), this.loadQuarantine(), this.loadSummary()]);
    } finally {
      this.isLoading = false;
    }
  }

  async loadHealth(): Promise<void> {
    try {
      const res = await firstValueFrom(this.svc.listAgentHealth());
      this.agents = res?.data ?? [];
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || 'Failed to load agent health';
      this.agents = [];
    }
  }

  async loadQuarantine(): Promise<void> {
    try {
      const res = await firstValueFrom(this.svc.listQuarantine({ status: this.quarantineStatus || undefined, limit: 50 }));
      this.quarantine = res?.data ?? [];
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || 'Failed to load quarantine events';
      this.quarantine = [];
    }
  }

  async loadSummary(): Promise<void> {
    try {
      const res = await firstValueFrom(this.svc.reconciliationSummary());
      this.summary = res?.data ?? null;
    } catch {
      this.summary = null;
    }
  }

  async resolve(q: SapQuarantineEvent, status: 'retried' | 'resolved' | 'ignored'): Promise<void> {
    const note = status === 'ignored' ? 'Ignored from control panel' : status === 'retried' ? 'Retry requested from control panel' : 'Resolved from control panel';
    try {
      const res = await firstValueFrom(this.svc.resolveQuarantine(q.id, { status, resolution_note: note }));
      const updated = res?.data;
      if (updated) Object.assign(q, updated);
      this.toasty.success(`Quarantine #${q.id} marked ${status}`);
      await this.loadSummary();
    } catch (e: any) {
      this.toasty.error(e?.error?.message || `Failed to resolve quarantine #${q.id}`);
    }
  }
}
