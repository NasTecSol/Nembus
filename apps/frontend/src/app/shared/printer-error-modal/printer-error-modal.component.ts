import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { AppCapabilitiesService } from '../../core/config/app-capabilities';
import { NativePrinterService } from '../../core/services/native-printer.service';
import { ReceiptPrinterService, PrinterModalState } from '../../core/services/receipt-printer.service';
import { StoreService } from '../../core/services/store.service';
import { CurrencyService } from '../../core/services/currency.service';

@Component({
  selector: 'app-printer-error-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './printer-error-modal.component.html'
})
export class PrinterErrorModalComponent implements OnInit, OnDestroy {
  public isPrintingBrowser: boolean = false;
  public state: PrinterModalState = {
    isOpen: false,
    payload: null,
    isRetrying: false,
    errorMessage: '',
    showPreview: false
  };
  private sub: Subscription | null = null;
  private readonly capabilities = inject(AppCapabilitiesService);
  private readonly nativePrinter = inject(NativePrinterService);
  public readonly currencyService = inject(CurrencyService);
  public readonly isMobileMode: boolean = this.capabilities.isMobile;
  public readonly isPosMode: boolean = this.capabilities.isPos;

  onConfigurePosPrinter(): void {
    this.nativePrinter.openConfigModal();
  }

  constructor(
    private printerService: ReceiptPrinterService,
    private storeService: StoreService
  ) {}

  ngOnInit(): void {
    this.sub = this.printerService.modalState$.subscribe((state: PrinterModalState) => {
      this.state = state;
    });
  }

  ngOnDestroy(): void {
    if (this.sub) {
      this.sub.unsubscribe();
    }
  }

  get storeName(): string {
    return this.storeService.getStoreData()?.name || 'NAS POS Store';
  }

  get isZReport(): boolean {
    return this.state.payload?.receipt?.type === 'Z-REPORT';
  }

  get receiptData(): any {
    return this.state.payload?.receipt || {};
  }

  get formattedItems(): Array<{ name: string; qty: number; price: number }> {
    return this.receiptData?.items || [];
  }

  get receiptDuration(): string {
    if (this.isZReport) {
      return '2.2s';
    }
    const itemsCount = this.formattedItems.length;
    const baseHeight = 320; 
    const itemHeight = 40;  
    const estimatedHeight = baseHeight + itemsCount * itemHeight;
    const speed = 200; // 200px per second feed speed
    const duration = Math.max(Math.min(estimatedHeight / speed, 5.0), 1.0); 
    return `${duration.toFixed(2)}s`;
  }

  onRetry(): void {
    this.printerService.retryPrint();
  }

  onShowPreview(): void {
    this.printerService.togglePreview(true);
  }

  onBackToOptions(): void {
    this.printerService.togglePreview(false);
  }

  onProceed(): void {
    this.printerService.proceedWithoutPrinting();
  }

  async onBrowserPrint(): Promise<void> {
    if (this.isPrintingBrowser) return;
    this.isPrintingBrowser = true;

    try {
      const printElement = document.getElementById('printable-receipt-paper');
      if (!printElement) {
        window.print();
        return;
      }

      const printWindow = window.open('', '_blank', 'width=800,height=900');
      if (!printWindow) {
        window.print();
        return;
      }

      const receiptHtml = printElement.outerHTML;

      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>Receipt - ${this.receiptData.receipt_number || 'Print'}</title>
            <style>
              @page {
                size: auto;
                margin: 6mm;
              }
              * {
                box-sizing: border-box;
              }
              body {
                font-family: 'Courier New', Courier, monospace;
                margin: 0;
                padding: 10px;
                background: #fff;
                color: #000;
              }
              #printable-receipt-paper {
                width: 100%;
                max-width: 80mm;
                margin: 0 auto;
                border: none !important;
                box-shadow: none !important;
                background: #fff !important;
                padding: 0 !important;
                page-break-inside: auto !important;
              }
              .text-center { text-align: center !important; }
              .font-bold { font-weight: bold !important; }
              .font-black { font-weight: 900 !important; }
              .font-mono { font-family: monospace !important; }
              .text-xs { font-size: 12px !important; }
              .text-sm { font-size: 14px !important; }
              .text-base { font-size: 16px !important; }
              .text-[11px] { font-size: 11px !important; }
              .text-[10px] { font-size: 10px !important; }
              .uppercase { text-transform: uppercase !important; }
              .flex { display: flex !important; }
              .justify-between { justify-content: space-between !important; }
              .items-start { align-items: flex-start !important; }
              .items-center { align-items: center !important; }
              .flex-1 { flex: 1 1 0% !important; }
              .pr-1 { padding-right: 4px !important; }
              .pr-2 { padding-right: 8px !important; }
              .pt-1 { padding-top: 4px !important; }
              .pt-2 { padding-top: 8px !important; }
              .pt-3 { padding-top: 12px !important; }
              .pb-1 { padding-bottom: 4px !important; }
              .pb-2 { padding-bottom: 8px !important; }
              .pb-3 { padding-bottom: 12px !important; }
              .py-1 { padding-top: 4px !important; padding-bottom: 4px !important; }
              .py-2 { padding-top: 8px !important; padding-bottom: 8px !important; }
              .space-y-1 > * + * { margin-top: 4px !important; }
              .space-y-2 > * + * { margin-top: 8px !important; }
              .space-y-4 > * + * { margin-top: 16px !important; }
              .border-b { border-bottom: 1px dashed #000 !important; }
              .border-t { border-top: 1px dashed #000 !important; }
              .receipt-item-row {
                page-break-inside: avoid !important;
                break-inside: avoid !important;
              }
            </style>
          </head>
          <body>
            ${receiptHtml}
            <script>
              window.onload = function() {
                window.focus();
                window.print();
                setTimeout(function() { window.close(); }, 500);
              };
            </script>
          </body>
        </html>
      `);
      printWindow.document.close();
    } finally {
      setTimeout(() => {
        this.isPrintingBrowser = false;
      }, 1500);
    }
  }
}
