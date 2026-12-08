import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface BluetoothPrinterDevice {
  name: string;
  address: string;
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

@Injectable({ providedIn: 'root' })
export class NativePrinterService {
  private readonly http = inject(HttpClient);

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
