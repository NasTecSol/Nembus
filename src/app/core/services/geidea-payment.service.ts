import { Injectable, NgZone } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

export interface TerminalStatusEvent {
  code: number;
  hex_code: string;
  message_en: string;
  message_ar: string;
}

export interface GeideaTerminalConfig {
  mode: 'network' | 'serial';
  ip?: string;
  port?: string;
  serial_port?: string;
  baud_rate?: number;
  timeout_seconds?: number;
  terminal_id?: string;
  merchant_id?: string;
}

export interface GeideaPurchaseRequest {
  amount: number;
  cashback_amount?: number;
  invoice_number: string;
}

export interface GeideaRefundRequest {
  amount: number;
  invoice_number: string;
  rrn: string;
  masked_card_number?: string;
}

export interface GeideaTransactionResult {
  success: boolean;
  response_code: string;
  response_message_en: string;
  response_message_ar: string;
  card_number: string;
  card_scheme: string;
  card_scheme_code: string;
  amount: number;
  cashback_amount: number;
  stan: string;
  date_time: string;
  expiry_date: string;
  rrn: string;
  auth_code: string;
  terminal_id: string;
  merchant_id: string;
  ecr_number: string;
  bank_id: string;
  mcc: string;
  card_entry_mode: string;
  aid: string;
  tvr: string;
  tsi: string;
  cvr: string;
  cryptogram: string;
  raw_hex_response?: string;
}

export interface GeideaReconciliationResult {
  success: boolean;
  response_code: string;
  stan: string;
  terminal_id: string;
  merchant_id: string;
  date_time: string;
  terminal_totals: any[];
  host_totals: any[];
  raw_hex_response?: string;
}

@Injectable({
  providedIn: 'root'
})
export class GeideaPaymentService {
  private statusSubject = new BehaviorSubject<TerminalStatusEvent | null>(null);
  public status$: Observable<TerminalStatusEvent | null> = this.statusSubject.asObservable();

  private isProcessingSubject = new BehaviorSubject<boolean>(false);
  public isProcessing$: Observable<boolean> = this.isProcessingSubject.asObservable();

  constructor(private ngZone: NgZone) {
    this.initWailsEvents();
  }

  private initWailsEvents(): void {
    if ((window as any).runtime?.EventsOn) {
      (window as any).runtime.EventsOn('geidea:status', (event: TerminalStatusEvent) => {
        this.ngZone.run(() => {
          this.statusSubject.next(event);
        });
      });
    }
  }

  /** Access Wails-generated Go bindings only when running inside the desktop app. */
  private getWailsApp(): any {
    const app = (window as any).go?.main?.App;
    if (!app) {
      throw new Error('Geidea hardware is only available in the Wails desktop app.');
    }
    return app;
  }

  /**
   * Check if running inside Wails desktop environment
   */
  public isWails(): boolean {
    return !!((window as any).go?.main?.App);
  }

  /**
   * Read saved Geidea terminal configuration
   */
  public getSettings(): GeideaTerminalConfig {
    try {
      const raw = localStorage.getItem('geidea_settings');
      if (raw) return JSON.parse(raw);
    } catch {}
    return {
      mode: 'network',
      ip: '127.0.0.1',
      port: '80',
      serial_port: 'COM1',
      baud_rate: 38400,
      timeout_seconds: 120
    };
  }

  /**
   * Save configuration to localStorage and apply to hardware
   */
  public async saveSettings(cfg: GeideaTerminalConfig): Promise<void> {
    localStorage.setItem('geidea_settings', JSON.stringify(cfg));
    await this.configure(cfg);
  }

  /**
   * Configure or update terminal connection parameters
   */
  public async configure(cfg: GeideaTerminalConfig): Promise<string> {
    if (!this.isWails()) {
      localStorage.setItem('geidea_settings', JSON.stringify(cfg));
      return 'OK (Browser Dev)';
    }
    return this.getWailsApp().GeideaConfigure(cfg);
  }

  /**
   * Test physical connection to terminal
   */
  public async testConnection(): Promise<boolean> {
    if (!this.isWails()) {
      return true; // Simulating pass in browser
    }
    try {
      return await this.getWailsApp().GeideaCheckStatus();
    } catch (err) {
      console.warn('GeideaCheckStatus error:', err);
      return false;
    }
  }

