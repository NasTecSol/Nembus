import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { OrderQrService, StorePriceCheckQrResponse } from '../../../../core/services/order-qr.service';

@Component({
  selector: 'app-price-check-qr-modal',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './price-check-qr-modal.component.html'
})
export class PriceCheckQrModalComponent implements OnChanges {
  @Input() isOpen = false;
  @Input() storeId: number | null = null;
  @Input() storeName = '';
  @Output() closed = new EventEmitter<void>();

  isLoading = false;
  isRegenerating = false;
  confirmRegenerate = false;
  errorMessage: string | null = null;
  qrInfo: StorePriceCheckQrResponse | null = null;
  qrDataUrl: string | null = null;

  constructor(
    private orderQrService: OrderQrService,
    private toastr: ToastrService
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if ((changes['isOpen'] || changes['storeId']) && this.isOpen && this.storeId) {
      this.confirmRegenerate = false;
      void this.loadStoreQr();
    }
  }

  async loadStoreQr(): Promise<void> {
    if (!this.storeId) return;
    this.isLoading = true;
    this.errorMessage = null;
    try {
      const info = await firstValueFrom(this.orderQrService.getStorePriceCheckQr(this.storeId));
      this.qrInfo = info;
      this.qrDataUrl = await this.orderQrService.renderQrDataUrl(info.url, 420);
    } catch (err: any) {
      this.errorMessage = err?.error?.error || 'Could not load store Price Check QR.';
    } finally {
      this.isLoading = false;
    }
  }

  async regenerateQr(): Promise<void> {
    if (!this.storeId) return;
    this.isRegenerating = true;
    this.errorMessage = null;
    try {
      const info = await firstValueFrom(this.orderQrService.regenerateStorePriceCheckQr(this.storeId));
      this.qrInfo = info;
      this.qrDataUrl = await this.orderQrService.renderQrDataUrl(info.url, 420);
      this.confirmRegenerate = false;
      this.toastr.success('New aisle Price Check QR generated. Previous QR codes are now revoked.');
    } catch (err: any) {
      this.errorMessage = err?.error?.error || 'Failed to regenerate Price Check QR.';
    } finally {
      this.isRegenerating = false;
    }
  }

  downloadPng(): void {
    if (!this.qrDataUrl) return;
    const slug = (this.displayStoreName || 'store').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const a = document.createElement('a');
    a.href = this.qrDataUrl;
    a.download = `${slug}-price-check-qr.png`;
    a.click();
  }

  async copyUrl(): Promise<void> {
    if (!this.qrInfo?.url) return;
    try {
      await navigator.clipboard.writeText(this.qrInfo.url);
      this.toastr.success('Price Check URL copied to clipboard');
    } catch {
      this.toastr.warning('Could not copy URL');
    }
  }

  printPoster(): void {
    if (!this.qrDataUrl || !this.qrInfo) return;
    const win = window.open('', '_blank', 'width=720,height=920');
    if (!win) {
      this.toastr.warning('Please allow pop-ups to print the aisle poster.');
      return;
    }
    const storeLabel = (this.displayStoreName || 'Nembus Store').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Price Check Poster - ${storeLabel}</title>
  <style>
    @page { size: A4 portrait; margin: 18mm; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; display: flex; justify-content: center; align-items: center; min-height: 100vh; }
    .poster { width: 100%; max-width: 560px; border: 4px solid #0f172a; border-radius: 28px; padding: 40px 32px; text-align: center; box-sizing: border-box; }
    .store { font-size: 20px; font-weight: 700; color: #0d9488; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 10px; }
    h1 { font-size: 42px; font-weight: 900; margin: 0 0 12px; }
    .sub { font-size: 18px; color: #475569; margin: 0 0 28px; }
    .qr-box { display: inline-block; padding: 18px; border: 2px solid #e2e8f0; border-radius: 24px; background: #fff; }
    .qr-box img { width: 320px; height: 320px; display: block; }
    .steps { margin-top: 28px; font-size: 16px; color: #334155; line-height: 1.6; }
    .url { margin-top: 18px; font-size: 12px; color: #94a3b8; font-family: monospace; }
  </style>
</head>
<body>
  <div class="poster">
    <div class="store">${storeLabel}</div>
    <h1>Scan to Check Price</h1>
    <p class="sub">No app installation required</p>
    <div class="qr-box"><img src="${this.qrDataUrl}" alt="Price Check QR" /></div>
    <div class="steps">
      <strong>1.</strong> Point your iPhone camera at this QR code.<br/>
      <strong>2.</strong> Tap the Nembus card to open Price Check.<br/>
      <strong>3.</strong> Scan any product barcode for its instant price.
    </div>
    <div class="url">${this.qrInfo.url}</div>
  </div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  }

  get displayStoreName(): string {
    return this.storeName || this.qrInfo?.store_name || 'Store';
  }

  close(): void {
    this.confirmRegenerate = false;
    this.closed.emit();
  }
}
