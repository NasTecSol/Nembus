import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import {
  BusinessReportsService,
  ProfitLossReport,
  ReportPeriod,
} from '../../../../core/services/business-reports.service';

type PnlViewMode = 'sme' | 'accountant';

@Component({
  selector: 'app-profit-loss',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './profit-loss.component.html',
  styleUrl: './profit-loss.component.scss',
})
export class ProfitLossComponent implements OnInit {
  private readonly reports = inject(BusinessReportsService);
  private readonly toasty = inject(ToastrService);

  readonly periods: { key: ReportPeriod; label: string }[] = [
    { key: 'weekly', label: 'Weekly' },
    { key: 'monthly', label: 'Monthly' },
    { key: 'yearly', label: 'Yearly' },
  ];

  period: ReportPeriod = 'monthly';
  viewMode: PnlViewMode = 'sme';
  dateFrom = '';
  dateTo = '';
  storeId: number | null = null;
  isLoading = false;
  report: ProfitLossReport | null = null;

  ngOnInit(): void {
    this.loadProfitLoss();
  }

  setPeriod(period: ReportPeriod): void {
    if (this.period === period) {
      return;
    }
    this.period = period;
    this.loadProfitLoss();
  }

  setViewMode(mode: PnlViewMode): void {
    this.viewMode = mode;
  }

  loadProfitLoss(): void {
    this.isLoading = true;
    this.reports
      .getProfitLossSummary({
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
          this.toasty.error(err?.error?.message || 'Failed to load Profit & Loss report');
        },
      });
  }

  trendLabel(): string {
    const delta = this.report?.layman_summary?.delta_pct;
    if (delta === null || delta === undefined) {
      return 'N/A';
    }
    const sign = delta > 0 ? '+' : '';
    return `${sign}${delta.toFixed(2)}%`;
  }

  trendClass(): string {
    const delta = this.report?.layman_summary?.delta_pct;
    if (delta === null || delta === undefined) return 'text-slate-600';
    if (delta > 0) return 'text-emerald-700';
    if (delta < 0) return 'text-rose-700';
    return 'text-slate-700';
  }

  formatMoney(value: number | null | undefined): string {
    const amount = Number(value ?? 0);
    const currency = this.report?.currency_code || this.report?.layman_summary?.currency_code || 'SAR';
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

  formatPercent(value: number | null | undefined): string {
    return `${Number(value ?? 0).toFixed(2)}%`;
  }

  exportCsv(): void {
    if (!this.report) {
      this.toasty.warning('No report data to export');
      return;
    }
    const r = this.report;
    const s = r.layman_summary;
    const a = r.accountant_breakdown;
    const lines: string[] = [];
    lines.push(`Profit and Loss Summary (${r.period})`);
    lines.push(`Date From,${r.date_from}`);
    lines.push(`Date To,${r.date_to}`);
    lines.push(`Currency,${r.currency_code}`);
    lines.push('');
    lines.push('SME Summary,Value');
    lines.push(`Money In (Net Sales),${s.money_in_net_sales}`);
    lines.push(`Product Cost (COGS),${s.product_cost_cogs}`);
    lines.push(`Gross Profit,${s.gross_profit}`);
    lines.push(`Gross Margin %,${s.gross_margin_pct}`);
    lines.push(`Operating Expenses,${s.operating_expenses}`);
    lines.push(`Net Profit,${s.net_profit}`);
    lines.push(`Net Margin %,${s.net_margin_pct}`);
    lines.push(`Prior Period Net Profit,${s.prior_period_net_profit}`);
    lines.push(`Delta %,${s.delta_pct ?? ''}`);
    lines.push('');
    lines.push('Accountant Breakdown - Revenue');
    lines.push('Account Code,Account Name,Name AR,System Role Key,Account Type,Amount');
    for (const row of a.revenue ?? []) {
      lines.push([row.account_code, row.account_name, row.name_ar || '', row.system_role_key || '', row.account_type, row.amount]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    }
    lines.push(`Total Revenue,,,,,${a.total_revenue}`);
    lines.push('');
    lines.push('Accountant Breakdown - COGS');
    lines.push('Account Code,Account Name,Name AR,System Role Key,Account Type,Amount');
    for (const row of a.cogs ?? []) {
      lines.push([row.account_code, row.account_name, row.name_ar || '', row.system_role_key || '', row.account_type, row.amount]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    }
    lines.push(`Total COGS,,,,,${a.total_cogs}`);
    lines.push('');
    lines.push('Accountant Breakdown - Operating Expenses');
    lines.push('Account Code,Account Name,Name AR,System Role Key,Account Type,Amount');
    for (const row of a.operating_expenses ?? []) {
      lines.push([row.account_code, row.account_name, row.name_ar || '', row.system_role_key || '', row.account_type, row.amount]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    }
    lines.push(`Total Operating Expenses,,,,,${a.total_operating_expenses}`);
    lines.push(`Net Profit,,,,,${a.net_profit}`);

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `profit-loss-${r.period}-${r.date_from}-to-${r.date_to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
}
