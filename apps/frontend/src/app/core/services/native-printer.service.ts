import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface BluetoothPrinterDevice {
  name: string;
  address: string;
}

export type MobilePrinterMode = 'lan' | 'bluetooth';

export interface MobilePrinterConfig {
  mode: MobilePrinterMode;
  ip: string;
  tcp_port: number;
  bluetooth_address: string;
  bluetooth_name: string;
  printer_name?: string;
  paper_width_mm?: number;
}

export interface LanPrintPayload {
  host: string;
  port?: number;
  receipt: unknown;
}

interface EscPosResponse {
  escpos_base64?: string;
  escposBase64?: string;
  data?: {
    escpos_base64?: string;
    escposBase64?: string;
  };
}

export interface NembusHardwarePluginInterface {
  listPrinters(): Promise<{ printers?: BluetoothPrinterDevice[] } | BluetoothPrinterDevice[]>;
  printBluetoothEscPos(options: {
    deviceAddress: string;
    base64Data: string;
  }): Promise<{ printed?: boolean } | void>;
}

interface CapacitorHardwareGlobal {
  Plugins?: {
    NembusHardware?: NembusHardwarePluginInterface;
  };
}

const DEFAULT_LAN_PRINTER_PORT = 9100;
const PRINTER_SETTINGS_STORAGE_KEY = 'printer_settings';

@Injectable({ providedIn: 'root' })
export class NativePrinterService {
  private readonly http = inject(HttpClient);
  readonly configModalOpen = signal<boolean>(false);

  openConfigModal(): void {
    this.configModalOpen.set(true);
  }

  closeConfigModal(): void {
    this.configModalOpen.set(false);
  }

  getConfig(): MobilePrinterConfig {
    let parsed: Record<string, unknown> = {};
    try {
      const raw = localStorage.getItem(PRINTER_SETTINGS_STORAGE_KEY);
      if (raw) {
        parsed = JSON.parse(raw) as Record<string, unknown>;
      }
    } catch {
      parsed = {};
    }

    const mode: MobilePrinterMode =
      parsed['mode'] === 'bluetooth' ? 'bluetooth' : 'lan';
    const ip = typeof parsed['ip'] === 'string' ? parsed['ip'].trim() : '';
    const parsedPort = Number(parsed['tcp_port']);
    const tcp_port =
      Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535
        ? Math.trunc(parsedPort)
        : DEFAULT_LAN_PRINTER_PORT;
    const bluetooth_address =
      typeof parsed['bluetooth_address'] === 'string'
        ? parsed['bluetooth_address'].trim()
        : '';
    const bluetooth_name =
      typeof parsed['bluetooth_name'] === 'string'
        ? parsed['bluetooth_name'].trim()
        : '';
    const paperWidthRaw = Number(parsed['paper_width_mm']);
    const paper_width_mm = paperWidthRaw === 58 ? 58 : 80;

    return {
      mode,
      ip,
      tcp_port,
      bluetooth_address,
      bluetooth_name,
      paper_width_mm,
      printer_name: this.buildPrinterLabel({
        mode,
        ip,
        tcp_port,
        bluetooth_address,
        bluetooth_name,
      }),
    };
  }

  saveConfig(partial: Partial<MobilePrinterConfig>): MobilePrinterConfig {
    let existing: Record<string, unknown> = {};
    try {
      const raw = localStorage.getItem(PRINTER_SETTINGS_STORAGE_KEY);
      if (raw) {
        existing = JSON.parse(raw) as Record<string, unknown>;
      }
    } catch {
      existing = {};
    }

    const current = this.getConfig();
    const next: MobilePrinterConfig = {
      mode: partial.mode === 'bluetooth' ? 'bluetooth' : partial.mode === 'lan' ? 'lan' : current.mode,
      ip: partial.ip !== undefined ? partial.ip.trim() : current.ip,
      tcp_port:
        partial.tcp_port !== undefined &&
        Number.isFinite(Number(partial.tcp_port)) &&
        Number(partial.tcp_port) > 0 &&
        Number(partial.tcp_port) <= 65535
          ? Math.trunc(Number(partial.tcp_port))
          : current.tcp_port,
      bluetooth_address:
        partial.bluetooth_address !== undefined
          ? partial.bluetooth_address.trim()
          : current.bluetooth_address,
      bluetooth_name:
        partial.bluetooth_name !== undefined
          ? partial.bluetooth_name.trim()
          : current.bluetooth_name,
      paper_width_mm:
        partial.paper_width_mm === 58 || partial.paper_width_mm === 80
          ? partial.paper_width_mm
          : current.paper_width_mm ?? 80,
    };
    next.printer_name = this.buildPrinterLabel(next);

    try {
      localStorage.setItem(
        PRINTER_SETTINGS_STORAGE_KEY,
        JSON.stringify({ ...existing, ...next })
      );
    } catch {
      // Ignore storage quota errors
    }
    return next;
  }

  isConfigured(config: MobilePrinterConfig = this.getConfig()): boolean {
    if (config.mode === 'bluetooth') {
      return config.bluetooth_address.trim().length > 0;
    }
    return config.ip.trim().length > 0;
  }

