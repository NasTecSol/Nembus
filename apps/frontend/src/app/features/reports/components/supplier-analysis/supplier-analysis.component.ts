import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { BusinessReportsService, ReportPeriod, SuppliersSummaryReport } from '../../../../core/services/business-reports.service';

@Component({
  selector: 'app-supplier-analysis',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './supplier-analysis.component.html',
  styleUrl: './supplier-analysis.component.scss',
})
export class SupplierAnalysisComponent implements OnInit {
  private readonly reports = inject(BusinessReportsService);
  private readonly toasty = inject(ToastrService);
  readonly periods: { key: ReportPeriod; label: string }[] = [
    { key: 'daily', label: 'Daily' }, { key: 'weekly', label: 'Weekly' }, { key: 'monthly', label: 'Monthly' }, { key: 'yearly', label: 'Yearly' },
  ];
  period: ReportPeriod = 'monthly';
  dateFrom = '';
  dateTo = '';
  storeId: number | null = null;
  isLoading = false;
  report: SuppliersSummaryReport | null = null;

  ngOnInit(): void { this.loadReport(); }
  setPeriod(period: ReportPeriod): void { if (this.period === period) return; this.period = period; this.loadReport(); }
  loadReport(): void {
    this.isLoading = true;
    this.reports.getSuppliersSummary({ period: this.period, date_from: this.dateFrom || undefined, date_to: this.dateTo || undefined, store_id: this.storeId && this.storeId > 0 ? this.storeId : undefined })
      .subscribe({
        next: (res) => { this.report = res?.data ?? null; this.isLoading = false; },
        error: (err) => { this.report = null; this.isLoading = false; this.toasty.error(err?.error?.message || 'Failed to load suppliers summary report'); },
      });
  }
  summaryNum(key: string): number { return Number(this.report?.summary?.[key] ?? 0); }
  formatMoney(value: number | null | undefined, currencyCode?: string): string {
    const amount = Number(value ?? 0); const currency = currencyCode || this.report?.currency_code || 'SAR';
    try { return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount); }
    catch { return `${amount.toFixed(2)} ${currency}`; }
  }
  exportCsv(): void {
    if (!this.report) { this.toasty.warning('No report data to export'); return; }
    const r = this.report;
    const lines = [
      `Suppliers Summary (${r.period})`, `Date From,${r.date_from}`, `Date To,${r.date_to}`, `Currency,${r.currency_code}`, '',
      'Metric,Value', `Supplier Count,${this.summaryNum('supplier_count')}`, `PO Count,${this.summaryNum('po_count')}`, `Total Purchased,${this.summaryNum('total_purchased')}`, `Tax Total,${this.summaryNum('tax_total')}`, `Outstanding Balance,${this.summaryNum('outstanding_balance')}`, '',
      'Supplier,Code,PO Count,Total Purchased,Tax,Outstanding Balance,Currency',
      ...(r.items ?? []).map((row) => [row.supplier_name, row.supplier_code, row.po_count, row.total_purchased, row.tax_total, row.outstanding_balance, row.currency_code].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `suppliers-summary-${r.period}-${r.date_from}-to-${r.date_to}.csv`; a.click(); URL.revokeObjectURL(url);
  }
}
