import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { ToastrService } from 'ngx-toastr';
import { ZatcaService, ZatcaDeviceConfig } from '../../../../core/services/zatca.service';
import { DeviceConfigService } from '../../../../core/services/device-config.service';

@Component({
  selector: 'zatca-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './zatca-settings.component.html'
})
export class ZatcaSettingsComponent implements OnInit {
  public deviceConfig: ZatcaDeviceConfig | null = null;
  public serverStatus: any = null;

  public otpInput: string = '';
  public selectedEnv: 'sandbox' | 'simulation' | 'production' = 'sandbox';
  public deviceSerialInput: string = '';

  public isOnboarding = false;
  public isCheckingStatus = false;
  public onboardMessage = '';
  public isSuccess = false;
  public isPending = false;

  constructor(
    private zatcaService: ZatcaService,
    private deviceConfigService: DeviceConfigService,
    private toastr: ToastrService
  ) {}

  async ngOnInit(): Promise<void> {
    this.deviceConfig = this.zatcaService.getSettings();
    if (this.deviceConfig) {
      this.selectedEnv = this.deviceConfig.zatca_env;
      this.deviceSerialInput = this.deviceConfig.device_serial;
    } else {
      try {
        const info = await (window as any).go?.main?.App?.GetDeviceHardwareInfo?.();
        this.deviceSerialInput = String(info?.serial_number ?? info?.serialNumber ?? info?.serial ?? info?.device_serial ?? info?.deviceSerial ?? '').trim();
      } catch (err) {
        console.warn('Unable to read device identity for ZATCA settings:', err);
      }
    }

    await this.refreshServerStatus();
  }

  async refreshServerStatus(): Promise<void> {
    this.isCheckingStatus = true;
    try {
      this.serverStatus = await this.zatcaService.getStatus();
    } catch (err) {
      console.warn('Failed to load server status:', err);
    } finally {
      this.isCheckingStatus = false;
    }
  }

  async onboardDevice(): Promise<void> {
    if (this.isOnboarding) return;

    this.isOnboarding = true;
    this.onboardMessage = 'Checking device registration and completing ZATCA onboarding...';

    try {
      const storeId = Number(localStorage.getItem('store_id'));
      const terminalId = Number(localStorage.getItem('terminal_id'));
      const selectedStore = JSON.parse(localStorage.getItem('store_data') || '{}');
      const organizationId = Number(selectedStore.organization_id);
      if (!Number.isInteger(organizationId) || organizationId <= 0 ||
          !Number.isInteger(storeId) || storeId <= 0 || Number(selectedStore.id) !== storeId ||
          !Number.isInteger(terminalId) || terminalId <= 0) {
        throw new Error('Select an organization, store, and terminal in device setup before onboarding.');
      }

      const result = await this.zatcaService.onboard({
        organization_id: organizationId,
        store_id: storeId,
        pos_terminal_id: terminalId,
        device_serial: this.deviceSerialInput.trim(),
        device_type: 'pos',
        otp: this.otpInput.trim(),
        env: this.selectedEnv
      });

      if (result.success && result.data) {
        this.deviceConfig = result.data;
        this.isSuccess = true;
        this.isPending = false;
        this.onboardMessage = 'Terminal onboarded successfully! CSID active and saved.';
        this.toastr.success('ZATCA Phase 2 onboarding completed!');
        await this.deviceConfigService.save();
      } else {
        this.isSuccess = false;
        this.isPending = !!result.pending;
        if (this.isPending) {
          this.otpInput = '';
          this.deviceConfig = null;
        }
        this.onboardMessage = result.message || 'Onboarding failed. Please check OTP or ZATCA portal.';
        if (this.isPending) this.toastr.warning(this.onboardMessage);
        else this.toastr.error(this.onboardMessage);
      }
    } catch (err: any) {
      this.isSuccess = false;
      this.isPending = false;
      this.onboardMessage = 'Error: ' + (err?.message || err);
      this.toastr.error(this.onboardMessage);
    } finally {
      this.isOnboarding = false;
    }
  }
}
