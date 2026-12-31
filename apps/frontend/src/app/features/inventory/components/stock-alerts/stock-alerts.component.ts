import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import { ToastyService } from '../../../../core/services/toasty.service';
import {
  StockAlertsService,
  StockAlertItem,
  StockAlertReport,
  NotificationInboxItem,
} from '../../../../core/services/stock-alerts.service';

interface StoreOption { id: number; name: string; }
interface StoreApiResponse { data?: StoreOption[]; }

@Component({
  selector: 'app-stock-alerts',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: './stock-alerts.component.html',
  styleUrl: './stock-alerts.component.scss',
})
export class StockAlertsComponent implements OnInit {
  private readonly apiUrl = environment.baseUrl;

  stores: StoreOption[] = [];
  selectedStoreId: number | 'all' = 'all';
  severity: 'all' | 'out_of_stock' | 'low_stock' = 'all';

  report: StockAlertReport | null = null;
  items: StockAlertItem[] = [];
  inbox: NotificationInboxItem[] = [];
  unreadCount = 0;

  isLoading = false;
  isLoadingInbox = false;
  isEvaluating = false;
  savingProductId: number | null = null;
  errorMessage = '';
  inboxError = '';

  // inline threshold edit state keyed by product_id-store_id
  editLevels: Record<string, number> = {};

  constructor(
    private readonly http: HttpClient,
    private readonly stockAlerts: StockAlertsService,
    private readonly toasty: ToastyService,
  ) {}

  ngOnInit(): void {
    this.loadStores();
    this.refresh();
    this.loadInbox();
  }

  get filteredInbox(): NotificationInboxItem[] {
    return this.inbox.filter((n) =>
      n.type === 'weekly_margin_digest' ||
      n.type === 'monthly_margin_digest' ||
      n.type === 'margin_digest' ||
      n.type === 'stock_alert' ||
      n.type === 'notification'
    );
  }

  get digestItems(): NotificationInboxItem[] {
    return this.inbox.filter((n) => n.type === 'weekly_margin_digest' || n.type === 'monthly_margin_digest' || n.type === 'margin_digest');
  }

  key(item: StockAlertItem): string {
    return `${item.product_id}-${item.store_id}`;
  }

  editValue(item: StockAlertItem): number {
    const k = this.key(item);
    return this.editLevels[k] ?? item.reorder_level;
  }

  onEditLevel(item: StockAlertItem, value: string): void {
    const n = Number(value);
    this.editLevels[this.key(item)] = Number.isFinite(n) && n >= 0 ? n : 0;
  }

  loadStores(): void {
    this.http.get<StoreApiResponse>(`${this.apiUrl}/api/stores`).subscribe({
      next: (res) => {
        const data = Array.isArray(res?.data) ? res.data : [];
        this.stores = data.filter((s) => s && s.id && s.name);
      },
      error: () => {
        // stores filter is optional; keep page usable
        this.stores = [];
      },
    });
  }

  refresh(): void {
    this.isLoading = true;
    this.errorMessage = '';
    const store_id = this.selectedStoreId === 'all' ? undefined : this.selectedStoreId;
    this.stockAlerts.getStockAlerts({ store_id, severity: this.severity }).subscribe({
      next: (res) => {
        this.report = res?.data ?? null;
        this.items = this.report?.items ?? [];
        // seed edit levels
        for (const it of this.items) {
          const k = this.key(it);
          if (this.editLevels[k] == null) this.editLevels[k] = it.reorder_level;
        }
        this.isLoading = false;
      },
      error: (err) => {
        this.errorMessage = err?.error?.message || err?.message || 'Failed to load stock alerts.';
        this.isLoading = false;
      },
    });
  }

  loadInbox(): void {
    this.isLoadingInbox = true;
    this.inboxError = '';
    this.stockAlerts.getInbox({ limit: 20, offset: 0 }).subscribe({
      next: (res) => {
        this.inbox = res?.data?.items ?? [];
        this.unreadCount = res?.data?.unread_count ?? 0;
        this.isLoadingInbox = false;
      },
      error: (err) => {
        this.inboxError = err?.error?.message || err?.message || 'Failed to load notifications inbox.';
        this.isLoadingInbox = false;
      },
    });
  }

  evaluate(): void {
    this.isEvaluating = true;
    const store_id = this.selectedStoreId === 'all' ? undefined : this.selectedStoreId;
    this.stockAlerts.evaluateAlerts({ store_id, include_digests: true }).subscribe({
      next: (res) => {
        const d = res?.data;
        this.toasty.success(
          `Alerts evaluated: ${d?.created ?? 0} new, ${d?.skipped_duplicates ?? 0} skipped (duplicates).`
        );
        this.isEvaluating = false;
        this.refresh();
        this.loadInbox();
      },
      error: (err) => {
        this.toasty.error(err?.error?.message || err?.message || 'Failed to evaluate alerts.');
        this.isEvaluating = false;
      },
    });
  }

  saveThreshold(item: StockAlertItem): void {
    const reorder_level = this.editValue(item);
    this.savingProductId = item.product_id;
    this.stockAlerts.updateThresholds({
      product_id: item.product_id,
      store_id: item.store_id,
      reorder_level,
      min_stock_level: reorder_level,
    }).subscribe({
      next: () => {
        this.toasty.success(`Reorder threshold updated for ${item.name}.`);
        this.savingProductId = null;
        this.refresh();
      },
      error: (err) => {
        this.toasty.error(err?.error?.message || err?.message || 'Failed to update threshold.');
        this.savingProductId = null;
      },
    });
  }

  markRead(item: NotificationInboxItem): void {
    if (item.is_read) return;
    this.stockAlerts.markInboxRead(item.id).subscribe({
      next: (res) => {
        const updated = res?.data;
        this.inbox = this.inbox.map((n) => (n.id === item.id ? { ...n, is_read: true, read_at: updated?.read_at || n.read_at } : n));
        this.unreadCount = Math.max(0, this.unreadCount - 1);
      },
      error: (err) => {
        this.toasty.error(err?.error?.message || err?.message || 'Failed to mark notification as read.');
      },
    });
  }

  severityLabel(sev: string): string {
    if (sev === 'out_of_stock') return 'Out of Stock';
    if (sev === 'low_stock') return 'Low Stock';
    return sev;
  }

  severityTone(sev: string): 'danger' | 'warning' | 'info' | 'success' {
    if (sev === 'out_of_stock' || sev === 'critical') return 'danger';
    if (sev === 'low_stock' || sev === 'warning') return 'warning';
    return 'info';
  }

  typeLabel(t: string): string {
    switch (t) {
      case 'stock_alert': return 'Stock Alert';
      case 'weekly_margin_digest': return 'Weekly Digest';
      case 'monthly_margin_digest': return 'Monthly Digest';
      case 'margin_digest': return 'Margin Digest';
      default: return 'Notification';
    }
  }

  trackByItem(_: number, item: StockAlertItem): string { return this.key(item); }
  trackByNotif(_: number, item: NotificationInboxItem): string { return item.id; }
}