  /**
   * Execute purchase on terminal with real-time status streaming
   */
  public async purchase(req: GeideaPurchaseRequest): Promise<GeideaTransactionResult> {
    this.statusSubject.next(null);
    this.isProcessingSubject.next(true);

    try {
      if (!this.isWails()) {
        // Mock fallback for browser development testing
        await new Promise(r => setTimeout(r, 1200));
        return {
          success: true,
          response_code: '000',
          response_message_en: 'Approved (Simulated)',
          response_message_ar: 'مقبولة (محاكاة)',
          card_number: '5888********3225',
          card_scheme: 'mada',
          card_scheme_code: 'P1',
          amount: req.amount,
          cashback_amount: req.cashback_amount || 0,
          stan: '000123',
          date_time: new Date().toISOString(),
          expiry_date: '28/12',
          rrn: '123456789012',
          auth_code: '123456',
          terminal_id: '63450001',
          merchant_id: '450109003680',
          ecr_number: req.invoice_number,
          bank_id: 'BSFB',
          mcc: '5411',
          card_entry_mode: 'CONTACTLESS',
          aid: 'A0000002281010',
          tvr: '0000000000',
          tsi: '0000',
          cvr: '00',
          cryptogram: '1234ABCD'
        };
      }

      const res = await this.getWailsApp().GeideaPurchase(req);
      return res;
    } finally {
      this.isProcessingSubject.next(false);
    }
  }

  /**
   * Execute refund on terminal
   */
  public async refund(req: GeideaRefundRequest): Promise<GeideaTransactionResult> {
    this.isProcessingSubject.next(true);
    try {
      if (!this.isWails()) {
        return {
          success: true,
          response_code: '000',
          response_message_en: 'Refund Approved',
          response_message_ar: 'تمت الموافقة على الاسترجاع',
          card_number: req.masked_card_number || '****',
          card_scheme: 'mada',
          card_scheme_code: 'P1',
          amount: req.amount,
          cashback_amount: 0,
          stan: '000124',
          date_time: new Date().toISOString(),
          expiry_date: '',
          rrn: req.rrn,
          auth_code: '654321',
          terminal_id: '63450001',
          merchant_id: '450109003680',
          ecr_number: req.invoice_number,
          bank_id: 'BSFB',
          mcc: '5411',
          card_entry_mode: 'DIPPED',
          aid: '',
          tvr: '',
          tsi: '',
          cvr: '',
          cryptogram: ''
        };
      }
      return await this.getWailsApp().GeideaRefund(req);
    } finally {
      this.isProcessingSubject.next(false);
    }
  }

  /**
   * Cancel an in-progress transaction
   */
  public async cancel(): Promise<void> {
    if (this.isWails()) {
      await this.getWailsApp().GeideaCancel();
    }
  }

  /**
   * Retrieve last completed transaction from terminal
   */
  public async repeatLast(): Promise<GeideaTransactionResult> {
    if (!this.isWails()) {
      throw new Error('RepeatLast only supported on hardware');
    }
    return await this.getWailsApp().GeideaRepeatLast();
  }

  /**
   * Trigger End of Day reconciliation
   */
  public async reconcile(): Promise<GeideaReconciliationResult> {
    if (!this.isWails()) {
      throw new Error('Reconciliation only supported on hardware');
    }
    return await this.getWailsApp().GeideaReconcile();
  }

  /**
   * Print SAMA mada compliant bilingual receipt via ESC/POS thermal printer
   */
  public async printMadaReceipt(receiptData: any, printerConfig?: any): Promise<void> {
    if (!printerConfig) {
      const printerSettings = (() => {
        try { return JSON.parse(localStorage.getItem('printer_settings') ?? '{}'); } catch { return {}; }
      })();
      printerConfig = {
        mode: printerSettings?.mode ?? 'usb',
        printer_name: printerSettings?.printer_name ?? 'POS-Receipt',
        port: printerSettings?.port ?? 'COM1',
        baud_rate: printerSettings?.baud_rate ? parseInt(printerSettings.baud_rate, 10) : 9600,
        ip: printerSettings?.ip ?? '127.0.0.1',
        tcp_port: printerSettings?.tcp_port ?? '9100'
      };
    }

    if (this.isWails()) {
      await this.getWailsApp().PrintMadaReceipt(receiptData, printerConfig);
    } else {
      console.log('🖨️ [Browser Mock] Printed mada receipt:', receiptData);
    }
  }
}
