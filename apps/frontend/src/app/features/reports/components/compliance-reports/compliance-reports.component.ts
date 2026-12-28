import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import {
  AvailableComplianceReports,
  BilingualFinancialReport,
  ComplianceDateRange,
  ComplianceReportsService,
  ComplianceVATReturn,
  FBRSalesTaxReconciliation,
  ProvincialTaxBreakdown,
  WHTDeductionLedger,
} from '../../../../core/services/compliance-reports.service';

@Component({
  selector: 'app-compliance-reports',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, ...ERP_UI_KIT],
  template: `
    <app-erp-page-shell
      title="Statutory Compliance Reports"
      subtitle="Country-isolated statutory reports driven by tenant country, semantic GL role keys and immutable per-line tax breakdowns."
      widthClass="max-w-7xl"
    >
      <div actions class="flex flex-wrap items-end gap-2">
        <label class="flex flex-col text-xs font-semibold text-slate-500">
          From
          <input
            type="date"
            [(ngModel)]="dateFrom"
            name="dateFrom"
            class="mt-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-700"
            data-testid="compliance-date-from"
          />
        </label>
        <label class="flex flex-col text-xs font-semibold text-slate-500">
          To
          <input
            type="date"
            [(ngModel)]="dateTo"
            name="dateTo"
            class="mt-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-700"
            data-testid="compliance-date-to"
          />
        </label>
        <button
          type="button"
          (click)="loadReport()"
          [disabled]="loadingReport || !selectedCode"
          class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          data-testid="compliance-load"
        >
          {{ loadingReport ? 'Loading...' : 'Run report' }}
        </button>
        <button
          type="button"
          (click)="exportCsv()"
          [disabled]="!hasExportableReport()"
          class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-40"
          data-testid="compliance-export-csv"
        >
          Export CSV
        </button>
      </div>

      <div filters class="flex flex-wrap items-center gap-2">
        <span class="text-xs font-semibold uppercase tracking-wider text-slate-500">Country</span>
        <span class="rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-semibold text-white" data-testid="compliance-country">
          {{ available?.country_code || '—' }}
        </span>
        <span class="text-xs text-slate-500">{{ available?.currency || '' }}</span>
        <span *ngIf="available?.regime" class="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700">
          {{ available?.regime }}
        </span>
        <span class="ml-2 text-xs text-slate-400">Organization #{{ available?.organization_id ?? '—' }}</span>
      </div>

      <div
        *ngIf="error"
        class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        data-testid="compliance-error"
      >
        {{ error }}
      </div>

      <div *ngIf="loadingAvailable" class="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading compliance report catalog...
      </div>

      <div
        *ngIf="!loadingAvailable && available && available.reports.length === 0"
        class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        data-testid="compliance-no-reports"
      >
        No statutory compliance reports are configured for country {{ available.country_code || '(unset)' }}.
      </div>

      <div *ngIf="!loadingAvailable && available && available.reports.length > 0" class="flex flex-wrap gap-2" data-testid="compliance-report-tabs">
        <button
          *ngFor="let r of available.reports"
          type="button"
          (click)="selectReport(r.code)"
          [attr.data-testid]="'compliance-tab-' + r.code"
          class="rounded-xl border px-4 py-2 text-left text-sm transition"
          [class.border-slate-900]="selectedCode === r.code"
          [class.bg-slate-900]="selectedCode === r.code"
          [class.text-white]="selectedCode === r.code"
          [class.border-slate-200]="selectedCode !== r.code"
          [class.bg-white]="selectedCode !== r.code"
          [class.text-slate-700]="selectedCode !== r.code"
        >
          <div class="font-semibold">{{ r.name }}</div>
          <div class="text-xs" [class.text-slate-300]="selectedCode === r.code" [class.text-slate-500]="selectedCode !== r.code">
            {{ r.name_local || r.code }}
          </div>
        </button>
      </div>

      <div *ngIf="loadingReport" class="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Generating compliance report...
      </div>

      <!-- SA — ZATCA VAT Return Summary -->
      <ng-container *ngIf="!loadingReport && vat as v">
        <div class="flex flex-wrap items-center gap-3 text-sm text-slate-600" data-testid="vat-return-header">
          <span class="font-semibold text-slate-900">ZATCA VAT Return Summary</span>
          <span>{{ v.date_from || '…' }} → {{ v.date_to || '…' }}</span>
          <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">{{ v.currency }}</span>
        </div>
        <app-erp-table-card [empty]="v.buckets.length === 0" emptyTitle="No VAT lines in range">
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="vat-return-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Code</th>
                <th class="px-4 py-3">Compliance bucket</th>
                <th class="px-4 py-3 text-right">Sales net</th>
                <th class="px-4 py-3 text-right">Sales VAT</th>
                <th class="px-4 py-3 text-right">Purchases net</th>
                <th class="px-4 py-3 text-right">Purchases VAT</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let b of v.buckets" [attr.data-testid]="'vat-bucket-' + b.code">
                <td class="px-4 py-3">
                  <app-erp-status-pill [status]="b.code" tone="info"></app-erp-status-pill>
                </td>
                <td class="px-4 py-3">
                  <div class="font-medium text-slate-900">{{ b.label_en }}</div>
                  <div class="text-xs text-slate-500" dir="rtl">{{ b.label_ar }}</div>
                </td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ b.sales_net | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ b.sales_tax | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ b.purchases_net | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ b.purchases_tax | number:'1.2-2' }}</td>
              </tr>
            </tbody>
            <tfoot class="bg-slate-50 text-sm font-semibold text-slate-900">
              <tr>
                <td class="px-4 py-3" colspan="2">Totals</td>
                <td class="px-4 py-3 text-right tabular-nums">{{ v.total_sales_net | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums">{{ v.total_sales_tax | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums">{{ v.total_purchases_net | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums">{{ v.total_purchases_tax | number:'1.2-2' }}</td>
              </tr>
              <tr>
                <td class="px-4 py-3" colspan="5">Net VAT payable (Sales VAT − Purchases VAT)</td>
                <td class="px-4 py-3 text-right tabular-nums" data-testid="vat-net-payable">{{ v.net_vat_payable | number:'1.2-2' }}</td>
              </tr>
            </tfoot>
          </table>
        </app-erp-table-card>
      </ng-container>

      <!-- SA — Bilingual Trial Balance & Balance Sheet -->
      <ng-container *ngIf="!loadingReport && bilingual as bf">
        <div class="flex flex-wrap items-center gap-3 text-sm text-slate-600" data-testid="bilingual-header">
          <span class="font-semibold text-slate-900">Bilingual Trial Balance &amp; Balance Sheet</span>
          <span>{{ bf.date_from || '…' }} → {{ bf.date_to || '…' }}</span>
          <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">{{ bf.currency }}</span>
          <app-erp-status-pill
            [status]="bf.trial_balance.balanced ? 'balanced' : 'unbalanced'"
            [tone]="bf.trial_balance.balanced ? 'success' : 'danger'"
          ></app-erp-status-pill>
          <app-erp-status-pill
            [status]="bf.balance_sheet.balanced ? 'balance sheet balanced' : 'balance sheet mismatch'"
            [tone]="bf.balance_sheet.balanced ? 'success' : 'danger'"
          ></app-erp-status-pill>
        </div>

        <app-erp-table-card
          [empty]="bf.trial_balance.rows.length === 0"
          emptyTitle="No trial balance rows"
          emptyDescription="No posted journal activity in the selected period."
        >
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="bilingual-trial-balance-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Code</th>
                <th class="px-4 py-3">Account (EN)</th>
                <th class="px-4 py-3">الحساب (AR)</th>
                <th class="px-4 py-3">System role</th>
                <th class="px-4 py-3 text-right">Debit</th>
                <th class="px-4 py-3 text-right">Credit</th>
                <th class="px-4 py-3 text-right">Balance</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let row of bf.trial_balance.rows" [attr.data-testid]="'bilingual-tb-row-' + row.account_code">
                <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ row.account_code }}</td>
                <td class="px-4 py-3 font-medium text-slate-900">{{ row.name_en }}</td>
                <td class="px-4 py-3 text-slate-700" dir="rtl">{{ row.name_ar }}</td>
                <td class="px-4 py-3 font-mono text-xs text-slate-500">{{ row.system_role_key || '—' }}</td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ row.debit | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ row.credit | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums font-medium text-slate-900">{{ row.balance | number:'1.2-2' }}</td>
              </tr>
            </tbody>
            <tfoot class="bg-slate-50 text-sm font-semibold text-slate-900">
              <tr>
                <td class="px-4 py-3" colspan="4">Total debit / credit</td>
                <td class="px-4 py-3 text-right tabular-nums">{{ bf.trial_balance.total_debit | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums">{{ bf.trial_balance.total_credit | number:'1.2-2' }}</td>
                <td class="px-4 py-3"></td>
              </tr>
            </tfoot>
          </table>
        </app-erp-table-card>

        <div class="grid gap-4 md:grid-cols-2" data-testid="bilingual-balance-sheet">
          <div
            *ngFor="let section of bf.balance_sheet.sections"
            class="rounded-2xl border border-slate-200 bg-white shadow-sm"
            [attr.data-testid]="'bs-section-' + section.key"
          >
            <div class="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div>
                <div class="text-sm font-semibold text-slate-900">{{ section.label_en }}</div>
                <div class="text-xs text-slate-500" dir="rtl">{{ section.label_ar }}</div>
              </div>
              <div class="text-sm font-bold tabular-nums text-slate-900">{{ section.total | number:'1.2-2' }}</div>
            </div>
            <table class="min-w-full divide-y divide-slate-100 text-xs">
              <tbody class="divide-y divide-slate-100">
                <tr *ngFor="let line of section.lines">
                  <td class="px-4 py-2 font-mono text-slate-500">{{ line.account_code }}</td>
                  <td class="px-4 py-2">
                    <div class="font-medium text-slate-800">{{ line.name_en }}</div>
                    <div class="text-slate-500" dir="rtl">{{ line.name_ar }}</div>
                  </td>
                  <td class="px-4 py-2 text-right tabular-nums text-slate-700">{{ line.balance | number:'1.2-2' }}</td>
                </tr>
                <tr *ngIf="section.lines.length === 0">
                  <td class="px-4 py-4 text-center text-slate-400" colspan="3">No accounts</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="grid gap-4 md:grid-cols-4" data-testid="bilingual-balance-sheet-summary">
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Total Assets</div>
            <div class="mt-2 text-xl font-bold tabular-nums text-slate-900">{{ bf.balance_sheet.total_assets | number:'1.2-2' }}</div>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Liabilities + Equity</div>
            <div class="mt-2 text-xl font-bold tabular-nums text-slate-900">{{ bf.balance_sheet.total_liabilities_and_equity | number:'1.2-2' }}</div>
            <div class="text-xs text-slate-500">
              L {{ bf.balance_sheet.total_liabilities | number:'1.2-2' }} · E {{ bf.balance_sheet.total_equity | number:'1.2-2' }}
            </div>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Net Income</div>
            <div class="mt-2 text-xl font-bold tabular-nums text-slate-900">{{ bf.balance_sheet.net_income | number:'1.2-2' }}</div>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Revenue / Expense</div>
            <div class="mt-2 text-sm font-semibold tabular-nums text-slate-900">{{ bf.balance_sheet.total_revenue | number:'1.2-2' }}</div>
            <div class="text-xs tabular-nums text-slate-500">{{ bf.balance_sheet.total_expense | number:'1.2-2' }}</div>
          </div>
        </div>
      </ng-container>

      <!-- PK — FBR Monthly Sales Tax Reconciliation -->
      <ng-container *ngIf="!loadingReport && fbr as f">
        <div class="flex flex-wrap items-center gap-3 text-sm text-slate-600" data-testid="fbr-header">
          <span class="font-semibold text-slate-900">FBR Monthly Sales Tax Reconciliation</span>
          <span>{{ f.date_from || '…' }} → {{ f.date_to || '…' }}</span>
          <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">{{ f.currency }}</span>
        </div>
        <div class="grid gap-4 md:grid-cols-3 lg:grid-cols-6" data-testid="fbr-summary">
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Output Tax</div>
            <div class="mt-2 text-xl font-bold tabular-nums text-slate-900">{{ f.output_tax | number:'1.2-2' }}</div>
            <div class="text-xs text-slate-500">Taxable {{ f.output_taxable_value | number:'1.2-2' }}</div>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Input Tax</div>
            <div class="mt-2 text-xl font-bold tabular-nums text-slate-900">{{ f.input_tax | number:'1.2-2' }}</div>
            <div class="text-xs text-slate-500">Taxable {{ f.input_taxable_value | number:'1.2-2' }}</div>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Further Tax</div>
            <div class="mt-2 text-xl font-bold tabular-nums text-slate-900">{{ f.further_tax | number:'1.2-2' }}</div>
            <div class="text-xs text-slate-500">Taxable {{ f.further_taxable_value | number:'1.2-2' }}</div>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">WHT Deducted</div>
            <div class="mt-2 text-xl font-bold tabular-nums text-slate-900">{{ f.wht_deducted | number:'1.2-2' }}</div>
          </div>
          <div class="rounded-2xl border border-slate-900 bg-slate-900 p-4 shadow-sm md:col-span-2">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-300">Net Sales Tax Payable</div>
            <div class="mt-2 text-2xl font-bold tabular-nums text-white" data-testid="fbr-net-payable">{{ f.net_sales_tax_payable | number:'1.2-2' }}</div>
            <div class="text-xs text-slate-300">Output Tax − Input Tax + Further Tax</div>
          </div>
        </div>

        <div class="grid gap-4 lg:grid-cols-2">
          <app-erp-table-card [empty]="f.output_by_code.length === 0" emptyTitle="No output tax lines" emptyDescription="No sales tax components recorded in the selected period.">
            <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="fbr-output-table">
              <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr><th class="px-4 py-3">Output code</th><th class="px-4 py-3 text-right">Taxable value</th><th class="px-4 py-3 text-right">Tax</th></tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <tr *ngFor="let row of f.output_by_code">
                  <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ row.code }}</td>
                  <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ row.taxable_value | number:'1.2-2' }}</td>
                  <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ row.tax_amount | number:'1.2-2' }}</td>
                </tr>
              </tbody>
            </table>
          </app-erp-table-card>
          <app-erp-table-card [empty]="f.input_by_code.length === 0" emptyTitle="No input tax lines" emptyDescription="No purchase tax components recorded in the selected period.">
            <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="fbr-input-table">
              <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr><th class="px-4 py-3">Input code</th><th class="px-4 py-3 text-right">Taxable value</th><th class="px-4 py-3 text-right">Tax</th></tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <tr *ngFor="let row of f.input_by_code">
                  <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ row.code }}</td>
                  <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ row.taxable_value | number:'1.2-2' }}</td>
                  <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ row.tax_amount | number:'1.2-2' }}</td>
                </tr>
              </tbody>
            </table>
          </app-erp-table-card>
        </div>
      </ng-container>

      <!-- PK — Provincial Services Tax Breakdown -->
      <ng-container *ngIf="!loadingReport && provincial as pt">
        <div class="flex flex-wrap items-center gap-3 text-sm text-slate-600" data-testid="provincial-header">
          <span class="font-semibold text-slate-900">Provincial Services Tax Breakdown</span>
          <span>{{ pt.date_from || '…' }} → {{ pt.date_to || '…' }}</span>
          <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">{{ pt.currency }}</span>
        </div>
        <app-erp-table-card [empty]="pt.lines.length === 0" emptyTitle="No provincial tax lines">
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="provincial-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Code</th>
                <th class="px-4 py-3">Authority</th>
                <th class="px-4 py-3 text-right">Taxable value</th>
                <th class="px-4 py-3 text-right">Tax</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let line of pt.lines" [attr.data-testid]="'provincial-line-' + line.code">
                <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ line.code }}</td>
                <td class="px-4 py-3 font-medium text-slate-900">{{ line.authority }}</td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ line.taxable_value | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ line.tax_amount | number:'1.2-2' }}</td>
              </tr>
            </tbody>
            <tfoot class="bg-slate-50 text-sm font-semibold text-slate-900">
              <tr>
                <td class="px-4 py-3" colspan="2">Total</td>
                <td class="px-4 py-3 text-right tabular-nums">{{ pt.total_taxable_value | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums" data-testid="provincial-total-tax">{{ pt.total_tax | number:'1.2-2' }}</td>
              </tr>
            </tfoot>
          </table>
        </app-erp-table-card>
      </ng-container>

      <!-- PK — WHT Deduction Ledger -->
      <ng-container *ngIf="!loadingReport && wht as w">
        <div class="flex flex-wrap items-center gap-3 text-sm text-slate-600" data-testid="wht-header">
          <span class="font-semibold text-slate-900">WHT Deduction Ledger</span>
          <span>{{ w.date_from || '…' }} → {{ w.date_to || '…' }}</span>
          <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">{{ w.currency }}</span>
          <span class="rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-semibold text-white" data-testid="wht-total-tax">
            Total WHT: {{ w.total_tax | number:'1.2-2' }}
          </span>
        </div>

        <app-erp-table-card
          [empty]="w.totals_by_component.length === 0"
          emptyTitle="No WHT components"
          emptyDescription="No withholding tax deductions in the selected period."
        >
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="wht-component-totals-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Component</th>
                <th class="px-4 py-3">Code</th>
                <th class="px-4 py-3">GL role</th>
                <th class="px-4 py-3 text-right">Rate %</th>
                <th class="px-4 py-3 text-right">Base</th>
                <th class="px-4 py-3 text-right">Tax</th>
                <th class="px-4 py-3 text-right">Entries</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let t of w.totals_by_component" [attr.data-testid]="'wht-component-' + t.component_code">
                <td class="px-4 py-3 font-medium text-slate-900">{{ t.component_name }}</td>
                <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ t.component_code }}</td>
                <td class="px-4 py-3 font-mono text-xs text-slate-500">{{ t.gl_role_key || '—' }}</td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ t.rate_percent | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ t.base_amount | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ t.tax_amount | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ t.entry_count }}</td>
              </tr>
            </tbody>
          </table>
        </app-erp-table-card>

        <app-erp-table-card
          [empty]="w.entries.length === 0"
          emptyTitle="No WHT entries"
          emptyDescription="No withholding tax deduction lines in the selected period."
        >
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="wht-entries-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Date</th>
                <th class="px-4 py-3">Vendor / Party</th>
                <th class="px-4 py-3">Document</th>
                <th class="px-4 py-3">Component</th>
                <th class="px-4 py-3 text-right">Rate %</th>
                <th class="px-4 py-3 text-right">Base</th>
                <th class="px-4 py-3 text-right">WHT</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let e of w.entries" [attr.data-testid]="'wht-entry-' + e.document_number + '-' + e.component_code">
                <td class="px-4 py-3 text-xs text-slate-600">{{ e.date }}</td>
                <td class="px-4 py-3">
                  <div class="font-medium text-slate-900">{{ e.party_name || '—' }}</div>
                  <div class="text-[11px] text-slate-400">{{ e.source }}</div>
                </td>
                <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ e.document_number }}</td>
                <td class="px-4 py-3 text-xs text-slate-700">
                  <div>{{ e.component_name }}</div>
                  <div class="font-mono text-[11px] text-slate-400">{{ e.component_code }}</div>
                </td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ e.rate_percent | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums text-slate-700">{{ e.base_amount | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right tabular-nums font-medium text-slate-900">{{ e.tax_amount | number:'1.2-2' }}</td>
              </tr>
            </tbody>
          </table>
        </app-erp-table-card>
      </ng-container>
    </app-erp-page-shell>
  `,
})
export class ComplianceReportsComponent implements OnInit {
  private readonly complianceService = inject(ComplianceReportsService);

