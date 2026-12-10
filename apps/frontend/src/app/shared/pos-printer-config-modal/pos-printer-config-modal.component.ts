import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AppCapabilitiesService } from '../../core/config/app-capabilities';
import { DeviceConfigService } from '../../core/services/device-config.service';
import {
  BluetoothPrinterDevice,
  MobilePrinterMode,
  NativePrinterService,
} from '../../core/services/native-printer.service';

type PosPrinterMode = 'lan' | 'bluetooth' | 'usb' | 'tcp' | 'serial';

const PRINTER_SETTINGS_KEY = 'printer_settings';

@Component({
  selector: 'app-pos-printer-config-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './pos-printer-config-modal.component.html',
})
export class PosPrinterConfigModalComponent {
  readonly capabilities = inject(AppCapabilitiesService);
  readonly nativePrinter = inject(NativePrinterService);
  private readonly deviceConfig = inject(DeviceConfigService);
  private readonly http = inject(HttpClient);

  readonly isMobile = this.capabilities.isMobile;
  readonly isOpen = this.nativePrinter.configModalOpen;

  mode: PosPrinterMode = this.isMobile ? 'lan' : 'usb';
  printerName = 'POS-Receipt';
  ip = '';
  tcpPort = 9100;
  serialPort = 'COM1';
  baudRate = 9600;
  paperWidthMm = 80;
  bluetoothAddress = '';
  bluetoothName = '';

  readonly scanning = signal(false);
  readonly testing = signal(false);
  readonly discoveredPrinters = signal<BluetoothPrinterDevice[]>([]);
  readonly statusMessage = signal<string | null>(null);
  readonly statusType = signal<'success' | 'error' | null>(null);

  constructor() {
    effect(() => {
      if (this.isOpen()) {
        this.loadSavedConfig();
      }
    });
  }

  private loadSavedConfig(): void {
    this.statusMessage.set(null);
    this.statusType.set(null);

    if (this.isMobile) {
      const cfg = this.nativePrinter.getConfig();
      this.mode = cfg.mode;
      this.ip = cfg.ip;
      this.tcpPort = cfg.tcp_port;
      this.paperWidthMm = cfg.paper_width_mm ?? 80;
      this.bluetoothAddress = cfg.bluetooth_address;
      this.bluetoothName = cfg.bluetooth_name;
      return;
    }

    let parsed: Record<string, any> = {};
    try {
      parsed = JSON.parse(localStorage.getItem(PRINTER_SETTINGS_KEY) ?? '{}');
    } catch {
      parsed = {};
    }

    const rawMode = String(parsed['mode'] ?? 'usb').toLowerCase();
    this.mode =
      rawMode === 'network' || rawMode === 'tcp' || rawMode === 'lan'
        ? 'tcp'
        : rawMode === 'serial'
          ? 'serial'
          : 'usb';
    this.printerName =
      typeof parsed['printer_name'] === 'string' && parsed['printer_name'].trim()
        ? parsed['printer_name'].trim()
        : 'POS-Receipt';
    const savedIp = parsed['network_ip'] ?? parsed['ip'];
    this.ip = typeof savedIp === 'string' ? savedIp.trim() : '';
    const parsedPort = Number(parsed['network_port'] ?? parsed['tcp_port']);
    this.tcpPort =
      Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535
        ? Math.trunc(parsedPort)
        : 9100;
    const savedSerial = parsed['serial_port'] ?? parsed['port'];
    this.serialPort =
      typeof savedSerial === 'string' && savedSerial.trim()
        ? savedSerial.trim()
        : 'COM1';
    const parsedBaud = Number(parsed['baud_rate']);
    this.baudRate =
      Number.isFinite(parsedBaud) && parsedBaud > 0 ? Math.trunc(parsedBaud) : 9600;
    this.paperWidthMm = Number(parsed['paper_width_mm']) === 58 ? 58 : 80;
  }

  selectMode(mode: PosPrinterMode): void {
    this.mode = mode;
    this.statusMessage.set(null);
    this.statusType.set(null);
  }

  close(): void {
    this.nativePrinter.closeConfigModal();
  }

  async save(): Promise<void> {
    if (this.isMobile) {
      const saved = this.nativePrinter.saveConfig({
        mode: (this.mode === 'bluetooth' ? 'bluetooth' : 'lan') as MobilePrinterMode,
        ip: this.ip,
        tcp_port: Number(this.tcpPort) || 9100,
        paper_width_mm: Number(this.paperWidthMm) === 58 ? 58 : 80,
        bluetooth_address: this.bluetoothAddress,
        bluetooth_name: this.bluetoothName,
      });
      this.ip = saved.ip;
      this.tcpPort = saved.tcp_port;
      await this.deviceConfig.save();
      this.statusType.set('success');
      this.statusMessage.set(`Saved: ${saved.printer_name}`);
      return;
    }

    const desktopCfg = this.buildDesktopConfig();
    try {
      let existing: Record<string, any> = {};
      try {
        existing = JSON.parse(localStorage.getItem(PRINTER_SETTINGS_KEY) ?? '{}');
      } catch {
        existing = {};
      }
      localStorage.setItem(
        PRINTER_SETTINGS_KEY,
        JSON.stringify({ ...existing, ...desktopCfg })
      );
    } catch {
      // Ignore storage quota errors
    }
    await this.deviceConfig.save();
    this.statusType.set('success');
    this.statusMessage.set(`Saved: ${this.desktopLabel(desktopCfg)}`);
  }

