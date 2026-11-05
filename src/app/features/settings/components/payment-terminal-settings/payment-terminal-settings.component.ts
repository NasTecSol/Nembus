import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { ToastrService } from 'ngx-toastr';
import { GeideaPaymentService, GeideaTerminalConfig, GeideaConnectionCheckResult } from '../../../../core/services/geidea-payment.service';
import { DeviceConfigService } from '../../../../core/services/device-config.service';

@Component({
  selector: 'payment-terminal-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './payment-terminal-settings.component.html'
})
export class PaymentTerminalSettingsComponent implements OnInit {
  public geideaEnabled = true;
  public config: GeideaTerminalConfig = {
    enabled: true,
    mode: 'network',
    ip: '192.168.1.50',
    port: '80',
    serial_port: 'COM1',
    baud_rate: 38400,
    timeout_seconds: 120
  };

  public lastProbe: GeideaConnectionCheckResult | null = null;

  public testStatus: 'idle' | 'testing' | 'success' | 'failed' = 'idle';
  public testMessage: string = '';

  public reconcileStatus: 'idle' | 'reconciling' | 'success' | 'failed' = 'idle';
  public reconcileResult: any = null;

  public isSaving = false;

  constructor(
    private geideaService: GeideaPaymentService,
    private deviceConfig: DeviceConfigService,
    private toastr: ToastrService
  ) {}

  ngOnInit(): void {
    this.geideaEnabled = this.geideaService.isEnabled();
    this.config = this.geideaService.getSettings();
    if (this.geideaEnabled) {
      this.config.enabled = true;
    }
  }

  async testConnection(): Promise<void> {
    this.testStatus = 'testing';
    this.testMessage = 'Testing physical connection to payment terminal...';
    this.lastProbe = null;

    try {
      if (!this.geideaEnabled) {
        throw new Error('Enable Geidea payments before testing the connection.');
      }
      await this.geideaService.configure({ ...this.config, enabled: true });
      const probe = await this.geideaService.testConnection();
      this.lastProbe = probe;

      if (probe.terminal_id) {
        this.config.terminal_id = probe.terminal_id;
      }
      if (probe.merchant_id) {
        this.config.merchant_id = probe.merchant_id;
      }

      this.testStatus = 'success';
      this.testMessage = probe.message || 'Terminal is online and ready for transactions.';
      this.toastr.success(this.testMessage);
    } catch (err: any) {
      this.testStatus = 'failed';
      this.testMessage = err?.message || 'Connection test failed';
      this.toastr.error(this.testMessage);
    }
  }

  async triggerReconciliation(): Promise<void> {
    this.reconcileStatus = 'reconciling';
    this.reconcileResult = null;

    try {
      const result = await this.geideaService.reconcile();
      this.reconcileStatus = result.success ? 'success' : 'failed';
      this.reconcileResult = result;

      if (result.success) {
        this.toastr.success('End-of-day settlement completed with SAMA mada!');
      } else {
        this.toastr.warning('Reconciliation response: ' + result.response_code);
      }
    } catch (err: any) {
      this.reconcileStatus = 'failed';
      this.toastr.error('Reconciliation error: ' + (err?.message || err));
    }
  }

  async save(): Promise<void> {
    this.isSaving = true;
    try {
      if (this.geideaEnabled) {
        await this.geideaService.saveSettings({ ...this.config, enabled: true });
      } else {
        await this.geideaService.saveDisabled();
      }
      await this.deviceConfig.save();
      this.toastr.success('Payment terminal settings saved to device config.');
    } catch (err: any) {
      this.toastr.error('Failed to save settings: ' + (err?.message || err));
    } finally {
      this.isSaving = false;
    }
  }
}
