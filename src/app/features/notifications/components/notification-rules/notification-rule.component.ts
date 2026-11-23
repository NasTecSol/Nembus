import { Component, OnInit, inject, signal } from '@angular/core';
import {
  NotificationService,
  NotificationRule,
} from '../../../../core/services/notification.service';

@Component({
  selector: 'app-notification-rule',
  templateUrl: './notification-rule.component.html',
  styleUrl: './notification-rule.component.scss',
})
export class NotificationRuleComponent implements OnInit {
  private readonly notificationService = inject(NotificationService);

  protected readonly isLoading = signal<boolean>(false);
  protected readonly rules = signal<NotificationRule[]>([]);

  ngOnInit(): void {
    this.loadRules();
  }

  loadRules(): void {
    this.isLoading.set(true);
    this.notificationService.getRules().subscribe({
      next: (data: unknown) => {
        this.isLoading.set(false);
        const rawList = Array.isArray(data)
          ? data
          : (data as { rules?: any[] })?.rules ||
            (data ? [data as any] : []);

        const list: NotificationRule[] = rawList.map((r: any) => ({
          ...r,
          event_type: r.event_type || r.event_type_id || '',
          channel_type: r.channel_type || (Array.isArray(r.channels) ? r.channels.join(', ') : (r.channels || '')),
          recipient_type: r.recipient_type || r.audience_type || 'customer',
          is_active: Boolean(r.is_active),
        }));

        this.rules.set(list);
      },
      error: (err) => {
        this.isLoading.set(false);
        console.error('Failed to load notification rules:', err);
      },
    });
  }

  toggleRuleStatus(rule: NotificationRule): void {
    if (!rule.id) return;

    const nextState = !rule.is_active;

    // Optimistic UI update
    this.rules.update((list) =>
      list.map((r) => (r.id === rule.id ? { ...r, is_active: nextState } : r))
    );

    this.notificationService
      .updateRule(rule.id, { is_active: nextState })
      .subscribe({
        error: (err) => {
          console.error('Failed to update rule status:', err);
          // Rollback on error
          this.rules.update((list) =>
            list.map((r) => (r.id === rule.id ? { ...r, is_active: !nextState } : r))
          );
        },
      });
  }
}
