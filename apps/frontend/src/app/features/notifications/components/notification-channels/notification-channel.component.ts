import { Component, OnInit, inject, signal } from '@angular/core';
import { JsonPipe } from '@angular/common';
import { ToastrService } from 'ngx-toastr';
import {
  NotificationService,
  NotificationChannelConfig,
} from '../../../../core/services/notification.service';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

export interface ChannelMeta {
  title: string;
  description: string;
  icon: string;
  iconBgClass: string;
  iconColorClass: string;
}

const CHANNEL_METAS: Record<string, ChannelMeta> = {
  whatsapp: {
    title: 'Meta WhatsApp Cloud API',
    description: 'Dispatch customer e-receipts and notifications via Meta WhatsApp Business API.',
    icon: 'fab fa-whatsapp',
    iconBgClass: 'bg-emerald-50',
    iconColorClass: 'text-emerald-600',
  },
  email: {
    title: 'Email Gateway (AWS SES / SMTP)',
    description: 'Deliver PDF invoices, statements, and operational digests.',
    icon: 'fas fa-envelope',
    iconBgClass: 'bg-blue-50',
    iconColorClass: 'text-blue-600',
  },
  sms: {
    title: 'Cellular SMS Gateway',
    description: 'Send OTPs, critical security alerts, and urgent transactional updates.',
    icon: 'fas fa-comment-sms',
    iconBgClass: 'bg-purple-50',
    iconColorClass: 'text-purple-600',
  },
  websocket: {
    title: 'In-App Live Alerts',
    description: 'Live popups and bell dropdown notifications for logged-in users.',
    icon: 'fas fa-satellite-dish',
    iconBgClass: 'bg-amber-50',
    iconColorClass: 'text-amber-600',
  },
};

@Component({
  selector: 'app-notification-channel',
  imports: [JsonPipe, ...ERP_UI_KIT],
  templateUrl: './notification-channel.component.html',
  styleUrl: './notification-channel.component.scss',
})
export class NotificationChannelComponent implements OnInit {
  private readonly notificationService = inject(NotificationService);
  private readonly toastr = inject(ToastrService);

  protected readonly channels = signal<NotificationChannelConfig[]>([]);
  protected readonly isLoading = signal<boolean>(false);
  protected readonly isSaving = signal<boolean>(false);
  protected readonly isTokenVisible = signal<boolean>(false);

  // Snapshot of loaded channels to enable save button only on change
  private originalSnapshot = signal<string>('');

  ngOnInit(): void {
    this.loadChannels();
  }

  loadChannels(): void {
    this.isLoading.set(true);
    this.notificationService.getChannels().subscribe({
      next: (data: unknown) => {
        this.isLoading.set(false);
        const rawList = Array.isArray(data)
          ? data
          : (data as { channels?: NotificationChannelConfig[] })?.channels ||
            (data ? [data as NotificationChannelConfig] : []);

        const list = rawList.map((ch) => ({
          ...ch,
          config: ch.config || {},
        }));
        this.channels.set(list);
        this.originalSnapshot.set(JSON.stringify(list));
      },
      error: (err) => {
        this.isLoading.set(false);
        console.error('Failed to load channels:', err);
        this.toastr.error('Failed to load notification channels');
      },
    });
  }

  hasChannelChanged(channel: NotificationChannelConfig): boolean {
    const origList: NotificationChannelConfig[] = JSON.parse(this.originalSnapshot() || '[]');
    const orig = origList.find((c) => c.channel_type === channel.channel_type);
    if (!orig) return false;
    return JSON.stringify(orig) !== JSON.stringify(channel);
  }

  updateConfigField(channelType: string, key: string, value: unknown): void {
    this.channels.update((list) =>
      list.map((ch) =>
        ch.channel_type === channelType
          ? { ...ch, config: { ...ch.config, [key]: value } }
          : ch
      )
    );
  }

  toggleChannelEnabled(channel: NotificationChannelConfig): void {
    const nextState = !channel.is_enabled;
    this.channels.update((list) =>
      list.map((ch) =>
        ch.channel_type === channel.channel_type ? { ...ch, is_enabled: nextState } : ch
      )
    );
  }

  toggleTokenVisibility(): void {
    this.isTokenVisible.update((v) => !v);
  }

  getChannelMeta(type: string): ChannelMeta {
    return (
      CHANNEL_METAS[type] || {
        title: `${type} Channel`,
        description: 'Automated notification delivery channel.',
        icon: 'fas fa-bell',
        iconBgClass: 'bg-gray-100',
        iconColorClass: 'text-gray-700',
      }
    );
  }

  saveChannel(channel: NotificationChannelConfig): void {
    this.isSaving.set(true);
    this.notificationService
      .updateChannel(channel.channel_type, channel.is_enabled, channel.config || {})
      .subscribe({
        next: (updated) => {
          this.isSaving.set(false);
          const merged: NotificationChannelConfig = {
            ...channel,
            ...updated,
            config: updated.config || channel.config,
          };

          this.channels.update((list) =>
            list.map((c) => (c.channel_type === channel.channel_type ? merged : c))
          );
          this.originalSnapshot.set(JSON.stringify(this.channels()));
          this.toastr.success('Channel configuration saved successfully.');
        },
        error: (err) => {
          this.isSaving.set(false);
          this.toastr.error(err?.error?.error || 'Failed to save channel configuration.');
        },
      });
  }
}
