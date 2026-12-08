import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';
import {
  BiometricSetupService,
  BiometricSetupStatus,
} from '../../../../core/services/biometric-setup.service';
import { BiometricScannerService } from '../../../../core/services/biometric-scanner.service';

@Component({
  selector: 'app-biometric-fingerprint-panel',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './biometric-fingerprint-panel.component.html',
})
export class BiometricFingerprintPanelComponent implements OnInit, OnDestroy {
  @Input() autoRefreshMs = 0;
  @Output() readinessChange = new EventEmitter<boolean>();

  loading = false;
  installingDrivers = false;
  testingCapture = false;
  status: BiometricSetupStatus | null = null;
  statusMessage = '';
  installMessage = '';
  testMessage = '';
  testSuccess = false;
  previewImage = '';
  readerReady = false;

  private refreshTimer?: ReturnType<typeof setInterval>;

  constructor(
    private setupService: BiometricSetupService,
    private scannerService: BiometricScannerService
  ) {}

  ngOnInit(): void {
    void this.refresh();
    if (this.autoRefreshMs > 0) {
      this.refreshTimer = setInterval(() => void this.refresh(false), this.autoRefreshMs);
    }
  }

  ngOnDestroy(): void {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
  }

  get showRepairButton(): boolean {
    return (
      this.setupService.needsDriverRepair(this.status) ||
      this.status?.driver?.dlls_available === false ||
      (!this.readerReady && !!this.status?.driver?.message)
    );
  }

  async refresh(showSpinner = true): Promise<void> {
    if (showSpinner) this.loading = true;
    try {
      this.status = await this.setupService.fetchStatus();
      this.statusMessage = this.status?.driver?.message || '';
      this.readerReady = this.setupService.isReaderOperational(this.status);
      this.readinessChange.emit(this.readerReady);
    } finally {
      if (showSpinner) this.loading = false;
    }
  }

  async repairDrivers(): Promise<void> {
    this.installingDrivers = true;
    this.installMessage = '';
    try {
      const res = await this.setupService.installDrivers();
      this.installMessage = res.message;
      if (res.success) {
        setTimeout(() => void this.refresh(), 4000);
        setTimeout(() => void this.refresh(), 12000);
      }
    } finally {
      this.installingDrivers = false;
    }
  }

  async testCapture(): Promise<void> {
    this.testingCapture = true;
    this.testMessage = 'Place your finger on the scanner…';
    this.testSuccess = false;
    this.previewImage = '';
    try {
      const capture = await this.scannerService.captureScan(30000);
      if (!capture.success) {
        this.testMessage = capture.message || 'Test capture failed.';
        return;
      }
      this.testSuccess = true;
      this.testMessage = `Capture OK (NFIQ ${capture.nfiq_score ?? capture.quality_score ?? '—'}).`;
      if (capture.image_base64) {
        this.previewImage = capture.image_base64.startsWith('data:')
          ? capture.image_base64
          : `data:image/bmp;base64,${capture.image_base64}`;
      }
    } finally {
      this.testingCapture = false;
    }
  }
}
