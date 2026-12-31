import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import {
  NotificationInboxItem,
  StockAlertItem,
  StockAlertReport,
  StockAlertsService,
} from '../../../../core/services/stock-alerts.service';
import { MobileSyncService } from '../../../../core/services/mobile-sync.service';

@Component({
  selector: 'app-mobile-sme-alerts',
  standalone: true,
  imports: [CommonModule],
  template: `
    <section class="space-y-4">
      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-700">Stock Alerts</p>
            <h2 class="mt-2 text-xl font-bold text-slate-900">Alerts & Digests</h2>
            <p class="mt-2 text-sm leading-6 text-slate-600">
              See low-stock items and restock fast. Weekly and monthly sales digests appear here when you are online.
            </p>
          </div>
          <button type="button" (click)="refresh()" [disabled]="loading"
            class="shrink-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">
            {{ loading ? 'Loading...' : 'Refresh' }}
          </button>
        </div>

        <div *ngIf="!online" class="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p class="font-semibold">You are offline</p>
          <p class="mt-1">Connect to the internet to load live stock alerts and sales digests. Your offline sales are safely queued.</p>
          <button type="button" (click)="retryOnline()" class="mt-3 rounded-lg bg-amber-600 px-3 py-2 text-sm font-semibold text-white">
            Retry / Sync First
          </button>
        </div>

        <div *ngIf="error" class="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {{ error }}
        </div>
        <div *ngIf="statusMessage" class="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {{ statusMessage }}
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div class="rounded-2xl border border-rose-200 bg-rose-50 p-4">
          <p class="text-[11px] font-semibold uppercase tracking-wide text-rose-700">Out of Stock</p>
          <p class="mt-2 text-2xl font-bold text-rose-900">{{ report?.out_of_stock_count ?? 0 }}</p>
          <p class="mt-1 text-xs text-rose-700">Needs restock now</p>
        </div>
        <div class="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p class="text-[11px] font-semibold uppercase tracking-wide text-amber-700">Running Low</p>
          <p class="mt-2 text-2xl font-bold text-amber-900">{{ report?.low_stock_count ?? 0 }}</p>
          <p class="mt-1 text-xs text-amber-700">Below alert level</p>
        </div>
      </div>

      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div class="flex items-center justify-between gap-3">
          <h3 class="text-base font-bold text-slate-900">Items needing attention</h3>
          <span class="text-xs text-slate-500">{{ alertItems.length }} item{{ alertItems.length === 1 ? '' : 's' }}</span>
        </div>

        <div *ngIf="!loading && alertItems.length === 0" class="mt-4 rounded-xl bg-emerald-50 px-4 py-4 text-sm text-emerald-800">
          All stocked up. No low-stock alerts right now.
        </div>

        <div class="mt-4 space-y-3">
          <article *ngFor="let item of alertItems" class="rounded-xl border p-4"
            [ngClass]="item.severity === 'out_of_stock' ? 'border-rose-200 bg-rose-50' : 'border-amber-200 bg-amber-50'">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <p class="truncate text-sm font-semibold text-slate-900">{{ item.name || ('Product #' + item.product_id) }}</p>
                  <span class="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                    [ngClass]="item.severity === 'out_of_stock' ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'">
                    {{ item.severity === 'out_of_stock' ? 'Out of stock' : 'Running low' }}
                  </span>
                </div>
                <p class="mt-1 text-xs text-slate-600">
                  <span *ngIf="item.sku">SKU: {{ item.sku }}</span>
                  <span *ngIf="item.sku && item.barcode"> · </span>
                  <span *ngIf="item.barcode">Barcode: {{ item.barcode }}</span>
                </p>
                <div class="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div class="rounded-lg bg-white px-2 py-2">
                    <p class="text-slate-500">On hand</p>
                    <p class="mt-1 font-semibold" [ngClass]="item.on_hand_qty <= 0 ? 'text-rose-700' : 'text-slate-900'">{{ item.on_hand_qty }}</p>
                  </div>
                  <div class="rounded-lg bg-white px-2 py-2">
                    <p class="text-slate-500">Alert at</p>
                    <p class="mt-1 font-semibold text-slate-900">{{ item.reorder_level }}</p>
                  </div>
                  <div class="rounded-lg bg-white px-2 py-2">
                    <p class="text-slate-500">Need</p>
                    <p class="mt-1 font-semibold text-slate-900">{{ deficit(item) }}</p>
                  </div>
                </div>
              </div>
              <button type="button" (click)="restock(item)"
                class="shrink-0 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white shadow-sm active:bg-emerald-700">
                Restock
              </button>
            </div>
          </article>
        </div>
      </div>

      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div class="flex items-center justify-between gap-3">
          <h3 class="text-base font-bold text-slate-900">Sales & profit digests</h3>
          <span class="text-xs text-slate-500">{{ unreadCount }} unread</span>
        </div>
        <p class="mt-1 text-sm text-slate-600">Weekly and monthly business updates from the cloud.</p>

        <div *ngIf="!loading && digestItems.length === 0" class="mt-4 rounded-xl bg-slate-50 px-4 py-4 text-sm text-slate-600">
          No digest messages yet. When cloud digests are generated, they will show here.
        </div>

        <div class="mt-4 space-y-3">
          <article *ngFor="let n of digestItems" class="rounded-xl border px-4 py-3"
            [ngClass]="n.is_read ? 'border-slate-200 bg-white' : 'border-emerald-200 bg-emerald-50'">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <p class="text-sm font-semibold text-slate-900">{{ n.title || 'Business update' }}</p>
                  <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">{{ labelForType(n) }}</span>
                  <span *ngIf="!n.is_read" class="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">New</span>
                </div>
                <p class="mt-1 text-sm leading-6 text-slate-700">{{ n.message }}</p>
                <p *ngIf="n.created_at" class="mt-2 text-xs text-slate-500">{{ n.created_at | date:'medium' }}</p>
              </div>
              <button *ngIf="!n.is_read" type="button" (click)="markRead(n)" [disabled]="markingId === n.id"
                class="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50">
                {{ markingId === n.id ? 'Saving...' : 'Mark read' }}
              </button>
            </div>
          </article>
        </div>
      </div>
    </section>
  `,
})
export class MobileSmeAlertsComponent implements OnInit, OnDestroy {
  private readonly alertsApi = inject(StockAlertsService);
  private readonly sync = inject(MobileSyncService);
  private readonly router = inject(Router);

