import { CommonModule } from '@angular/common';
import { Component, Input, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import {
  BusinessReportsService,
  ReportPeriod,
  SalesSummaryReport,
} from '../../../../core/services/business-reports.service';

@Component({
  selector: 'app-sales-period-report',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './sales-period-report.component.html',
  styleUrl: './sales-period-report.component.scss',
})
export class SalesPeriodReportComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly reports = inject(BusinessReportsService);
  private readonly toasty = inject(ToastrService);

  readonly periods: { key: ReportPeriod; label: string }[] = [
    { key: 'daily', label: 'Daily' },
    { key: 'weekly', label: 'Weekly' },
    { key: 'monthly', label: 'Monthly' },
    { key: 'yearly', label: 'Yearly' },
  ];

  period: ReportPeriod = 'daily';
  dateFrom = '';
  dateTo = '';
  storeId: number | null = null;
  isLoading = false;
  report: SalesSummaryReport | null = null;

  private periodFromInput = false;

  @Input() set fixedPeriod(value: ReportPeriod | undefined) {
    if (value && this.isSupportedPeriod(value)) {
      this.period = value;
      this.periodFromInput = true;
    }
  }

  ngOnInit(): void {
    this.route.data.subscribe((data) => {
      const p = (data['period'] as ReportPeriod) || this.period;
      if (!this.periodFromInput && this.isSupportedPeriod(p)) {
        this.period = p;
      }
      this.loadReport();
    });
  }

  isSupportedPeriod(value: string): value is ReportPeriod {
    return ['daily', 'weekly', 'monthly', 'yearly'].includes(value);
  }

  onPeriodChange(next: ReportPeriod): void {
    if (next === this.period) {
      return;
    }
    this.router.navigate(['/reports', next]);
  }

  loadReport(): void {
    this.isLoading = true;
    this.reports
      .getSalesSummary({
        period: this.period,
        date_from: this.dateFrom || undefined,
        date_to: this.dateTo || undefined,
        store_id: this.storeId && this.storeId > 0 ? this.storeId : undefined,
      })
      .subscribe({
        next: (res) => {
          this.report = res?.data ?? null;
          this.isLoading = false;
        },
        error: (err) => {
          this.report = null;
          this.isLoading = false;
          this.toasty.error(err?.error?.message || 'Failed to load sales summary report');
        },
      });
  }

  get maxBucketNet(): number {
    const series = this.report?.series ?? [];
    return series.reduce((max, row) => Math.max(max, Number(row.net_sales) || 0), 0);
  }

  bucketWidth(netSales: number): number {
    const max = this.maxBucketNet;
    if (max <= 0) {
      return 0;
    }
    return Math.max(2, (Math.max(0, Number(netSales) || 0) / max) * 100);
  }

  trendLabel(): string {
    const delta = this.report?.kpis?.prior_period_delta_pct;
    if (delta === null || delta === undefined) {
      return 'N/A';
    }
    const sign = delta > 0 ? '+' : '';
    return `${sign}${delta.toFixed(2)}%`;
  }

  trendClass(): string {
    const delta = this.report?.kpis?.prior_period_delta_pct;
    if (delta === null || delta === undefined) {
      return 'text-slate-600';
    }
    if (delta > 0) return 'text-emerald-700';
    if (delta < 0) return 'text-rose-700';
    return 'text-slate-700';
  }

  formatMoney(value: number | null | undefined): string {
    const amount = Number(value ?? 0);
    const currency = this.report?.currency_code || 'SAR';
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(amount);
    } catch {
      return `${amount.toFixed(2)} ${currency}`;
    }
  }

  exportCsv(): void {
    if (!this.report) {
      this.toasty.warning('No report data to export');
      return;
    }
    const r = this.report;
    const lines: string[] = [];
    lines.push(`Sales Summary (${r.period})`);
    lines.push(`Date From,${r.date_from}`);
    lines.push(`Date To,${r.date_to}`);
    lines.push(`Currency,${r.currency_code}`);
    lines.push('');
    lines.push('KPI,Value');
    lines.push(`Gross Sales,${r.kpis.gross_sales}`);
    lines.push(`Discount Total,${r.kpis.discount_total}`);
    lines.push(`Net Sales,${r.kpis.net_sales}`);
    lines.push(`Tax Total,${r.kpis.tax_total}`);
    lines.push(`Transaction Count,${r.kpis.transaction_count}`);
    lines.push(`Average Basket,${r.kpis.average_basket}`);
    lines.push(`Prior Period Delta %,${r.kpis.prior_period_delta_pct ?? ''}`);
    lines.push('');
    lines.push('Bucket,Label,Gross Sales,Discount,Net Sales,Tax,Transactions');
    for (const row of r.series ?? []) {
      lines.push(
        [row.bucket, row.label, row.gross_sales, row.discount_total, row.net_sales, row.tax_total, row.transaction_count]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(',')
      );
    }
    lines.push('');
    lines.push('Payment Method,Amount,Count');
    for (const p of r.payment_method_breakdown ?? []) {
      lines.push([p.method, p.amount, p.count].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    }
    lines.push('');
    lines.push('Tax Component,Code,Amount');
    for (const t of r.tax_components ?? []) {
      lines.push([t.name, t.code, t.amount].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `sales-summary-${r.period}-${r.date_from}-to-${r.date_to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
}
