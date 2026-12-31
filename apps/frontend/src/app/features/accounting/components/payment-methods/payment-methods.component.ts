import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import { environment } from '../../../../../environments/environment';

interface PaymentMethodRow {
  id: number;
  code: string;
  name: string;
  name_ar?: string;
  method_kind?: string;
  provider?: string;
  clearing_role_key?: string;
  is_gateway?: boolean;
  is_enabled?: boolean;
  is_active?: boolean;
  display_order?: number;
  config?: any;
}

interface ApiResponse<T> { code: number; message: string; data: T; }

@Component({
  selector: 'app-payment-methods',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, ...ERP_UI_KIT],
  template: `
  <app-erp-page-shell title="Payment Methods" subtitle="LocalePack payment methods with clearing roles and encrypted gateway settings. Gateway methods are disabled by default.">
    <div actions class="flex items-center gap-2">
      <button type="button" (click)="load()" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700" data-testid="payment-methods-refresh">Refresh</button>
    </div>

    <div *ngIf="error" class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" data-testid="payment-methods-error">{{ error }}</div>
    <div *ngIf="success" class="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700" data-testid="payment-methods-success">{{ success }}</div>
    <div *ngIf="loading" class="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading payment methods...</div>

    <app-erp-table-card *ngIf="!loading" [empty]="rows.length === 0" emptyTitle="No payment methods" emptyDescription="Payment methods are seeded by LocalePack during provisioning or pack upgrade.">
      <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="payment-methods-table">
        <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th class="px-4 py-3">Code</th>
            <th class="px-4 py-3">Name</th>
            <th class="px-4 py-3">Kind</th>
            <th class="px-4 py-3">Provider</th>
            <th class="px-4 py-3">Clearing Role</th>
            <th class="px-4 py-3">Gateway</th>
            <th class="px-4 py-3">Enabled</th>
            <th class="px-4 py-3">Config (JSON)</th>
            <th class="px-4 py-3">Action</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr *ngFor="let row of rows" [attr.data-testid]="'payment-method-row-' + row.code">
            <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ row.code }}</td>
            <td class="px-4 py-3">
              <div class="font-medium text-slate-900">{{ row.name }}</div>
              <div *ngIf="row.name_ar" class="text-xs text-slate-500">{{ row.name_ar }}</div>
            </td>
            <td class="px-4 py-3 text-xs text-slate-600">{{ row.method_kind || '—' }}</td>
            <td class="px-4 py-3 text-xs text-slate-600">{{ row.provider || '—' }}</td>
            <td class="px-4 py-3 font-mono text-[11px] text-slate-600">{{ row.clearing_role_key || '—' }}</td>
            <td class="px-4 py-3 text-xs">{{ row.is_gateway ? 'Yes' : 'No' }}</td>
            <td class="px-4 py-3">
              <label class="inline-flex items-center gap-2 text-xs">
                <input type="checkbox" [(ngModel)]="row.is_enabled" [attr.data-testid]="'payment-method-enabled-' + row.code" />
                <span>{{ row.is_enabled ? 'Enabled' : 'Disabled' }}</span>
              </label>
            </td>
            <td class="px-4 py-3">
              <textarea [(ngModel)]="row._configText" rows="2" class="w-56 rounded border border-slate-200 px-2 py-1 font-mono text-[11px]" [attr.data-testid]="'payment-method-config-' + row.code" placeholder='{"merchant_id":"..."}'></textarea>
            </td>
            <td class="px-4 py-3">
              <button type="button" (click)="save(row)" class="rounded bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white" [attr.data-testid]="'payment-method-save-' + row.code">Save</button>
            </td>
          </tr>
        </tbody>
      </table>
    </app-erp-table-card>

    <div class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
      Gateway credentials should be stored as encrypted tenant-scoped config by the backend payment adapters. Keep secrets out of UI logs. Clearing account mapping is controlled by LocalePack role keys and pack upgrades.
    </div>
  </app-erp-page-shell>
  `,
})
export class PaymentMethodsComponent implements OnInit {
  loading = false;
  error = '';
  success = '';
  rows: Array<PaymentMethodRow & { _configText?: string }> = [];
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;
  private readonly base = `${this.baseUrl}/api/v1/settings/payment-methods`;

  constructor(private http: HttpClient) {}

  ngOnInit(): void { void this.load(); }

  async load(): Promise<void> {
    this.loading = true;
    this.error = '';
    this.success = '';
    try {
      const res = await firstValueFrom(this.http.get<ApiResponse<PaymentMethodRow[]>>(this.base));
      this.rows = (res?.data || []).map((r) => ({ ...r, _configText: r.config ? JSON.stringify(r.config, null, 0) : '' }));
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || 'Failed to load payment methods';
    } finally {
      this.loading = false;
    }
  }

  async save(row: PaymentMethodRow & { _configText?: string }): Promise<void> {
    this.error = '';
    this.success = '';
    let config: any = undefined;
    const raw = (row._configText || '').trim();
    if (raw) {
      try { config = JSON.parse(raw); } catch { this.error = `Invalid JSON config for ${row.code}`; return; }
    }
    try {
      await firstValueFrom(this.http.put<ApiResponse<PaymentMethodRow>>(`${this.base}/${encodeURIComponent(row.code)}`, {
        is_enabled: !!row.is_enabled,
        is_active: row.is_active !== false,
        config,
      }));
      this.success = `Saved ${row.code}`;
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || `Failed to save ${row.code}`;
    }
  }
}
