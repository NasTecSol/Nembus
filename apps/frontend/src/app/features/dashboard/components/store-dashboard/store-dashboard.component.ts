import { CommonModule, DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { EMPTY, Subject, switchMap, takeUntil } from 'rxjs';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import { AuthService } from '../../../../core/services/auth.service';
import {
  CashierSessionItem,
  DashboardService,
  StoreSnapshot,
  StoreSummary,
} from '../../../../core/services/dashboard.service';

@Component({
  selector: 'app-store-dashboard',
  standalone: true,
  imports: [CommonModule, DecimalPipe, ...ERP_UI_KIT],
  templateUrl: './store-dashboard.component.html',
  styleUrl: './store-dashboard.component.scss',
})
export class StoreDashboardComponent implements OnInit, OnDestroy {
  stores: StoreSummary[] = [];
  selectedStoreId: number | null = null;
  selectedDate = '';
  loading = true;
  error = '';
  snapshot: StoreSnapshot | null = null;

  private readonly destroy$ = new Subject<void>();
  private readonly reload$ = new Subject<void>();

  constructor(
    private readonly dashboardService: DashboardService,
    private readonly auth: AuthService
  ) {}

  ngOnInit(): void {
    this.selectedDate = this.dashboardService.todayIso();

    this.reload$
      .pipe(
        switchMap(() => {
          const storeId = this.selectedStoreId;
          if (storeId === null) {
            return EMPTY;
          }
          return this.dashboardService.getStoreSnapshot(storeId, this.selectedDate);
        }),
        takeUntil(this.destroy$)
      )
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

    this.loadStores();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get selectedStore(): StoreSummary | null {
    return this.stores.find((store) => store.id === this.selectedStoreId) ?? null;
  }

  get recentOrders(): StoreSnapshot['orders'] {
    return (this.snapshot?.orders ?? []).slice(0, 10);
  }

  loadStores(): void {
    this.loading = true;
    this.error = '';
    this.dashboardService
      .getStores()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (stores) => {
          this.stores = stores;
          if (!stores.length) {
            this.selectedStoreId = null;
            this.snapshot = null;
            this.loading = false;
            return;
          }
          const currentStoreId = Number(this.auth.getStoreId() ?? '');
          const preferred = stores.find((store) => store.id === currentStoreId);
          this.selectedStoreId =
            preferred?.id ?? this.selectedStoreId ?? stores[0].id;
          this.reload();
        },
        error: (err: unknown) => {
          this.error = this.describeError(err);
          this.loading = false;
        },
      });
  }

  reload(): void {
    if (this.selectedStoreId === null || !this.selectedDate) {
      return;
    }
    this.loading = true;
    this.error = '';
    this.reload$.next();
  }

  onStoreChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const parsed = Number(value);
    this.selectedStoreId = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    this.reload();
  }

  onDateChange(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (!value) {
      return;
    }
    this.selectedDate = value;
    this.reload();
  }

  sessionCashierLabel(session: CashierSessionItem): string {
    return session.cashier_name || session.cashier_code || `Cashier #${session.cashier_id}`;
  }

  trackByStoreId(_index: number, store: StoreSummary): number {
    return store.id;
  }

  trackBySessionId(_index: number, session: CashierSessionItem): string {
    return session.id;
  }

  trackBySku(_index: number, item: { sku: string }): string {
    return item.sku;
  }

  trackByOrderId(_index: number, order: { id: string }): string {
    return order.id;
  }

  private describeError(err: unknown): string {
    if (err && typeof err === 'object') {
      const maybe = err as { error?: { message?: string }; message?: string; status?: number };
      const message = maybe.error?.message || maybe.message;
      if (message) {
        return `Could not load store dashboard: ${message}`;
      }
      if (maybe.status) {
        return `Could not load store dashboard (HTTP ${maybe.status}).`;
      }
    }
    return 'Could not load store dashboard.';
  }
}
