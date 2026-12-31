import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import { ToastyService } from '../../../../core/services/toasty.service';
import { NotificationInboxItem, StockAlertsService } from '../../../../core/services/stock-alerts.service';

@Component({
  selector: 'app-notification-inbox',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RouterLink, ...ERP_UI_KIT],
  templateUrl: './notification-inbox.component.html',
  styleUrl: './notification-inbox.component.scss',
})
export class NotificationInboxComponent implements OnInit {
  items: NotificationInboxItem[] = [];
  unreadCount = 0;
  isLoading = false;
  isEvaluating = false;
  errorMessage = '';
  unreadOnly = false;

  constructor(private readonly stockAlerts: StockAlertsService, private readonly toasty: ToastyService) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.isLoading = true;
    this.errorMessage = '';
    this.stockAlerts.getInbox({ limit: 50, offset: 0, unread_only: this.unreadOnly }).subscribe({
      next: (res) => {
        this.items = res?.data?.items ?? [];
        this.unreadCount = res?.data?.unread_count ?? 0;
        this.isLoading = false;
      },
      error: (err) => {
        this.errorMessage = err?.error?.message || err?.message || 'Failed to load notification inbox.';
        this.isLoading = false;
      },
    });
  }

  evaluate(): void {
    this.isEvaluating = true;
    this.stockAlerts.evaluateAlerts({ include_digests: true }).subscribe({
      next: (res) => {
        const d = res?.data;
        this.toasty.success(`Evaluated: ${d?.created ?? 0} new, ${d?.skipped_duplicates ?? 0} duplicates skipped.`);
        this.isEvaluating = false;
        this.load();
      },
      error: (err) => {
        this.toasty.error(err?.error?.message || err?.message || 'Failed to evaluate alerts.');
        this.isEvaluating = false;
      },
    });
  }

  markRead(item: NotificationInboxItem): void {
    if (item.is_read) return;
    this.stockAlerts.markInboxRead(item.id).subscribe({
      next: (res) => {
        const updated = res?.data;
        this.items = this.items.map((n) => (n.id === item.id ? { ...n, is_read: true, read_at: updated?.read_at || n.read_at } : n));
        this.unreadCount = Math.max(0, this.unreadCount - 1);
      },
      error: (err) => {
        this.toasty.error(err?.error?.message || err?.message || 'Failed to mark notification as read.');
      },
    });
  }

  severityTone(sev: string): 'danger' | 'warning' | 'info' | 'success' {
    if (sev === 'critical') return 'danger';
    if (sev === 'warning') return 'warning';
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

  trackById(_: number, item: NotificationInboxItem): string { return item.id; }
}