  async scanBluetooth(): Promise<void> {
    if (this.scanning()) return;
    this.scanning.set(true);
    this.statusMessage.set(null);
    this.statusType.set(null);

    try {
      const devices = await this.nativePrinter.listBluetoothPrinters();
      this.discoveredPrinters.set(devices);
      if (devices.length === 0) {
        this.statusType.set('error');
        this.statusMessage.set(
          'No Bluetooth printers found. Note: Bluetooth BLE requires a physical iPad/Android device (not Simulator).'
        );
      }
    } catch (err: any) {
      this.statusType.set('error');
      this.statusMessage.set(err?.message || 'Bluetooth scan failed.');
    } finally {
      this.scanning.set(false);
    }
  }

  selectBluetoothDevice(device: BluetoothPrinterDevice): void {
    this.bluetoothAddress = device.address;
    this.bluetoothName = device.name;
    this.statusType.set('success');
    this.statusMessage.set(`Selected ${device.name}`);
  }

  async sendTestReceipt(): Promise<void> {
    if (this.testing()) return;
    this.testing.set(true);
    this.statusMessage.set(null);
    this.statusType.set(null);

    try {
      if (this.isMobile) {
        const saved = this.nativePrinter.saveConfig({
          mode: (this.mode === 'bluetooth' ? 'bluetooth' : 'lan') as MobilePrinterMode,
          ip: this.ip,
          tcp_port: Number(this.tcpPort) || 9100,
          paper_width_mm: Number(this.paperWidthMm) === 58 ? 58 : 80,
          bluetooth_address: this.bluetoothAddress,
          bluetooth_name: this.bluetoothName,
        });
        await this.deviceConfig.save();
        await this.nativePrinter.printTestReceipt(saved);
        this.statusType.set('success');
        this.statusMessage.set(
          `Test receipt sent successfully to ${saved.printer_name}!`
        );
        return;
      }

      const desktopCfg = this.buildDesktopConfig();
      if (desktopCfg.mode === 'network' && !desktopCfg.network_ip) {
        throw new Error('Enter the LAN printer IP address before testing.');
      }
      if (desktopCfg.mode === 'usb' && !desktopCfg.printer_name) {
        throw new Error('Enter the OS USB printer queue name before testing.');
      }
      await this.save();

      const { orgId, storeId } = this.resolveDesktopOrgAndStore();
      await firstValueFrom(
        this.http.post('http://localhost:8080/api/print/receipt', {
          org_id: orgId,
          printer: {
            mode: desktopCfg.mode,
            printer_name: desktopCfg.printer_name,
            serial_port: desktopCfg.serial_port,
            network_ip: desktopCfg.network_ip,
            network_port: desktopCfg.network_port,
          },
          receipt: {
            type: 'SALE',
            store_id: storeId,
            receipt_number: `TEST-${Date.now().toString().slice(-6)}`,
            cashier: 'Test Cashier',
            terminal: 'Desktop POS',
            items: [
              { name: 'Test Item 1', qty: 1, price: 10.0 },
              { name: 'Thermal Print Check', qty: 2, price: 5.0 },
            ],
            subtotal: 20.0,
            discount: 0,
            tax: 3.0,
            total: 23.0,
            paid: 23.0,
            payment_method: 'CASH',
            currency: 'SAR',
          },
        })
      );
      this.statusType.set('success');
      this.statusMessage.set(
        `Test receipt sent successfully to ${this.desktopLabel(desktopCfg)}!`
      );
    } catch (err: any) {
      const detail =
        err?.error?.message || err?.message || 'Failed to send test receipt.';
      this.statusType.set('error');
      this.statusMessage.set(`Print failed: ${detail}`);
    } finally {
      this.testing.set(false);
    }
  }

  private buildDesktopConfig() {
    const mode =
      this.mode === 'tcp' || this.mode === 'lan'
        ? 'network'
        : this.mode === 'serial'
          ? 'serial'
          : 'usb';
    const ip = (this.ip || '').trim();
    const portStr = String(Number(this.tcpPort) || 9100);
    const serial = (this.serialPort || 'COM1').trim();
    return {
      mode,
      printer_name: (this.printerName || 'POS-Receipt').trim(),
      network_ip: ip,
      network_port: portStr,
      serial_port: serial,
      // Legacy aliases kept for Geidea / existing readers
      ip,
      tcp_port: portStr,
      port: serial,
      baud_rate: Number(this.baudRate) || 9600,
      paper_width_mm: Number(this.paperWidthMm) === 58 ? 58 : 80,
    };
  }

  private resolveDesktopOrgAndStore(): { orgId: number; storeId: number } {
    let storeData: Record<string, any> = {};
    let decoded: Record<string, any> = {};
    try {
      storeData = JSON.parse(localStorage.getItem('store_data') || '{}') || {};
    } catch {
      storeData = {};
    }
    try {
      decoded = JSON.parse(localStorage.getItem('decoded') || '{}') || {};
    } catch {
      decoded = {};
    }
    const storeId =
      Number(localStorage.getItem('store_id') || storeData['id'] || 0) || 0;
    const orgId =
      Number(
        storeData['organization_id'] ||
          decoded['organization_id'] ||
          localStorage.getItem('organization_id') ||
          1
      ) || 1;
    return { orgId, storeId };
  }

  private desktopLabel(cfg: ReturnType<PosPrinterConfigModalComponent['buildDesktopConfig']>): string {
    if (cfg.mode === 'network') return `LAN ${cfg.network_ip}:${cfg.network_port}`;
    if (cfg.mode === 'serial') return `Serial ${cfg.serial_port} (${cfg.baud_rate})`;
    return `USB ${cfg.printer_name}`;
  }
}
