import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { SapApprovalGovernance, SapControlPlaneService } from '../../core/services/sap-control-plane.service';

@Component({
  selector: 'app-sap-approvals',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
  <section class="p-6 animate-fade-in">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-bold tracking-tight text-slate-900" data-testid="sap-approvals-title">SAP Approval Governance</h2>
        <p class="text-sm text-slate-500">Configure approval gates for SAP-sensitive actions (invoice posting, credit notes, goods receipts, payments, quarantine release).</p>
      </div>
      <div class="flex gap-2">
        <a routerLink="/sap/control-panel" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700">Control Panel</a>
        <button type="button" (click)="load()" class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white" data-testid="sap-approvals-refresh">Refresh</button>
      </div>
    </div>

    <div *ngIf="isLoading" class="py-10 text-center text-sm text-slate-500">Loading approval policies...</div>
    <div *ngIf="error" class="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="sap-approvals-error">{{ error }}</div>

    <div *ngIf="!isLoading" class="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
      <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="sap-approvals-table">
        <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th class="px-4 py-3">Domain</th>
            <th class="px-4 py-3">Action</th>
            <th class="px-4 py-3">Enabled</th>
            <th class="px-4 py-3">Requires Approval</th>
            <th class="px-4 py-3">Required Permission</th>
            <th class="px-4 py-3">Action</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr *ngFor="let row of rows" class="hover:bg-slate-50" [attr.data-testid]="'sap-approval-row-' + row.domain + '-' + row.action">
            <td class="px-4 py-3 font-medium text-slate-900">{{ row.domain }}</td>
            <td class="px-4 py-3 text-slate-700">{{ row.action }}</td>
            <td class="px-4 py-3 text-center"><input type="checkbox" [(ngModel)]="row.is_enabled" [attr.data-testid]="'sap-approval-enabled-' + row.domain + '-' + row.action" /></td>
            <td class="px-4 py-3 text-center"><input type="checkbox" [(ngModel)]="row.requires_approval" [attr.data-testid]="'sap-approval-required-' + row.domain + '-' + row.action" /></td>
            <td class="px-4 py-3">
              <input [(ngModel)]="row.required_permission" placeholder="e.g. sap.approve" class="w-52 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs" [attr.data-testid]="'sap-approval-perm-' + row.domain + '-' + row.action" />
            </td>
            <td class="px-4 py-3">
              <button type="button" (click)="save(row)" [disabled]="saving[key(row)]" class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50" [attr.data-testid]="'sap-approval-save-' + row.domain + '-' + row.action">
                {{ saving[key(row)] ? 'Saving...' : 'Save' }}
              </button>
            </td>
          </tr>
          <tr *ngIf="rows.length === 0">
            <td colspan="6" class="px-4 py-10 text-center text-sm text-slate-500">No SAP approval policies found. SAP policies are seeded only for SAP-entitled tenants.</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
  `,
})
export class SapApprovalsComponent implements OnInit {
  private readonly svc = inject(SapControlPlaneService);
  private readonly toasty = inject(ToastrService);
  rows: SapApprovalGovernance[] = [];
  isLoading = false;
  error = '';
  saving: Record<string, boolean> = {};

  ngOnInit(): void { void this.load(); }
  key(row: SapApprovalGovernance): string { return `${row.domain}:${row.action}`; }

  async load(): Promise<void> {
    this.isLoading = true;
    this.error = '';
    try {
      const res = await firstValueFrom(this.svc.listApprovals());
      this.rows = (res?.data ?? []).map(r => ({ ...r, required_permission: r.required_permission ?? '' }));
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || 'Failed to load SAP approval policies';
      this.rows = [];
    } finally {
      this.isLoading = false;
    }
  }

  async save(row: SapApprovalGovernance): Promise<void> {
    const k = this.key(row);
    this.saving[k] = true;
    try {
      const res = await firstValueFrom(this.svc.updateApproval(row.domain, row.action, {
        is_enabled: row.is_enabled,
        requires_approval: row.requires_approval,
        required_permission: row.required_permission || null,
        rules: row.rules ?? {},
      }));
      const updated = res?.data;
      if (updated) Object.assign(row, { ...updated, required_permission: updated.required_permission ?? '' });
      this.toasty.success(`Saved ${row.domain}/${row.action}`);
    } catch (e: any) {
      this.toasty.error(e?.error?.message || `Failed to save ${row.domain}/${row.action}`);
    } finally {
      this.saving[k] = false;
    }
  }
}
