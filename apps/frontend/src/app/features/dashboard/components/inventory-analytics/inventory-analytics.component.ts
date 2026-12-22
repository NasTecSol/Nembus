import { CommonModule, DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subject, takeUntil } from 'rxjs';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import {
  DashboardService,
  InventoryAnalyticsSnapshot,
  StoreSummary,
} from '../../../../core/services/dashboard.service';

@Component({
  selector: 'app-inventory-analytics',
  standalone: true,
  imports: [CommonModule, DecimalPipe, ...ERP_UI_KIT],
  templateUrl: './inventory-analytics.component.html',
  styleUrl: './inventory-analytics.component.scss',
})
export class InventoryAnalyticsComponent implements OnInit, OnDestroy {
  stores: StoreSummary[] = [];
  selectedStoreId: number | null = null;
  loading = true;
  error = '';
  snapshot: InventoryAnalyticsSnapshot | null = null;

  private readonly destroy$ = new Subject<void>();

  constructor(private readonly dashboardService: DashboardService) {}

  ngOnInit(): void {
    this.dashboardService
      .getStores()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (stores) => {
          this.stores = stores;
        },
        error: (err: unknown) => {
          console.error('Failed to load stores for inventory analytics filter', err);
          this.stores = [];
        },
      });
    this.load();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get stockLevelRows(): InventoryAnalyticsSnapshot['stockLevels'] {
    return (this.snapshot?.stockLevels ?? []).slice(0, 50);
  }

  get lowStockRows(): InventoryAnalyticsSnapshot['lowStockItems'] {
    return (this.snapshot?.lowStockItems ?? []).slice(0, 50);
  }

  get stockLevelTotal(): number {
    return this.snapshot?.stockLevels.length ?? 0;
  }

  get totalAvailableUnits(): number {
    return Math.round((this.snapshot?.totalAvailableUnits ?? 0) * 100) / 100;
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.dashboardService
      .getInventoryAnalytics(this.selectedStoreId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (snapshot) => {
          this.snapshot = snapshot;
          this.loading = false;
        },
        error: (err: unknown) => {
          this.error = this.describeError(err);
          this.loading = false;
        },
      });
  }

  onStoreChange(event: Event): void {
    const raw = (event.target as HTMLSelectElement).value;
    const parsed = Number(raw);
    this.selectedStoreId = raw && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    this.load();
  }

  trackByStoreId(_index: number, store: StoreSummary): number {
    return store.id;
  }

  trackByProductId(_index: number, item: { product_id: number }): number {
    return item.product_id;
  }

  trackByType(_index: number, item: { type: string }): string {
    return item.type;
  }

  trackByMovementId(_index: number, item: { id: string }): string {
    return item.id;
  }

  private describeError(err: unknown): string {
    if (err && typeof err === 'object') {
      const maybe = err as { error?: { message?: string }; message?: string; status?: number };
      const message = maybe.error?.message || maybe.message;
      if (message) {
        return `Could not load inventory analytics: ${message}`;
      }
      if (maybe.status) {
        return `Could not load inventory analytics (HTTP ${maybe.status}).`;
      }
    }
    return 'Could not load inventory analytics.';
  }
}
