import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { UiProfileService } from '../../../../core/services/ui-profile.service';
import {
  BusinessReportsService,
  ProductMarginReport,
  ProductMarginRow,
  ProfitLossReport,
  ReportPeriod,
} from '../../../../core/services/business-reports.service';
import { MobileSyncService } from '../../../../core/services/mobile-sync.service';

type MarginView = 'top_profit' | 'most_sold' | 'low_margin';

interface PeriodOption {
  key: ReportPeriod;
  label: string;
  trendLabel: string;
}

@Component({
  selector: 'app-mobile-sme-reports',
  standalone: true,
  imports: [CommonModule],
  template: `
    <section class="space-y-4 pb-2">
      <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-700">Profit Reports</p>
            <h2 class="mt-1 text-xl font-bold text-slate-900">Money in, money out, profit</h2>
            <p class="mt-1 text-sm text-slate-600">Simple weekly, monthly and yearly numbers. No accounting words.</p>
          </div>
          <div class="text-right text-[11px]">
            <p [class]="isOnline ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'">{{ isOnline ? 'Online' : 'Offline' }}</p>
            <p class="text-slate-500" *ngIf="lastRefreshedAt">Updated {{ lastRefreshedAt | date:'shortTime' }}</p>
          </div>
        </div>

        <div class="mt-4 grid grid-cols-3 gap-2">
          <button
            *ngFor="let p of periods"
            type="button"
            (click)="selectPeriod(p.key)"
            class="rounded-xl px-3 py-2.5 text-sm font-semibold"
            [class]="period === p.key ? 'bg-emerald-600 text-white' : 'border border-slate-200 bg-slate-50 text-slate-700'"
          >
            {{ p.label }}
          </button>
        </div>

        <p *ngIf="loading" class="mt-3 rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-700">Loading live reports…</p>
        <p *ngIf="statusMessage" class="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{{ statusMessage }}</p>
      </div>

      <div *ngIf="!isOnline || loadError" class="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
        <p class="text-sm font-semibold text-amber-900">Connect to the internet to load live Weekly, Monthly &amp; Yearly Profit Reports (your offline sales are safely queued)</p>
        <p *ngIf="loadError" class="mt-2 text-xs text-amber-800">{{ loadError }}</p>
        <div class="mt-3 flex gap-2">
          <button type="button" (click)="retry()" class="rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white">Retry / Sync First</button>
          <button type="button" (click)="load()" class="rounded-xl border border-amber-300 bg-white px-4 py-2.5 text-sm font-semibold text-amber-900">Retry only</button>
        </div>
      </div>

      <div *ngIf="profitLoss as pl" class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Profit &amp; Loss (plain language)</p>
            <h3 class="mt-1 text-lg font-bold text-slate-900">{{ periodLabel() }}</h3>
            <p class="mt-1 text-xs text-slate-500">{{ pl.date_from }} to {{ pl.date_to }}</p>
          </div>
          <span [class]="trendClass(pl.layman_summary.delta_pct)" class="rounded-full px-3 py-1 text-[11px] font-semibold">
            {{ trendText(pl.layman_summary.delta_pct) }}
          </span>
        </div>

        <div class="mt-4 grid grid-cols-2 gap-3">
          <div class="rounded-xl bg-slate-50 p-3">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Money In (Sales)</p>
            <p class="mt-1 text-xl font-bold text-slate-900">{{ money(pl.layman_summary.money_in_net_sales, pl.currency_code) }}</p>
          </div>
          <div class="rounded-xl bg-slate-50 p-3">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Product Cost</p>
            <p class="mt-1 text-xl font-bold text-slate-900">{{ money(pl.layman_summary.product_cost_cogs, pl.currency_code) }}</p>
          </div>
          <div class="rounded-xl bg-slate-50 p-3">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Shop Expenses</p>
            <p class="mt-1 text-xl font-bold text-slate-900">{{ money(pl.layman_summary.operating_expenses, pl.currency_code) }}</p>
          </div>
          <div class="rounded-xl p-3" [class]="pl.layman_summary.net_profit >= 0 ? 'bg-emerald-50' : 'bg-rose-50'">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Your Net Profit</p>
            <p class="mt-1 text-xl font-bold" [class]="pl.layman_summary.net_profit >= 0 ? 'text-emerald-700' : 'text-rose-700'">
              {{ money(pl.layman_summary.net_profit, pl.currency_code) }}
            </p>
          </div>
        </div>

        <div class="mt-3 rounded-xl border border-slate-200 bg-white px-3 py-3">
          <div class="flex items-center justify-between gap-3">
            <p class="text-sm font-medium text-slate-700">Profit Margin</p>
            <p class="text-sm font-bold" [class]="pl.layman_summary.net_margin_pct >= 0 ? 'text-emerald-700' : 'text-rose-700'">
              {{ pl.layman_summary.net_margin_pct | number:'1.0-1' }}%
            </p>
          </div>
          <div class="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div class="h-full rounded-full" [class]="pl.layman_summary.net_margin_pct >= 0 ? 'bg-emerald-500' : 'bg-rose-500'"
              [style.width.%]="marginBarWidth(pl.layman_summary.net_margin_pct)"></div>
          </div>
          <p class="mt-2 text-xs text-slate-500">After product cost and shop expenses. Compared to {{ previousPeriodLabel() }}.</p>
        </div>
      </div>

      <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Across products</p>
            <h3 class="mt-1 text-lg font-bold text-slate-900">Product profit &amp; margin</h3>
            <p class="mt-1 text-xs text-slate-500">See which items make money and which need attention.</p>
          </div>
        </div>

        <div class="mt-3 flex flex-wrap gap-2">
          <button type="button" (click)="marginView = 'top_profit'" class="rounded-full px-3 py-2 text-xs font-semibold"
            [class]="marginView === 'top_profit' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'">Top Profit</button>
          <button type="button" (click)="marginView = 'most_sold'" class="rounded-full px-3 py-2 text-xs font-semibold"
            [class]="marginView === 'most_sold' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'">Most Sold</button>
          <button type="button" (click)="marginView = 'low_margin'" class="rounded-full px-3 py-2 text-xs font-semibold"
            [class]="marginView === 'low_margin' ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-700'">Low Margin Warning</button>
        </div>

        <div *ngIf="visibleMarginRows().length === 0" class="mt-4 rounded-xl bg-slate-50 px-3 py-4 text-sm text-slate-600">
          {{ loading ? 'Loading product margins…' : 'No product sales found for this period yet.' }}
        </div>

        <div class="mt-3 space-y-3">
          <article *ngFor="let row of visibleMarginRows()" class="rounded-xl border border-slate-200 p-3">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="truncate text-sm font-semibold text-slate-900">{{ row.product_name || 'Product' }}</p>
                <p class="mt-0.5 text-[11px] text-slate-500">{{ row.sku || row.barcode || 'No SKU' }}<span *ngIf="row.category_name"> · {{ row.category_name }}</span></p>
              </div>
              <span [class]="marginTierClass(row)" class="shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold">
                {{ row.gross_margin_pct | number:'1.0-1' }}% margin
              </span>
            </div>

            <div class="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div class="rounded-lg bg-slate-50 px-2.5 py-2"><p class="text-slate-500">Units sold</p><p class="mt-0.5 font-semibold text-slate-900">{{ row.units_sold | number:'1.0-2' }}</p></div>
              <div class="rounded-lg bg-slate-50 px-2.5 py-2"><p class="text-slate-500">Money in</p><p class="mt-0.5 font-semibold text-slate-900">{{ money(row.net_revenue, reportCurrency()) }}</p></div>
              <div class="rounded-lg bg-slate-50 px-2.5 py-2"><p class="text-slate-500">Product cost</p><p class="mt-0.5 font-semibold text-slate-900">{{ money(row.cogs_total, reportCurrency()) }}</p></div>
              <div class="rounded-lg bg-slate-50 px-2.5 py-2"><p class="text-slate-500">Profit</p><p class="mt-0.5 font-semibold" [class]="row.gross_profit >= 0 ? 'text-emerald-700' : 'text-rose-700'">{{ money(row.gross_profit, reportCurrency()) }}</p></div>
            </div>

            <div class="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div class="h-full rounded-full" [class]="marginBarClass(row.gross_margin_pct)" [style.width.%]="marginBarWidth(row.gross_margin_pct)"></div>
            </div>
          </article>
        </div>
      </div>
    </section>
  `,
})
export class MobileSmeReportsComponent implements OnInit, OnDestroy {
  readonly periods: PeriodOption[] = [
    { key: 'weekly', label: 'This Week', trendLabel: 'last week' },
    { key: 'monthly', label: 'This Month', trendLabel: 'last month' },
    { key: 'yearly', label: 'This Year', trendLabel: 'last year' },
  ];