  loadingAvailable = false;
  loadingReport = false;
  error = '';

  available: AvailableComplianceReports | null = null;
  selectedCode = '';
  dateFrom = '';
  dateTo = '';

  vat: ComplianceVATReturn | null = null;
  bilingual: BilingualFinancialReport | null = null;
  fbr: FBRSalesTaxReconciliation | null = null;
  provincial: ProvincialTaxBreakdown | null = null;
  wht: WHTDeductionLedger | null = null;

  ngOnInit(): void {
    this.setDefaultRange();
    void this.loadAvailable();
  }

  async loadAvailable(): Promise<void> {
    this.loadingAvailable = true;
    this.error = '';
    try {
      const res = await firstValueFrom(this.complianceService.available());
      this.available = res.data;
      if (res.data.reports.length > 0) {
        const stillValid = res.data.reports.some((r) => r.code === this.selectedCode);
        if (!stillValid) {
          this.selectedCode = res.data.reports[0].code;
        }
        await this.loadReport();
      } else {
        this.selectedCode = '';
        this.clearReports();
      }
    } catch (err) {
      this.error = this.errorMessage(err, 'Failed to load available compliance reports.');
      this.available = null;
    } finally {
      this.loadingAvailable = false;
    }
  }

  selectReport(code: string): void {
    if (this.selectedCode === code) {
      return;
    }
    this.selectedCode = code;
    void this.loadReport();
  }

