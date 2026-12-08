import { Injectable } from '@angular/core';

interface BarcodeScanItem {
  rawValue?: string;
  displayValue?: string;
}

interface BarcodeScannerPluginInterface {
  isSupported?: () => Promise<{ supported?: boolean }>;
  checkPermissions?: () => Promise<{ camera?: string }>;
  requestPermissions?: () => Promise<{ camera?: string }>;
  scan?: (options?: { formats?: string[] }) => Promise<{ barcodes?: BarcodeScanItem[] }>;
}

interface CapacitorScannerGlobal {
  Plugins?: {
    BarcodeScanner?: BarcodeScannerPluginInterface;
  };
}

@Injectable({ providedIn: 'root' })
export class NativeScannerService {
  async isSupported(): Promise<boolean> {
    const plugin = this.getScannerPlugin();
    if (!plugin || typeof plugin.scan !== 'function') {
      return false;
    }

    if (typeof plugin.isSupported === 'function') {
      try {
        const result = await plugin.isSupported();
        return Boolean(result?.supported);
      } catch {
        return false;
      }
    }

    return true;
  }

  async scanSingleBarcode(): Promise<string | null> {
    const plugin = this.getScannerPlugin();
    if (!plugin || typeof plugin.scan !== 'function') {
      // Clean browser development fallback when Capacitor MLKit plugin is absent
      return null;
    }

    const supported = await this.isSupported();
    if (!supported) {
      return null;
    }

    const granted = await this.ensureCameraPermission(plugin);
    if (!granted) {
      return null;
    }

    try {
      const result = await plugin.scan();
      const barcodes = result?.barcodes ?? [];
      for (const item of barcodes) {
        const value = (item?.rawValue ?? item?.displayValue ?? '').trim();
        if (value) {
          return value;
        }
      }
      return null;
    } catch {
      // User cancelled or scanner closed
      return null;
    }
  }

  private async ensureCameraPermission(plugin: BarcodeScannerPluginInterface): Promise<boolean> {
    try {
      if (typeof plugin.checkPermissions === 'function') {
        const status = await plugin.checkPermissions();
        if (status?.camera === 'granted' || status?.camera === 'limited') {
          return true;
        }
      }
      if (typeof plugin.requestPermissions === 'function') {
        const requested = await plugin.requestPermissions();
        return requested?.camera === 'granted' || requested?.camera === 'limited';
      }
      return true;
    } catch {
      return false;
    }
  }

  private getScannerPlugin(): BarcodeScannerPluginInterface | null {
    if (typeof window === 'undefined') {
      return null;
    }
    const capacitor = (window as Window & { Capacitor?: CapacitorScannerGlobal }).Capacitor;
    return capacitor?.Plugins?.BarcodeScanner ?? null;
  }
}