  period: ReportPeriod = 'weekly';
  marginView: MarginView = 'top_profit';
  loading = false;
  loadError = '';
  statusMessage = '';
  lastRefreshedAt: Date | null = null;
  profitLoss: ProfitLossReport | null = null;
  productMargins: ProductMarginReport | null = null;

  private readonly onOnline = () => {
    this.isOnline = true;
    this.load();
  };
  private readonly onOffline = () => {
    this.isOnline = false;
  };
  isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;

  constructor(
    private readonly reports: BusinessReportsService,
    private readonly sync: MobileSyncService,
    private readonly uiProfile: UiProfileService,
  ) {}

  ngOnInit(): void {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
      window.addEventListener('offline', this.onOffline);
    }
    this.load();
  }

  ngOnDestroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
      window.removeEventListener('offline', this.onOffline);
    }
  }

  selectPeriod(period: ReportPeriod): void {
    if (this.period === period && this.profitLoss && !this.loadError) {
      return;
    }
    this.period = period;
    this.load();
  }

  async retry(): Promise<void> {
    this.statusMessage = '';
    if (!this.isOnline) {
      this.loadError = 'You are still offline. Connect to internet, then tap Retry.';
      return;
    }
    try {
      await this.sync.syncNow();
      this.statusMessage = 'Offline sales synced. Loading latest reports…';
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync could not finish right now.';
      this.statusMessage = `Sync skipped: ${msg}. Loading latest reports…`;
    }
    await this.load();
  }

  async load(): Promise<void> {
    this.loadError = '';
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.isOnline = false;
      this.profitLoss = null;
      this.productMargins = null;
      return;
    }
    this.isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
    this.loading = true;
    try {
      const [plRes, pmRes] = await Promise.all([
        firstValueFrom(this.reports.getProfitLossSummary({ period: this.period })),
        firstValueFrom(this.reports.getProductMargins({ period: this.period })),
      ]);
      this.profitLoss = plRes?.data ?? null;
      this.productMargins = pmRes?.data ?? null;
      this.lastRefreshedAt = new Date();
      if (!this.profitLoss && !this.productMargins) {
        this.loadError = 'Reports loaded but no data was returned yet.';
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud reports could not be reached.';
      this.loadError = `Could not load live reports. ${msg}`;
      this.profitLoss = null;
      this.productMargins = null;
    } finally {
      this.loading = false;
    }
  }

  periodLabel(): string {
    return this.periods.find((p) => p.key === this.period)?.label ?? 'This Period';
  }

  previousPeriodLabel(): string {
    return this.periods.find((p) => p.key === this.period)?.trendLabel ?? 'previous period';
  }

  trendText(deltaPct: number | null | undefined): string {
    if (deltaPct == null || Number.isNaN(deltaPct)) {
      return `No ${this.previousPeriodLabel()} comparison`;
    }
    const sign = deltaPct > 0 ? '+' : '';
    return `${sign}${deltaPct.toFixed(1)}% vs ${this.previousPeriodLabel()}`;
  }

  trendClass(deltaPct: number | null | undefined): string {
    if (deltaPct == null || Number.isNaN(deltaPct)) {
      return 'bg-slate-100 text-slate-700';
    }
    if (deltaPct > 0) return 'bg-emerald-100 text-emerald-800';
    if (deltaPct < 0) return 'bg-rose-100 text-rose-800';
    return 'bg-slate-100 text-slate-700';
  }

  visibleMarginRows(): ProductMarginRow[] {
    const report = this.productMargins;
    if (!report) return [];
    if (this.marginView === 'top_profit') {
      return (report.top_profit_products?.length ? report.top_profit_products : [...report.items].sort((a, b) => b.gross_profit - a.gross_profit)).slice(0, 8);
    }
    if (this.marginView === 'most_sold') {
      return [...report.items].sort((a, b) => b.units_sold - a.units_sold || b.net_revenue - a.net_revenue).slice(0, 8);
    }
    const low = report.low_margin_alerts?.length ? report.low_margin_alerts : [...report.items].filter((r) => r.gross_margin_pct < 20 || r.gross_profit < 0);
    return [...low].sort((a, b) => a.gross_margin_pct - b.gross_margin_pct).slice(0, 8);
  }

  reportCurrency(): string {
    return this.profitLoss?.currency_code || this.productMargins?.currency_code || this.uiProfile.defaultCurrency() || 'SAR';
  }

  money(value: number | null | undefined, currency?: string): string {
    const amount = Number(value ?? 0);
    const code = (currency || this.reportCurrency() || 'SAR').toUpperCase();
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: code, maximumFractionDigits: 2 }).format(amount);
    } catch {
      return `${code} ${amount.toFixed(2)}`;
    }
  }

  marginBarWidth(pct: number | null | undefined): number {
    const value = Number(pct ?? 0);
    const abs = Math.abs(value);
    return Math.max(4, Math.min(100, abs));
  }

  marginBarClass(pct: number): string {
    if (pct < 0) return 'bg-rose-500';
    if (pct < 20) return 'bg-amber-500';
    return 'bg-emerald-500';
  }

  marginTierClass(row: ProductMarginRow): string {
    if (row.gross_profit < 0 || row.gross_margin_pct < 0) return 'bg-rose-100 text-rose-800';
    if (row.margin_tier === 'low' || row.gross_margin_pct < 20) return 'bg-amber-100 text-amber-800';
    return 'bg-emerald-100 text-emerald-800';
  }
}