  async loadReport(): Promise<void> {
    if (!this.selectedCode) {
      return;
    }
    this.loadingReport = true;
    this.error = '';
    this.clearReports();
    const range: ComplianceDateRange = {};
    if (this.dateFrom) range.date_from = this.dateFrom;
    if (this.dateTo) range.date_to = this.dateTo;
    try {
      switch (this.selectedCode) {
        case 'sa_vat_return': {
          const res = await firstValueFrom(this.complianceService.vatReturn(range));
          this.vat = res.data;
          break;
        }
        case 'sa_bilingual_financials': {
          const res = await firstValueFrom(this.complianceService.bilingualFinancials(range));
          this.bilingual = res.data;
          break;
        }
        case 'pk_fbr_sales_tax': {
          const res = await firstValueFrom(this.complianceService.fbrSalesTax(range));
          this.fbr = res.data;
          break;
        }
        case 'pk_provincial_tax': {
          const res = await firstValueFrom(this.complianceService.provincialTax(range));
          this.provincial = res.data;
          break;
        }
        case 'pk_wht_ledger': {
          const res = await firstValueFrom(this.complianceService.whtLedger(range));
          this.wht = res.data;
          break;
        }
        default:
          this.error = `Unsupported compliance report: ${this.selectedCode}`;
      }
    } catch (err) {
      this.error = this.errorMessage(err, 'Failed to generate compliance report.');
    } finally {
      this.loadingReport = false;
    }
  }