  async printWithConfig(
    receipt: unknown,
    override?: Partial<MobilePrinterConfig>
  ): Promise<void> {
    const base = this.getConfig();
    const cfg: MobilePrinterConfig = {
      ...base,
      ...(override ?? {}),
    };

    const receiptObj =
      receipt && typeof receipt === 'object'
        ? {
            paper_width_mm: cfg.paper_width_mm ?? 80,
            ...(receipt as Record<string, unknown>),
          }
        : receipt;

    if (cfg.mode === 'bluetooth') {
      if (!cfg.bluetooth_address.trim()) {
        throw new Error(
          'Bluetooth printer is not configured. Open Printer Settings to scan and select a printer.'
        );
      }
      await this.printBluetooth(cfg.bluetooth_address, receiptObj);
      return;
    }

    if (!cfg.ip.trim()) {
      throw new Error(
        'LAN printer IP is not configured. Open Printer Settings to enter your printer IP and port.'
      );
    }
    await this.printLan({
      host: cfg.ip,
      port: cfg.tcp_port,
      receipt: receiptObj,
    });
  }

  async printTestReceipt(
    override?: Partial<MobilePrinterConfig>
  ): Promise<void> {
    const now = new Date().toISOString();
    const testReceipt = {
      type: 'SALE',
      store_name: 'Nembus Mobile POS',
      store_address: 'Printer Connection Test',
      vat_number: '300000000000003',
      receipt_number: `TEST-${Date.now().toString().slice(-6)}`,
      timestamp: now,
      cashier: 'Test Cashier',
      terminal: 'iPad POS',
      items: [
        { name: 'Test Item 1', quantity: 1, unit_price: 10.0 },
        { name: 'Thermal Print Check', quantity: 2, unit_price: 5.0 },
      ],
      subtotal: 20.0,
      discount: 0,
      tax: 3.0,
      tax_rate: 15,
      total: 23.0,
      paid: 23.0,
      payment_method: 'CASH',
      currency: 'SAR',
      footer_lines: [
        'Printer configured successfully!',
        'Nembus POS Mobile Thermal Test',
      ],
    };
    await this.printWithConfig(testReceipt, override);
  }

  private buildPrinterLabel(cfg: Pick<MobilePrinterConfig, 'mode' | 'ip' | 'tcp_port' | 'bluetooth_address' | 'bluetooth_name'>): string {
    if (cfg.mode === 'bluetooth') {
      return cfg.bluetooth_name || cfg.bluetooth_address || 'Bluetooth Printer (Not Set)';
    }
    return cfg.ip ? `LAN ${cfg.ip}:${cfg.tcp_port}` : 'LAN Printer (Not Set)';
  }

  isBluetoothSupported(): boolean {
    const plugin = this.getHardwarePlugin();
    return Boolean(plugin && typeof plugin.printBluetoothEscPos === 'function');
  }

  async printLan(payload: LanPrintPayload): Promise<void> {
    const host = (payload.host || '').trim();
    if (!host) {
      throw new Error('LAN printer host is required.');
    }

    const port =
      typeof payload.port === 'number' && payload.port > 0 && payload.port <= 65535
        ? Math.trunc(payload.port)
        : DEFAULT_LAN_PRINTER_PORT;

    await firstValueFrom(
      this.http.post('/api/mobile/print/lan', {
        host,
        port,
        receipt: payload.receipt,
      })
    );
  }

  async printBluetooth(deviceAddress: string, receipt: unknown): Promise<void> {
    const address = (deviceAddress || '').trim();
    if (!address) {
      throw new Error('Bluetooth printer deviceAddress is required.');
    }

    const plugin = this.getHardwarePlugin();
    if (!plugin || typeof plugin.printBluetoothEscPos !== 'function') {
      throw new Error('Native Bluetooth printer plugin (NembusHardware) is not available.');
    }

    const response = await firstValueFrom(
      this.http.post<EscPosResponse>('/api/mobile/print/escpos', { receipt })
    );
    const base64Data = this.extractEscPosBase64(response);
    if (!base64Data) {
      throw new Error('ESC/POS encoder did not return escpos_base64 data.');
    }

    await plugin.printBluetoothEscPos({
      deviceAddress: address,
      base64Data,
    });
  }

  async listBluetoothPrinters(): Promise<BluetoothPrinterDevice[]> {
    const plugin = this.getHardwarePlugin();
    if (!plugin || typeof plugin.listPrinters !== 'function') {
      return [];
    }

    const result = await plugin.listPrinters();
    const list = Array.isArray(result) ? result : result?.printers ?? [];
    return list
      .filter(
        (item): item is BluetoothPrinterDevice =>
          Boolean(item && typeof item.address === 'string' && item.address.trim().length > 0)
      )
      .map((item) => ({
        name: (item.name || item.address).trim(),
        address: item.address.trim(),
      }));
  }

  private extractEscPosBase64(response: EscPosResponse | null | undefined): string {
    const raw =
      response?.escpos_base64 ??
      response?.escposBase64 ??
      response?.data?.escpos_base64 ??
      response?.data?.escposBase64 ??
      '';
    return typeof raw === 'string' ? raw.trim() : '';
  }

  private getHardwarePlugin(): NembusHardwarePluginInterface | null {
    if (typeof window === 'undefined') {
      return null;
    }
    const capacitor = (window as Window & { Capacitor?: CapacitorHardwareGlobal }).Capacitor;
    return capacitor?.Plugins?.NembusHardware ?? null;
  }
}
