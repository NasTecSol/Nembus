import { CommonModule, DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import {
  ApexAxisChartSeries,
  ApexChart,
  ApexDataLabels,
  ApexGrid,
  ApexStroke,
  ApexTitleSubtitle,
  ApexTooltip,
  ApexXAxis,
  ApexYAxis,
  NgApexchartsModule,
} from 'ng-apexcharts';
import { Subject, takeUntil } from 'rxjs';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import {
  DashboardService,
  SalesAnalyticsSnapshot,
  StoreSummary,
} from '../../../../core/services/dashboard.service';

interface SalesSeriesChartOptions {
  series: ApexAxisChartSeries;
  chart: ApexChart;
  xaxis: ApexXAxis;
  yaxis: ApexYAxis;
  dataLabels: ApexDataLabels;
  grid: ApexGrid;
  stroke: ApexStroke;
  title: ApexTitleSubtitle;
  tooltip: ApexTooltip;
}

@Component({
  selector: 'app-sales-analytics',
  standalone: true,
  imports: [CommonModule, DecimalPipe, NgApexchartsModule, ...ERP_UI_KIT],
  templateUrl: './sales-analytics.component.html',
  styleUrl: './sales-analytics.component.scss',
})
export class SalesAnalyticsComponent implements OnInit, OnDestroy {
  stores: StoreSummary[] = [];
  selectedStoreId: number | null = null;
  fromIso = '';
  toIso = '';
  loading = true;
  error = '';
  snapshot: SalesAnalyticsSnapshot | null = null;

  chartOptions: SalesSeriesChartOptions = this.emptyChart();

  private readonly destroy$ = new Subject<void>();

  constructor(private readonly dashboardService: DashboardService) {}

  ngOnInit(): void {
    const today = this.dashboardService.todayIso();
    this.toIso = today;
    this.fromIso = this.dashboardService.daysAgoIso(29);

    this.dashboardService
      .getStores()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (stores) => {
          this.stores = stores;
        },
        error: (err: unknown) => {
          console.error('Failed to load stores for sales analytics filter', err);
          this.stores = [];
        },
      });

    this.load();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get hasChartData(): boolean {
    return !!this.snapshot && this.snapshot.dailySales.some((point) => point.total > 0);
  }

  get averageInvoiceValue(): number {
    const snapshot = this.snapshot;
    if (!snapshot || !snapshot.invoiceCount) {
      return 0;
    }
    return snapshot.stats.total_billed / snapshot.invoiceCount;
  }

  get currencyCode(): string {
    return this.snapshot?.currencyCode || '';
  }

  load(): void {
    if (!this.fromIso || !this.toIso) {
      return;
    }
    if (this.fromIso > this.toIso) {
      this.error = 'The From date must be on or before the To date.';
      this.snapshot = null;
      this.loading = false;
      return;
    }
    this.loading = true;
    this.error = '';
    this.dashboardService
      .getSalesAnalytics(this.fromIso, this.toIso, this.selectedStoreId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (snapshot) => {
          this.snapshot = snapshot;
          this.chartOptions = this.buildChart(snapshot);
          this.loading = false;
        },
        error: (err: unknown) => {
          this.error = this.describeError(err);
          this.loading = false;
        },
      });
  }

  applyPreset(days: number): void {
    const today = this.dashboardService.todayIso();
    this.toIso = today;
    this.fromIso = this.dashboardService.daysAgoIso(days);
    this.load();
  }

  onFromChange(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (value) {
      this.fromIso = value;
      this.load();
    }
  }

  onToChange(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (value) {
      this.toIso = value;
      this.load();
    }
  }

  onStoreChange(event: Event): void {
    const raw = (event.target as HTMLSelectElement).value;
    const parsed = Number(raw);
    this.selectedStoreId = raw && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    this.load();
  }

  private buildChart(snapshot: SalesAnalyticsSnapshot): SalesSeriesChartOptions {
    return {
      series: [
        {
          name: 'Sales',
          data: snapshot.dailySales.map((point) => Math.round(point.total * 100) / 100),
        },
      ],
      chart: {
        height: 320,
        type: 'area',
        zoom: { enabled: false },
        toolbar: { show: false },
      },
      dataLabels: { enabled: false },
      stroke: { curve: 'smooth', width: 2 },
      title: { text: '', align: 'left' },
      grid: { borderColor: '#e2e8f0', strokeDashArray: 4 },
      xaxis: {
        categories: snapshot.dailySales.map((point) => point.date.slice(5)),
      },
      yaxis: { labels: { formatter: (value: number) => value.toFixed(0) } },
      tooltip: { y: { formatter: (value: number) => value.toFixed(2) } },
    };
  }

  private emptyChart(): SalesSeriesChartOptions {
    return {
      series: [],
      chart: { height: 320, type: 'area', zoom: { enabled: false }, toolbar: { show: false } },
      dataLabels: { enabled: false },
      stroke: { curve: 'smooth', width: 2 },
      title: { text: '', align: 'left' },
      grid: { borderColor: '#e2e8f0', strokeDashArray: 4 },
      xaxis: { categories: [] },
      yaxis: { labels: { formatter: (value: number) => value.toFixed(0) } },
      tooltip: { y: { formatter: (value: number) => value.toFixed(2) } },
    };
  }

  trackByStoreId(_index: number, store: StoreSummary): number {
    return store.id;
  }

  trackByLabel(_index: number, item: { label: string }): string {
    return item.label;
  }

  trackByType(_index: number, item: { type: string }): string {
    return item.type;
  }

  trackByProduct(_index: number, item: { key: string }): string {
    return item.key;
  }

  private describeError(err: unknown): string {
    if (err && typeof err === 'object') {
      const maybe = err as { error?: { message?: string }; message?: string; status?: number };
      const message = maybe.error?.message || maybe.message;
      if (message) {
        return `Could not load sales analytics: ${message}`;
      }
      if (maybe.status) {
        return `Could not load sales analytics (HTTP ${maybe.status}).`;
      }
    }
    return 'Could not load sales analytics.';
  }
}
