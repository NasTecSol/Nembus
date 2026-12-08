import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { NotificationService, NotificationChannelConfig } from '../../../../core/services/notification.service';

@Component({
  selector: 'notification-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './notification-settings.component.html',
})
export class NotificationSettingsComponent implements OnInit {
  public loading = false;
  public savingWhatsApp = false;
  public savingEmail = false;

  public whatsapp = {
    enabled: false,
    phone_number_id: '',
    access_token: '',
    waba_id: '',
  };

  public email = {
    enabled: false,
    from_email: '',
    from_name: 'Nembus System',
    smtp_host: 'email-smtp.us-east-1.amazonaws.com',
    smtp_port: 587,
    smtp_username: '',
    smtp_password: '',
  };

  constructor(
    private notificationService: NotificationService,
    private toastr: ToastrService
  ) {}

  ngOnInit(): void {
    this.loadChannels();
  }

  loadChannels(): void {
    this.loading = true;
    this.notificationService.getChannels().subscribe({
      next: (channels: NotificationChannelConfig[]) => {
        this.loading = false;
        if (Array.isArray(channels)) {
          for (const ch of channels) {
            if (ch.channel_type === 'whatsapp') {
              this.whatsapp.enabled = ch.is_enabled;
              if (ch.config) {
                this.whatsapp.phone_number_id = ch.config['phone_number_id'] || '';
                this.whatsapp.access_token = ch.config['access_token'] || '';
                this.whatsapp.waba_id = ch.config['waba_id'] || '';
              }
            } else if (ch.channel_type === 'email') {
              this.email.enabled = ch.is_enabled;
              if (ch.config) {
                this.email.from_email = ch.config['from_email'] || '';
                this.email.from_name = ch.config['from_name'] || 'Nembus System';
                this.email.smtp_host = ch.config['smtp_host'] || 'email-smtp.us-east-1.amazonaws.com';
                this.email.smtp_port = ch.config['smtp_port'] || 587;
                this.email.smtp_username = ch.config['smtp_username'] || '';
                this.email.smtp_password = ch.config['smtp_password'] || '';
              }
            }
          }
        }
      },
      error: () => {
        this.loading = false;
      }
    });
  }

  saveWhatsApp(): void {
    this.savingWhatsApp = true;
    const config = {
      phone_number_id: this.whatsapp.phone_number_id.trim(),
      access_token: this.whatsapp.access_token.trim(),
      waba_id: this.whatsapp.waba_id.trim(),
    };
    this.notificationService.updateChannel('whatsapp', this.whatsapp.enabled, config).subscribe({
      next: () => {
        this.savingWhatsApp = false;
        this.toastr.success('Meta WhatsApp Cloud API configuration saved.', 'Channel Updated');
      },
      error: (err) => {
        this.savingWhatsApp = false;
        this.toastr.error(err?.error?.error || 'Failed to save WhatsApp settings.', 'Save Failed');
      }
    });
  }

  saveEmail(): void {
    this.savingEmail = true;
    const config = {
      from_email: this.email.from_email.trim(),
      from_name: this.email.from_name.trim(),
      smtp_host: this.email.smtp_host.trim(),
      smtp_port: Number(this.email.smtp_port),
      smtp_username: this.email.smtp_username.trim(),
      smtp_password: this.email.smtp_password.trim(),
    };
    this.notificationService.updateChannel('email', this.email.enabled, config).subscribe({
      next: () => {
        this.savingEmail = false;
        this.toastr.success('AWS SES / SMTP email configuration saved.', 'Channel Updated');
      },
      error: (err) => {
        this.savingEmail = false;
        this.toastr.error(err?.error?.error || 'Failed to save Email settings.', 'Save Failed');
      }
    });
  }
}
