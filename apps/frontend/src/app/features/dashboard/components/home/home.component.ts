import { CommonModule, DecimalPipe } from "@angular/common";
import { Component, OnDestroy, OnInit } from "@angular/core";
import { RouterModule } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import {
  NgApexchartsModule,
  ApexAxisChartSeries,
  ApexNonAxisChartSeries,
  ApexChart,
  ApexXAxis,
  ApexDataLabels,
  ApexGrid,
  ApexStroke,
  ApexTitleSubtitle,
  ApexResponsive,
  ApexLegend,
  ApexTooltip,
} from "ng-apexcharts";
import { Subject, takeUntil } from "rxjs";
import { ERP_UI_KIT } from "../../../../shared/ui-kit";
import {
  DashboardService,
  HomeSnapshot,
} from "../../../../core/services/dashboard.service";

export interface SalesLineChartOptions {
  series: ApexAxisChartSeries;
  chart: ApexChart;
  xaxis: ApexXAxis;
  dataLabels: ApexDataLabels;
  grid: ApexGrid;
  stroke: ApexStroke;
  title: ApexTitleSubtitle;
  tooltip: ApexTooltip;
}

export interface BranchDonutChartOptions {
  series: ApexNonAxisChartSeries;
  chart: ApexChart;
  labels: string[];
  colors: string[];
  responsive: ApexResponsive[];
  legend: ApexLegend;
}

interface StockAlertRow {
  name: string;
  sku: string;
  available: number;
  uom: string;
}

@Component({
  selector: "app-home",
  standalone: true,
  imports: [
    CommonModule,
    DecimalPipe,
    NgApexchartsModule,
    TranslateModule,
    RouterModule,
    ...ERP_UI_KIT,
  ],
  templateUrl: "./home.component.html",
})
export class HomeComponent implements OnInit, OnDestroy {
  loading = true;
  error = "";
  snapshot: HomeSnapshot | null = null;

  lineChartOptions: SalesLineChartOptions = this.emptyLineChart();
  donutChartOptions: BranchDonutChartOptions = this.emptyDonutChart();

  private readonly destroy$ = new Subject<void>();

  constructor(private readonly dashboardService: DashboardService) {}

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  load(): void {
    this.loading = true;
    this.error = "";
    this.dashboardService
      .getHomeSnapshot()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (snapshot) => {
          this.snapshot = snapshot;
          this.applyChartData(snapshot);
          this.loading = false;
        },
        error: (err: unknown) => {
          this.error = this.describeError(err);
          this.loading = false;
        },
      });
  }

  get hasDailySeries(): boolean {
    return !!this.snapshot && this.snapshot.dailySales.some((p) => p.total > 0);
  }

  get hasBranchSales(): boolean {
    return !!this.snapshot && this.snapshot.branchSales.some((b) => b.total > 0);
  }

  get topSelling(): { name: string; revenue: number } {
    const top = this.snapshot?.topProducts?.[0];
    return { name: top?.label ?? "—", revenue: top?.revenue ?? 0 };
  }

  get stockAlerts(): StockAlertRow[] {
    return (this.snapshot?.lowStockItems ?? []).map((item) => ({
      name: item.name,
      sku: item.sku,
      available: Number(item.available_stock ?? 0),
      uom: item.base_uom_code || item.base_uom_name || "",
    }));
  }

  trackByStock(_index: number, item: StockAlertRow): string {
    return item.sku || item.name;
  }

  trackByBranch(_index: number, item: { storeId: number }): number {
    return item.storeId;
  }

  trackByProduct(_index: number, item: { key: string }): string {
    return item.key;
  }

  get lastUpdatedLabel(): string {
    if (!this.snapshot) {
      return "";
    }
    return `${this.snapshot.todayIso} · last 30 days window`;
  }

  private applyChartData(snapshot: HomeSnapshot): void {
    this.lineChartOptions = {
      series: [
        {
          name: "Sales",
          data: snapshot.dailySales.map((point) => Math.round(point.total * 100) / 100),
        },
      ],
      chart: {
        height: 260,
        type: "area",
        zoom: { enabled: false },
        toolbar: { show: false },
      },
      dataLabels: { enabled: false },
      stroke: { curve: "smooth", width: 2 },
      title: { text: "", align: "left" },
      grid: { borderColor: "#e2e8f0", strokeDashArray: 4 },
      xaxis: {
        categories: snapshot.dailySales.map((point) => point.date.slice(5)),
      },
      tooltip: { y: { formatter: (value: number) => value.toFixed(2) } },
    };

    const branches = snapshot.branchSales.slice(0, 6);
    this.donutChartOptions = {
      series: branches.map((branch) => Math.round(branch.total * 100) / 100),
      chart: { type: "donut", height: 240 },
      labels: branches.map((branch) => branch.storeName),
      colors: ["#0ea5e9", "#f59e0b", "#10b981", "#6366f1", "#ef4444", "#14b8a6"],
      responsive: [
        {
          breakpoint: 480,
          options: {
            chart: { width: 200 },
            legend: { position: "bottom" },
          },
        },
      ],
      legend: { position: "bottom" },
    };
  }

  private emptyLineChart(): SalesLineChartOptions {
    return {
      series: [],
      chart: { height: 260, type: "area", zoom: { enabled: false }, toolbar: { show: false } },
      dataLabels: { enabled: false },
      stroke: { curve: "smooth", width: 2 },
      title: { text: "", align: "left" },
      grid: { borderColor: "#e2e8f0", strokeDashArray: 4 },
      xaxis: { categories: [] },
      tooltip: { y: { formatter: (value: number) => value.toFixed(2) } },
    };
  }

  private emptyDonutChart(): BranchDonutChartOptions {
    return {
      series: [],
      chart: { type: "donut", height: 240 },
      labels: [],
      colors: ["#0ea5e9", "#f59e0b", "#10b981", "#6366f1", "#ef4444", "#14b8a6"],
      responsive: [
        {
          breakpoint: 480,
          options: {
            chart: { width: 200 },
            legend: { position: "bottom" },
          },
        },
      ],
      legend: { position: "bottom" },
    };
  }

  private describeError(err: unknown): string {
    if (err && typeof err === "object") {
      const maybe = err as { error?: { message?: string }; message?: string; status?: number };
      const message = maybe.error?.message || maybe.message;
      if (message) {
        return `Could not load dashboard data: ${message}`;
      }
      if (maybe.status) {
        return `Could not load dashboard data (HTTP ${maybe.status}).`;
      }
    }
    return "Could not load dashboard data.";
  }
}
