import { Injectable, NgZone, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { DeviceConfigService } from './device-config.service';

export interface TerminalStatusEvent {
  code: number;
  hex_code: string;
  message_en: string;
  message_ar: string;
}

export interface GeideaTerminalConfig {
  enabled?: boolean;
  mode: 'network' | 'serial';
  ip?: string;
  port?: string;
  serial_port?: string;
  baud_rate?: number;
  timeout_seconds?: number;
  terminal_id?: string;
  merchant_id?: string;
}

export interface GeideaConnectionCheckResult {
  ok: boolean;
  message: string;
  terminal_id?: string;
  merchant_id?: string;
  merchant_info?: string;
}

export interface GeideaSerialPortInfo {
  port: string;
  device_name?: string;
  label: string;
  is_usb: boolean;
}

export interface GeideaAutoDetectAttempt {
  port: string;
  baud_rate: number;
  error?: string;
}

export interface GeideaAutoDetectResult {
  found: boolean;
  serial_port?: string;
  baud_rate?: number;
  terminal_id?: string;
  merchant_id?: string;
  merchant_info?: string;
  message: string;
  ports_scanned?: GeideaSerialPortInfo[];
  attempts?: GeideaAutoDetectAttempt[];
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

const DEFAULT_CONFIG: GeideaTerminalConfig = {
  enabled: true,
  mode: 'network',
  ip: '192.168.1.50',
  port: '80',
  serial_port: 'COM1',
  baud_rate: 38400,
  timeout_seconds: 120
};

@Injectable({
  providedIn: 'root'
})
export class GeideaPaymentService {
  private readonly deviceConfig = inject(DeviceConfigService);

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
      throw new Error('Geidea hardware is only available in the Nembus POS desktop app.');
    }
    return app;
  }

  public isWails(): boolean {
    return !!((window as any).go?.main?.App);
  }

  /** Whether Geidea EFT is enabled on this device (persisted in geidea_settings). */
  public isEnabled(): boolean {
    try {
      const raw = localStorage.getItem('geidea_settings');
      if (!raw) {
        return true;
      }
      const parsed = JSON.parse(raw);
      return parsed.enabled !== false;
    } catch {
      return true;
    }
  }

  public getSettings(): GeideaTerminalConfig {
    try {
      const raw = localStorage.getItem('geidea_settings');
      if (raw) {
        const parsed = JSON.parse(raw) as GeideaTerminalConfig;
        if (parsed.enabled === false) {
          return { ...DEFAULT_CONFIG, enabled: false };
        }
        return { ...DEFAULT_CONFIG, ...parsed, enabled: true };
      }
    } catch {}
    return { ...DEFAULT_CONFIG };
  }

  public async saveSettings(cfg: GeideaTerminalConfig): Promise<void> {
    const payload: GeideaTerminalConfig = { ...cfg, enabled: true };
    localStorage.setItem('geidea_settings', JSON.stringify(payload));
    await this.configure(payload);
    await this.deviceConfig.save();
  }

  /** Persist Geidea as disabled without applying hardware configuration. */
  public async saveDisabled(): Promise<void> {
    localStorage.setItem('geidea_settings', JSON.stringify({ enabled: false }));
    if (this.isWails()) {
      await this.getWailsApp().GeideaConfigure({ enabled: false, mode: 'network' });
    }
    await this.deviceConfig.save();
  }

  public async configure(cfg: GeideaTerminalConfig): Promise<string> {
    localStorage.setItem('geidea_settings', JSON.stringify(cfg));
    if (!this.isWails()) {
      throw new Error('Geidea hardware configuration requires the Nembus POS desktop app (Wails).');
    }
    let result: string;
    if (cfg.enabled === false) {
      result = await this.getWailsApp().GeideaConfigure({ enabled: false, mode: cfg.mode || 'network' });
    } else {
      result = await this.getWailsApp().GeideaConfigure(cfg);
    }
    await this.deviceConfig.save();
    return result;
  }

  /**
   * Test physical connection; throws with the underlying Go/Wails error message on failure.
   */
  public async testConnection(): Promise<GeideaConnectionCheckResult> {
    if (!this.isWails()) {
      throw new Error('Geidea terminal connection tests require the Nembus POS desktop app (Wails).');
    }
    if (!this.isEnabled()) {
      throw new Error('Geidea payments are disabled on this device.');
    }
    const res: GeideaConnectionCheckResult = await this.getWailsApp().GeideaCheckStatus();
    if (!res?.ok) {
      throw new Error(res?.message || 'Terminal did not respond to check status');
    }
    return res;
  }

  /**
   * Lists active Windows COM/USB serial ports (USB-CDC ports prioritized first).
   */
  public async listSerialPorts(): Promise<GeideaSerialPortInfo[]> {
    if (!this.isWails()) {
      return [];
    }
    const app = this.getWailsApp();
    if (typeof app.GeideaListSerialPorts !== 'function') {
      return [];
    }
    const ports = await app.GeideaListSerialPorts();
    return Array.isArray(ports) ? ports : [];
  }

  /**
   * Automatically scans active USB/Serial COM ports and standard baud rates,
   * configures and persists the detected Geidea terminal if found.
   */
  public async autoDetectSerial(): Promise<GeideaAutoDetectResult> {
    if (!this.isWails()) {
      throw new Error('Geidea USB auto-detection requires the Nembus POS desktop app (Wails).');
    }
    const app = this.getWailsApp();
    if (typeof app.GeideaAutoDetect !== 'function') {
      throw new Error('Auto-detection is not available in this POS client build.');
    }
    const res: GeideaAutoDetectResult = await app.GeideaAutoDetect();
    if (res?.found && res.serial_port) {
      const updated: GeideaTerminalConfig = {
        ...this.getSettings(),
        enabled: true,
        mode: 'serial',
        serial_port: res.serial_port,
        baud_rate: res.baud_rate || 38400,
        terminal_id: res.terminal_id || this.getSettings().terminal_id,
        merchant_id: res.merchant_id || this.getSettings().merchant_id
      };
      localStorage.setItem('geidea_settings', JSON.stringify(updated));
      await this.deviceConfig.save();
    }
    return res;
  }

  public async purchase(req: GeideaPurchaseRequest): Promise<GeideaTransactionResult> {
    this.statusSubject.next(null);
    this.isProcessingSubject.next(true);

    try {
      if (!this.isWails()) {
        throw new Error('Card payments on the physical terminal require the Nembus POS desktop app (Wails).');
      }
      if (!this.isEnabled()) {
        throw new Error('Geidea payments are disabled on this device.');
      }

      const res = await this.getWailsApp().GeideaPurchase(req);
      return res;
    } finally {
      this.isProcessingSubject.next(false);
    }
  }

  public async refund(req: GeideaRefundRequest): Promise<GeideaTransactionResult> {
    this.isProcessingSubject.next(true);
    try {
      if (!this.isWails()) {
        throw new Error('Card refunds on the physical terminal require the Nembus POS desktop app (Wails).');
      }
      if (!this.isEnabled()) {
        throw new Error('Geidea payments are disabled on this device.');
      }
      return await this.getWailsApp().GeideaRefund(req);
    } finally {
      this.isProcessingSubject.next(false);
    }
  }

  public async cancel(): Promise<void> {
    if (this.isWails()) {
      await this.getWailsApp().GeideaCancel();
    }
  }

  public async repeatLast(): Promise<GeideaTransactionResult> {
    if (!this.isWails()) {
      throw new Error('RepeatLast only supported on hardware');
    }
    return await this.getWailsApp().GeideaRepeatLast();
  }

  public async reconcile(): Promise<GeideaReconciliationResult> {
    if (!this.isWails()) {
      throw new Error('Reconciliation only supported on hardware');
    }
    return await this.getWailsApp().GeideaReconcile();
  }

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
