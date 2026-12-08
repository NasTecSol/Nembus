import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { FingerprintService } from '../../../../core/services/biometric.service';

@Component({
  selector: 'app-fingerprint-scan',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './fingerprint.component.html',
})
export class FingerprintComponent implements OnInit {
  public isScannerConnected = false;
  public sdkError = false;
  public status: 'idle' | 'scanning' | 'success' | 'error' = 'idle';
  public statusMessage = '';
  public lastScanFmd = '';
  public deviceUid = '';

  constructor(
    private fingerprintService: FingerprintService,
    private translate: TranslateService
  ) {}

  async ngOnInit(): Promise<void> {
    await this.checkDeviceConnection();
  }

  async checkDeviceConnection(): Promise<void> {
    try {
      this.isScannerConnected = await this.fingerprintService.isAvailable();
      this.sdkError = false;
      if (this.isScannerConnected) {
        this.statusMessage = this.translate.instant('POS.FINGERPRINT.STATUS_READY');
      } else {
        this.statusMessage = this.translate.instant('POS.FINGERPRINT.DEVICE_DISCONNECTED');
      }
    } catch (err) {
      console.warn('Fingerprint SDK not loaded or reader connection failed:', err);
      this.isScannerConnected = false;
      this.sdkError = true;
      this.statusMessage = this.translate.instant('POS.FINGERPRINT.DEVICE_DISCONNECTED');
    }
  }

  async startScan(): Promise<void> {
    this.status = 'scanning';
    this.statusMessage = this.translate.instant('POS.FINGERPRINT.STATUS_SCANNING');
    this.lastScanFmd = '';

    try {
      const result = await this.fingerprintService.captureFmdOnce();
      this.status = 'success';
      this.statusMessage = this.translate.instant('POS.FINGERPRINT.STATUS_SUCCESS');
      this.lastScanFmd = result.fmdB64;
      this.deviceUid = result.deviceUid;
    } catch (err: any) {
      console.error('Scan failed:', err);
      this.status = 'error';
      this.statusMessage = err?.message || this.translate.instant('POS.FINGERPRINT.STATUS_ERROR');
    }
  }

  reset(): void {
    this.status = 'idle';
    this.lastScanFmd = '';
    this.deviceUid = '';
    void this.checkDeviceConnection();
  }
}