  loading = false;
  error = '';
  statusMessage = '';
  online = typeof navigator === 'undefined' ? true : navigator.onLine;
  report: StockAlertReport | null = null;
  inbox: NotificationInboxItem[] = [];
  unreadCount = 0;
  markingId = '';

  ngOnInit(): void {
    this.refresh();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
    }
  }

  ngOnDestroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      window.removeEventListener('offline', this.handleOffline);
    }
  }

  get alertItems(): StockAlertItem[] {
    const items = this.report?.items || [];
    return [...items].sort((a, b) => {
      const sev = (a.severity === 'out_of_stock' ? 0 : 1) - (b.severity === 'out_of_stock' ? 0 : 1);
      if (sev !== 0) return sev;
      return (a.name || '').localeCompare(b.name || '');
    });
  }

  get digestItems(): NotificationInboxItem[] {
    return this.inbox.filter((n) => this.isDigest(n));
  }

  refresh(): void {
    this.loading = true;
    this.error = '';
    this.statusMessage = '';
    this.online = typeof navigator === 'undefined' ? true : navigator.onLine;

    this.alertsApi.getStockAlerts({ severity: 'all' }).subscribe({
      next: (res) => {
        this.report = (res as any)?.data ?? null;
        this.loadInbox();
      },
      error: () => {
        this.report = null;
        this.loading = false;
        this.online = typeof navigator === 'undefined' ? true : navigator.onLine;
        this.error = this.online
          ? 'Could not load stock alerts right now. Please try again.'
          : 'Connect to the internet to load live stock alerts and sales digests. Your offline sales are safely queued.';
      },
    });
  }

  retryOnline(): void {
    this.statusMessage = 'Syncing...';
    this.sync.syncNow().then(
      () => {
        this.statusMessage = '';
        this.refresh();
      },
      () => {
        this.statusMessage = '';
        this.refresh();
      },
    );
  }

  restock(item: StockAlertItem): void {
    const barcode = (item.barcode || item.sku || '').trim();
    const queryParams = barcode ? { barcode } : { name: item.name || '' };
    void this.router.navigate(['/mobile/sme/stock'], { queryParams });
  }

  markRead(item: NotificationInboxItem): void {
    if (!item?.id || item.is_read) return;
    this.markingId = item.id;
    this.alertsApi.markInboxRead(item.id).subscribe({
      next: () => {
        this.inbox = this.inbox.map((n) => (n.id === item.id ? { ...n, is_read: true, read_at: new Date().toISOString() } : n));
        this.unreadCount = Math.max(0, this.unreadCount - 1);
        this.markingId = '';
      },
      error: () => {
        this.markingId = '';
        this.error = 'Could not mark the message as read. Please try again.';
      },
    });
  }

  deficit(item: StockAlertItem): number {
    const explicit = Number(item.deficit_qty || 0);
    if (explicit > 0) return explicit;
    const d = Number(item.reorder_level || 0) - Number(item.on_hand_qty || 0);
    return d > 0 ? d : 0;
  }

  labelForType(n: NotificationInboxItem): string {
    const t = (n.type || '').toLowerCase();
    if (t.includes('month')) return 'Monthly';
    if (t.includes('week')) return 'Weekly';
    if (t.includes('margin')) return 'Margin';
    if (t.includes('sales')) return 'Sales';
    if (t.includes('digest')) return 'Digest';
    return 'Update';
  }

  private loadInbox(): void {
    this.alertsApi.getInbox({ limit: 20, offset: 0 }).subscribe({
      next: (res) => {
        const data = (res as any)?.data;
        this.inbox = Array.isArray(data?.items) ? data.items : [];
        this.unreadCount = Number(data?.unread_count || 0);
        this.loading = false;
      },
      error: () => {
        this.inbox = [];
        this.unreadCount = 0;
        this.loading = false;
        // Keep alerts visible even if inbox fails; show soft error only if no alerts either.
        if (!this.report) {
          this.error = 'Could not load alerts right now. Please try again.';
        }
      },
    });
  }

  private isDigest(n: NotificationInboxItem): boolean {
    const t = (n.type || '').toLowerCase();
    const title = (n.title || '').toLowerCase();
    const msg = (n.message || '').toLowerCase();
    const hasDigestWord = t.includes('digest') || t.includes('summary') || t.includes('report');
    const hasPeriod = t.includes('week') || t.includes('month') || title.includes('week') || title.includes('month') || msg.includes('week') || msg.includes('month');
    const hasBusiness = t.includes('sales') || t.includes('profit') || t.includes('margin') || title.includes('profit') || title.includes('sales') || title.includes('margin') || msg.includes('profit') || msg.includes('sales') || msg.includes('margin');
    return hasDigestWord || (hasPeriod && hasBusiness) || hasBusiness;
  }

  private readonly handleOnline = (): void => {
    this.online = true;
  };

  private readonly handleOffline = (): void => {
    this.online = false;
  };
}
