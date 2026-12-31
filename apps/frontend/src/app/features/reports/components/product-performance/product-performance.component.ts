import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import {
  BusinessReportsService,
  ProductMarginReport,
  ProductMarginRow,
  ReportPeriod,
} from '../../../../core/services/business-reports.service';

type MarginTierFilter = 'all' | 'top_profit' | 'low_margin' | 'loss' | 'slow_movers';

@Component({
  selector: 'app-product-performance',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './product-performance.component.html',
  styleUrl: './product-performance.component.scss',
})
export class ProductPerformanceComponent implements OnInit {
  private readonly reports = inject(BusinessReportsService);
  private readonly toasty = inject(ToastrService);

  readonly periods: { key: ReportPeriod; label: string }[] = [
    { key: 'daily', label: 'Daily' },
    { key: 'weekly', label: 'Weekly' },
    { key: 'monthly', label: 'Monthly' },
    { key: 'yearly', label: 'Yearly' },
  ];

  readonly tierFilters: { key: MarginTierFilter; label: string }[] = [
    { key: 'all', label: 'All Products' },
    { key: 'top_profit', label: 'Top Profit' },
    { key: 'low_margin', label: 'Low Margin' },
    { key: 'loss', label: 'Loss Makers' },
    { key: 'slow_movers', label: 'Slow Movers' },
  ];

  period: ReportPeriod = 'monthly';
  tier: MarginTierFilter = 'all';
  dateFrom = '';
  dateTo = '';
  storeId: number | null = null;
  categoryId: number | null = null;
  isLoading = false;
  report: ProductMarginReport | null = null;

  ngOnInit(): void {
    this.loadReport();
  }

  setPeriod(period: ReportPeriod): void {
    if (this.period === period) return;
    this.period = period;
    this.loadReport();
  }

  setTier(tier: MarginTierFilter): void {
    this.tier = tier;
  }

  loadReport(): void {
    this.isLoading = true;
    this.reports
      .getProductMargins({
        period: this.period,
        date_from: this.dateFrom || undefined,
        date_to: this.dateTo || undefined,
        store_id: this.storeId && this.storeId > 0 ? this.storeId : undefined,
        category_id: this.categoryId && this.categoryId > 0 ? this.categoryId : undefined,
      })
      .subscribe({
        next: (res) => {
          this.report = res?.data ?? null;
          this.isLoading = false;
        },
        error: (err) => {
          this.report = null;
          this.isLoading = false;
          this.toasty.error(err?.error?.message || 'Failed to load product margin report');
        },
      });
  }

  get visibleItems(): ProductMarginRow[] {
    const r = this.report;
    if (!r) return [];
    switch (this.tier) {
      case 'top_profit':
        return r.top_profit_products ?? [];
      case 'low_margin':
        return (r.items ?? []).filter((i) => i.margin_tier === 'low');
      case 'loss':
        return (r.items ?? []).filter((i) => i.margin_tier === 'loss');
      case 'slow_movers':
        return r.slow_movers ?? [];
      default:
        return r.items ?? [];
    }
  }

  marginBadgeClass(tier: string): string {
    switch (tier) {
      case 'high':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      case 'healthy':
        return 'bg-sky-100 text-sky-800 border-sky-200';
      case 'low':
        return 'bg-amber-100 text-amber-800 border-amber-200';
      case 'loss':
        return 'bg-rose-100 text-rose-800 border-rose-200';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  }

  marginLabel(tier: string): string {
    switch (tier) {
      case 'high': return 'High';
      case 'healthy': return 'Healthy';
      case 'low': return 'Low Margin';
      case 'loss': return 'Loss';
      default: return tier || 'N/A';
    }
  }

  formatMoney(value: number | null | undefined): string {
    const amount = Number(value ?? 0);
    const currency = this.report?.currency_code || 'SAR';
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
    } catch {
      return `${amount.toFixed(2)} ${currency}`;
    }
  }

  formatPct(value: number | null | undefined): string {
    return `${Number(value ?? 0).toFixed(2)}%`;
  }

  exportCsv(): void {
    if (!this.report) {
      this.toasty.warning('No report data to export');
      return;
    }
    const r = this.report;
    const lines: string[] = [];
    lines.push(`Product Performance & Margins (${r.period})`);
    lines.push(`Date From,${r.date_from}`);
    lines.push(`Date To,${r.date_to}`);
    lines.push(`Currency,${r.currency_code}`);
    lines.push(`Filter,${this.tier}`);
    lines.push('');
    lines.push('Summary Metric,Value');
    lines.push(`Units Sold,${r.summary.units_sold}`);
    lines.push(`Net Revenue,${r.summary.net_revenue}`);
    lines.push(`COGS,${r.summary.cogs_total}`);
    lines.push(`Gross Profit,${r.summary.gross_profit}`);
    lines.push(`Gross Margin %,${r.summary.gross_margin_pct}`);
    lines.push(`Discount Total,${r.summary.discount_total}`);
    lines.push('');
    lines.push('Product,SKU,Category,Units Sold,Net Revenue,COGS,Gross Profit,Gross Margin %,Discount,On-Hand,Margin Tier');
    for (const row of this.visibleItems) {
      lines.push([row.product_name, row.sku, row.category_name, row.units_sold, row.net_revenue, row.cogs_total, row.gross_profit, row.gross_margin_pct, row.discount_total, row.on_hand_qty, row.margin_tier]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `product-margins-${r.period}-${r.date_from}-to-${r.date_to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
}
