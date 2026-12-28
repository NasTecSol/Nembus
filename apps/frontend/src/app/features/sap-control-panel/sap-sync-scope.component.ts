import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { SapControlPlaneService, SapSyncScope } from '../../core/services/sap-control-plane.service';

@Component({
  selector: 'app-sap-sync-scope',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
  <section class="p-6 animate-fade-in">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-bold tracking-tight text-slate-900" data-testid="sap-sync-scope-title">SAP Sync Scope Matrix</h2>
        <p class="text-sm text-slate-500">Control per-entity direction, staging vs auto-post, and quarantine handling. Changes apply to SAP agent manifest polling.</p>
      </div>
      <div class="flex gap-2">
        <a routerLink="/sap/control-panel" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700">Control Panel</a>
        <button type="button" (click)="load()" class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white" data-testid="sap-sync-scope-refresh">Refresh</button>
      </div>
    </div>

    <div *ngIf="isLoading" class="py-10 text-center text-sm text-slate-500">Loading sync scope...</div>
    <div *ngIf="error" class="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="sap-sync-scope-error">{{ error }}</div>

    <div *ngIf="!isLoading" class="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
      <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="sap-sync-scope-table">
        <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th class="px-4 py-3">Entity Domain</th>
            <th class="px-4 py-3">Direction</th>
            <th class="px-4 py-3">Mode</th>
            <th class="px-4 py-3">Quarantine</th>
            <th class="px-4 py-3">Enabled</th>
            <th class="px-4 py-3">Auto Post</th>
            <th class="px-4 py-3">Approval</th>
            <th class="px-4 py-3">Action</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr *ngFor="let row of rows" class="hover:bg-slate-50" [attr.data-testid]="'sap-scope-row-' + row.entity_domain">
            <td class="px-4 py-3">
              <div class="font-medium text-slate-900">{{ row.entity_domain }}</div>
              <div class="text-[11px] text-slate-400">{{ row.is_customized ? 'customized' : 'catalog default' }}</div>
            </td>
            <td class="px-4 py-3">
              <select [(ngModel)]="row.direction" class="w-44 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs" [attr.data-testid]="'sap-scope-direction-' + row.entity_domain">
                <option value="sap_to_nembus">SAP → Nembus</option>
                <option value="nembus_to_sap">Nembus → SAP</option>
                <option value="bidirectional">Bidirectional</option>
                <option value="disabled">Disabled</option>
              </select>
            </td>
            <td class="px-4 py-3">
              <select [(ngModel)]="row.mode" class="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs" [attr.data-testid]="'sap-scope-mode-' + row.entity_domain">
                <option value="staging">Staging</option>
                <option value="auto_post">Auto Post</option>
              </select>
            </td>
            <td class="px-4 py-3">
              <select [(ngModel)]="row.quarantine_policy" class="w-44 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs" [attr.data-testid]="'sap-scope-quarantine-' + row.entity_domain">
                <option value="quarantine_on_error">Quarantine on error</option>
                <option value="reject">Reject</option>
                <option value="allow">Allow</option>
              </select>
            </td>
            <td class="px-4 py-3 text-center"><input type="checkbox" [(ngModel)]="row.is_enabled" [attr.data-testid]="'sap-scope-enabled-' + row.entity_domain" /></td>
            <td class="px-4 py-3 text-center"><input type="checkbox" [(ngModel)]="row.auto_post" [attr.data-testid]="'sap-scope-autopost-' + row.entity_domain" /></td>
            <td class="px-4 py-3 text-center"><input type="checkbox" [(ngModel)]="row.approval_required" [attr.data-testid]="'sap-scope-approval-' + row.entity_domain" /></td>
            <td class="px-4 py-3">
              <button type="button" (click)="save(row)" [disabled]="saving[row.entity_domain]" class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50" [attr.data-testid]="'sap-scope-save-' + row.entity_domain">
                {{ saving[row.entity_domain] ? 'Saving...' : 'Save' }}
              </button>
            </td>
          </tr>
          <tr *ngIf="rows.length === 0">
            <td colspan="8" class="px-4 py-10 text-center text-sm text-slate-500">No sync scope rows found. Provision a tenant with SAP integration enabled.</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
  `,
})
export class SapSyncScopeComponent implements OnInit {
  private readonly svc = inject(SapControlPlaneService);
  private readonly toasty = inject(ToastrService);
  rows: SapSyncScope[] = [];
  isLoading = false;
  error = '';
  saving: Record<string, boolean> = {};

  ngOnInit(): void { void this.load(); }

  async load(): Promise<void> {
    this.isLoading = true;
    this.error = '';
    try {
      const res = await firstValueFrom(this.svc.listSyncScope());
      this.rows = res?.data ?? [];
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || 'Failed to load SAP sync scope';
      this.rows = [];
    } finally {
      this.isLoading = false;
    }
  }

  async save(row: SapSyncScope): Promise<void> {
    this.saving[row.entity_domain] = true;
    try {
      const res = await firstValueFrom(this.svc.updateSyncScope(row.entity_domain, {
        direction: row.direction,
        mode: row.mode,
        quarantine_policy: row.quarantine_policy,
        is_enabled: row.is_enabled,
        auto_post: row.auto_post,
        approval_required: row.approval_required,
        metadata: row.metadata ?? {},
      }));
      const updated = res?.data;
      if (updated) Object.assign(row, updated);
      this.toasty.success(`Saved ${row.entity_domain}`);
    } catch (e: any) {
      this.toasty.error(e?.error?.message || `Failed to save ${row.entity_domain}`);
    } finally {
      this.saving[row.entity_domain] = false;
    }
  }
}
