import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import { environment } from '../../../../../environments/environment';

interface TaxCategoryComponentRow {
  id: number;
  tax_category_id: number;
  code: string;
  name: string;
  name_ar?: string;
  rate: number | string;
  sequence: number;
  is_inclusive: boolean;
  applies_on: string;
  gl_role_key?: string;
  compliance_code?: string;
  is_active: boolean;
}

interface TaxCategory {
  id: number;
  name: string;
  code: string;
  tax_rate: number | string;
  is_inclusive: boolean;
  is_active: boolean;
  description?: string;
  compliance_code?: string;
  is_compound?: boolean;
  system_role_key?: string;
  components?: TaxCategoryComponentRow[];
}

interface ApiResponse<T> { code: number; message: string; data: T; }

@Component({
  selector: 'app-tax-categories',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, ...ERP_UI_KIT],
  template: `
  <app-erp-page-shell title="Tax Categories" subtitle="LocalePack-driven tax categories and stacked/compound tax metadata. Historical tax snapshots remain immutable.">
    <div actions class="flex items-center gap-2">
      <a routerLink="/accounting/chart-of-accounts" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700">Chart of Accounts</a>
      <a routerLink="/accounting/payment-methods" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700">Payment Methods</a>
      <button type="button" (click)="load()" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700" data-testid="tax-categories-refresh">Refresh</button>
    </div>

    <div *ngIf="error" class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" data-testid="tax-categories-error">{{ error }}</div>
    <div *ngIf="loading" class="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading tax categories...</div>

    <app-erp-table-card *ngIf="!loading" [empty]="rows.length === 0" emptyTitle="No tax categories" emptyDescription="Tax categories are seeded by LocalePack during provisioning or pack upgrade.">
      <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="tax-categories-table">
        <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th class="px-4 py-3">Code</th>
            <th class="px-4 py-3">Name</th>
            <th class="px-4 py-3">Rate %</th>
            <th class="px-4 py-3">Type</th>
            <th class="px-4 py-3">Inclusive</th>
            <th class="px-4 py-3">Compound</th>
            <th class="px-4 py-3">Compliance</th>
            <th class="px-4 py-3">Role Key</th>
            <th class="px-4 py-3">Status</th>
            <th class="px-4 py-3">Components</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <ng-container *ngFor="let row of rows">
            <tr [attr.data-testid]="'tax-category-row-' + row.code">
              <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ row.code }}</td>
              <td class="px-4 py-3 font-medium text-slate-900">
                {{ row.name }}
                <span *ngIf="row.is_compound" class="ml-2 rounded bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">stacked</span>
              </td>
              <td class="px-4 py-3 text-xs">{{ row.tax_rate | number:'1.2-2' }}</td>
              <td class="px-4 py-3 text-xs text-slate-600">{{ (row.is_compound ? 'compound' : 'simple') }}</td>
              <td class="px-4 py-3 text-xs">{{ row.is_inclusive ? 'Yes' : 'No' }}</td>
              <td class="px-4 py-3 text-xs">{{ row.is_compound ? 'Yes' : 'No' }}</td>
              <td class="px-4 py-3 text-xs text-slate-600">{{ row.compliance_code || '—' }}</td>
              <td class="px-4 py-3 font-mono text-[11px] text-slate-600">{{ row.system_role_key || '—' }}</td>
              <td class="px-4 py-3"><app-erp-status-pill [status]="row.is_active ? 'active' : 'inactive'" [tone]="row.is_active ? 'success' : 'neutral'"></app-erp-status-pill></td>
              <td class="px-4 py-3 text-xs">
                <button *ngIf="(row.components?.length || 0) > 0" type="button" (click)="toggle(row.id)" class="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50" [attr.data-testid]="'tax-components-toggle-' + row.code">
                  {{ expanded[row.id] ? 'Hide' : 'Show' }} ({{ row.components?.length }})
                </button>
                <span *ngIf="!(row.components?.length)" class="text-slate-400">—</span>
              </td>
            </tr>
            <tr *ngIf="expanded[row.id] && (row.components?.length || 0) > 0" [attr.data-testid]="'tax-components-row-' + row.code">
              <td colspan="10" class="bg-slate-50 px-6 py-3">
                <div class="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Stacked Components (parallel on net base)</div>
                <table class="min-w-full text-xs">
                  <thead class="text-left text-[10px] uppercase tracking-wider text-slate-500">
                    <tr><th class="py-1 pr-3">Seq</th><th class="py-1 pr-3">Code</th><th class="py-1 pr-3">Name</th><th class="py-1 pr-3">Rate %</th><th class="py-1 pr-3">Applies On</th><th class="py-1 pr-3">GL Role</th><th class="py-1 pr-3">Compliance</th><th class="py-1">Active</th></tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let c of row.components" class="border-t border-slate-200">
                      <td class="py-1 pr-3 font-mono">{{ c.sequence }}</td>
                      <td class="py-1 pr-3 font-mono">{{ c.code }}</td>
                      <td class="py-1 pr-3">{{ c.name }}<span *ngIf="c.name_ar" class="ml-1 text-slate-400" dir="rtl">{{ c.name_ar }}</span></td>
                      <td class="py-1 pr-3">{{ c.rate | number:'1.2-2' }}</td>
                      <td class="py-1 pr-3">{{ c.applies_on }}</td>
                      <td class="py-1 pr-3 font-mono text-[11px] text-indigo-700">{{ c.gl_role_key || '—' }}</td>
                      <td class="py-1 pr-3">{{ c.compliance_code || '—' }}</td>
                      <td class="py-1">{{ c.is_active ? 'Yes' : 'No' }}</td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </ng-container>
        </tbody>
      </table>
    </app-erp-table-card>

    <div class="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
      Stacked tax components (parallel compound rules) are provisioned by LocalePack and applied by the shared tax engine for online/offline POS parity. Historical transaction tax snapshots are never rewritten by pack upgrades.
    </div>
  </app-erp-page-shell>
  `,
})
export class TaxCategoriesComponent implements OnInit {
  loading = false;
  error = '';
  rows: TaxCategory[] = [];
  expanded: Record<number, boolean> = {};
  constructor(private http: HttpClient) {}

  ngOnInit(): void { void this.load(); }

  toggle(id: number): void { this.expanded[id] = !this.expanded[id]; }

  async load(): Promise<void> {
    this.loading = true;
    this.error = '';
    try {
      const baseUrl =
        !environment.production &&
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
          ? ''
          : environment.baseUrl;
      const res = await firstValueFrom(this.http.get<ApiResponse<TaxCategory[]>>(`${baseUrl}/api/tax-categories`));
      this.rows = (res?.data || []) as TaxCategory[];
      // auto-expand compound rows that have components
      for (const r of this.rows) {
        if (r.is_compound && (r.components?.length || 0) > 0) this.expanded[r.id] = true;
      }
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || 'Failed to load tax categories';
    } finally {
      this.loading = false;
    }
  }
}