  hasExportableReport(): boolean {
    return !!(this.vat || this.bilingual || this.fbr || this.provincial || this.wht);
  }

  exportCsv(): void {
    const rows = this.csvRows();
    if (rows.length === 0) {
      return;
    }
    const csv = rows.map((r) => r.map((c) => this.csvEscape(c)).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `compliance-${this.selectedCode || 'report'}-${this.dateFrom || 'from'}_${this.dateTo || 'to'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  private csvRows(): Array<Array<string | number>> {
    const v = this.vat;
    if (v) {
      const rows: Array<Array<string | number>> = [
        ['Code', 'Label EN', 'Label AR', 'Sales Net', 'Sales Tax', 'Purchases Net', 'Purchases Tax'],
      ];
      for (const b of v.buckets) {
        rows.push([b.code, b.label_en, b.label_ar, b.sales_net, b.sales_tax, b.purchases_net, b.purchases_tax]);
      }
      rows.push(['TOTAL', '', '', v.total_sales_net, v.total_sales_tax, v.total_purchases_net, v.total_purchases_tax]);
      rows.push(['NET_VAT_PAYABLE', '', '', '', v.net_vat_payable, '', '']);
      return rows;
    }
    const bf = this.bilingual;
    if (bf) {
      const rows: Array<Array<string | number>> = [
        ['Section', 'Account Code', 'Name EN', 'Name AR', 'System Role', 'Debit', 'Credit', 'Balance'],
      ];
      for (const r of bf.trial_balance.rows) {
        rows.push([
          'trial_balance',
          r.account_code,
          r.name_en,
          r.name_ar,
          r.system_role_key || '',
          r.debit,
          r.credit,
          r.balance,
        ]);
      }
      rows.push(['trial_balance_total', '', '', '', '', bf.trial_balance.total_debit, bf.trial_balance.total_credit, '']);
      for (const s of bf.balance_sheet.sections) {
        for (const l of s.lines) {
          rows.push([s.key, l.account_code, l.name_en, l.name_ar, l.system_role_key || '', l.debit, l.credit, l.balance]);
        }
      }
      rows.push(['balance_sheet_total', 'total_assets', '', '', '', '', '', bf.balance_sheet.total_assets]);
      rows.push(['balance_sheet_total', 'total_liabilities', '', '', '', '', '', bf.balance_sheet.total_liabilities]);
      rows.push(['balance_sheet_total', 'total_equity', '', '', '', '', '', bf.balance_sheet.total_equity]);
      rows.push(['balance_sheet_total', 'net_income', '', '', '', '', '', bf.balance_sheet.net_income]);
      return rows;
    }
    const f = this.fbr;
    if (f) {
      const rows: Array<Array<string | number>> = [
        ['Metric', 'Value'],
        ['output_taxable_value', f.output_taxable_value],
        ['output_tax', f.output_tax],
        ['input_taxable_value', f.input_taxable_value],
        ['input_tax', f.input_tax],
        ['further_taxable_value', f.further_taxable_value],
        ['further_tax', f.further_tax],
        ['wht_deducted', f.wht_deducted],
        ['net_sales_tax_payable', f.net_sales_tax_payable],
      ];
      rows.push(['Output Code', 'Taxable Value', 'Tax']);
      for (const row of f.output_by_code) {
        rows.push([`output:${row.code}`, row.taxable_value, row.tax_amount]);
      }
      rows.push(['Input Code', 'Taxable Value', 'Tax']);
      for (const row of f.input_by_code) {
        rows.push([`input:${row.code}`, row.taxable_value, row.tax_amount]);
      }
      return rows;
    }
    const pt = this.provincial;
    if (pt) {
      const rows: Array<Array<string | number>> = [['Code', 'Authority', 'Taxable Value', 'Tax']];
      for (const line of pt.lines) {
        rows.push([line.code, line.authority, line.taxable_value, line.tax_amount]);
      }
      rows.push(['TOTAL', '', pt.total_taxable_value, pt.total_tax]);
      return rows;
    }
    const w = this.wht;
    if (w) {
      const rows: Array<Array<string | number>> = [
        ['Date', 'Party', 'Source', 'Document', 'Component Code', 'Component Name', 'GL Role', 'Rate %', 'Base', 'WHT'],
      ];
      for (const e of w.entries) {
        rows.push([
          e.date,
          e.party_name,
          e.source,
          e.document_number,
          e.component_code,
          e.component_name,
          e.gl_role_key || '',
          e.rate_percent,
          e.base_amount,
          e.tax_amount,
        ]);
      }
      rows.push(['TOTAL', '', '', '', '', '', '', '', '', w.total_tax]);
      return rows;
    }
    return [];
  }

  private csvEscape(value: string | number): string {
    const s = String(value ?? '');
    if (/[",\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  private clearReports(): void {
    this.vat = null;
    this.bilingual = null;
    this.fbr = null;
    this.provincial = null;
    this.wht = null;
  }

  private setDefaultRange(): void {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    this.dateFrom = `${yyyy}-${mm}-01`;
    this.dateTo = `${yyyy}-${mm}-${dd}`;
  }

  private errorMessage(err: unknown, fallback: string): string {
    if (typeof err === 'object' && err !== null) {
      const maybe = err as { error?: { message?: string }; message?: string };
      return maybe.error?.message || maybe.message || fallback;
    }
    return fallback;
  }
}
