import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AppCapabilitiesService } from '../../core/config/app-capabilities';
import { DeviceConfigService } from '../../core/services/device-config.service';
import {
  BluetoothPrinterDevice,
  MobilePrinterMode,
  NativePrinterService,
} from '../../core/services/native-printer.service';

export type PosPrinterMode = 'lan' | 'bluetooth' | 'usb' | 'tcp' | 'serial';

export interface DiscoveredDesktopPrinter {
  name: string;
  port: string;
  driver: string;
  transport: string;
  status: string;
  status_detail?: string;
  jobs_queued: number;
  is_default: boolean;
  is_thermal: boolean;
  is_online: boolean;
  is_virtual: boolean;
}

export interface DiscoveredSerialPort {
  port: string;
  description?: string;
}

export interface PrinterSetupSummary {
  configured: boolean;
  verified: boolean;
  label: string;
}

interface DesktopDiscoveryPayload {
  platform: string;
  supported: boolean;
  printers: DiscoveredDesktopPrinter[];
  serial_ports: DiscoveredSerialPort[];
  local_ips: string[];
}

interface ConnectionCheckPayload {
  ok: boolean;
  mode: string;
  target: string;
  status: string;
  message: string;
  port?: string;
  driver?: string;
  jobs_queued?: number;
  latency_ms?: number;
}

const PRINTER_SETTINGS_KEY = 'printer_settings';
const LOCAL_PRINT_API = 'http://localhost:8080/api/print';

@Component({
  selector: 'app-pos-printer-setup-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './pos-printer-setup-panel.component.html',
})
export class PosPrinterSetupPanelComponent implements OnInit {
  readonly capabilities = inject(AppCapabilitiesService);
  readonly nativePrinter = inject(NativePrinterService);
  private readonly deviceConfig = inject(DeviceConfigService);
  private readonly http = inject(HttpClient);

  /** When true, hides the standalone Save button (parent wizard saves on Complete). */
  @Input() embedded = false;
  /** Optional overrides used during onboarding before store_data is saved to localStorage. */
  @Input() orgId: number | null | undefined = null;
  @Input() storeId: number | null | undefined = null;

  @Output() statusChange = new EventEmitter<PrinterSetupSummary>();

  readonly isMobile = this.capabilities.isMobile;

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
  readonly checking = signal(false);
  readonly testing = signal(false);
  readonly showVirtualPrinters = signal(false);
  readonly discoverySupported = signal(true);
  readonly discoveredPrinters = signal<BluetoothPrinterDevice[]>([]);
  readonly discoveredDesktopPrinters = signal<DiscoveredDesktopPrinter[]>([]);
  readonly discoveredSerialPorts = signal<DiscoveredSerialPort[]>([]);
  readonly localIPs = signal<string[]>([]);
  readonly statusMessage = signal<string | null>(null);
  readonly statusType = signal<'success' | 'warning' | 'error' | null>(null);
  private verified = false;

  readonly visibleDesktopPrinters = computed(() => {
    const all = this.discoveredDesktopPrinters();
    if (this.showVirtualPrinters()) {
      return all;
    }
    const physical = all.filter((p) => !p.is_virtual);
    return physical.length > 0 ? physical : all;
  });

  readonly virtualPrinterCount = computed(
    () => this.discoveredDesktopPrinters().filter((p) => p.is_virtual).length
  );

  ngOnInit(): void {
    this.reload();
  }

  /** Reloads saved settings and triggers auto-discovery on desktop. */
  reload(): void {
    this.loadSavedConfig();
    this.emitSummary();
    if (!this.isMobile) {
      void this.scanDesktopPrinters(true);
    }
  }

  get selectedDesktopPrinter(): DiscoveredDesktopPrinter | undefined {
    const target = (this.printerName || '').trim().toLowerCase();
    if (!target) return undefined;
    return this.discoveredDesktopPrinters().find(
      (p) => p.name.trim().toLowerCase() === target
    );
  }

  get isSelfIpEntered(): boolean {
    const trimmed = (this.ip || '').trim().toLowerCase();
    if (!trimmed) return false;
    if (trimmed === 'localhost' || trimmed === '127.0.0.1' || trimmed === '::1') {
      return true;
    }
    return this.localIPs().some((localIp) => localIp.toLowerCase() === trimmed);
  }

  get primaryLocalIp(): string | null {
    const ips = this.localIPs();
    return ips.length > 0 ? ips[0] : null;
  }

  get localSubnetHint(): string | null {
    const ip = this.primaryLocalIp;
    if (!ip) return null;
    const parts = ip.split('.');
    if (parts.length !== 4) return null;
    return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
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
    this.verified = false;
    this.statusMessage.set(null);
    this.statusType.set(null);
    this.emitSummary();
  }

  toggleVirtualPrinters(): void {
    this.showVirtualPrinters.update((v) => !v);
  }

  async scanDesktopPrinters(silent = false): Promise<void> {
    if (this.isMobile || this.scanning()) return;
    this.scanning.set(true);
    if (!silent) {
      this.statusMessage.set(null);
      this.statusType.set(null);
    }

    try {
      const resp = await firstValueFrom(
        this.http.get<{ data?: DesktopDiscoveryPayload }>(`${LOCAL_PRINT_API}/discover`)
      );
      const data = resp?.data;
      if (!data) {
        return;
      }

      this.discoverySupported.set(Boolean(data.supported));
      const printers = Array.isArray(data.printers) ? data.printers : [];
      const serialPorts = Array.isArray(data.serial_ports) ? data.serial_ports : [];
      const ips = Array.isArray(data.local_ips) ? data.local_ips : [];

      this.discoveredDesktopPrinters.set(printers);
      this.discoveredSerialPorts.set(serialPorts);
      this.localIPs.set(ips);

      // Auto-select the best online USB/thermal printer if current name isn't installed on this PC
      const currentName = (this.printerName || '').trim().toLowerCase();
      const currentExists = printers.some((p) => p.name.trim().toLowerCase() === currentName);
      if (!currentExists) {
        const recommended =
          printers.find((p) => !p.is_virtual && p.is_online && p.is_thermal) ??
          printers.find((p) => !p.is_virtual && p.is_online && p.transport === 'usb') ??
          printers.find((p) => !p.is_virtual && p.is_online);
        if (recommended) {
          this.printerName = recommended.name;
          this.emitSummary();
        }
      }

      // Auto-pick first discovered COM port if current serial port is not present
      if (serialPorts.length > 0) {
        const currentPort = (this.serialPort || '').trim().toUpperCase();
        const portExists = serialPorts.some((p) => p.port.trim().toUpperCase() === currentPort);
        if (!portExists) {
          this.serialPort = serialPorts[0].port;
          this.emitSummary();
        }
      }

      if (!silent) {
        const physicalCount = printers.filter((p) => !p.is_virtual).length;
        if (!data.supported) {
          this.statusType.set('warning');
          this.statusMessage.set(
            'USB/Serial auto-discovery is available on Windows POS terminals.'
          );
        } else if (physicalCount === 0) {
          this.statusType.set('warning');
          this.statusMessage.set(
            'No physical Windows printers found. Connect the USB printer and verify it appears in Windows Devices and Printers.'
          );
        } else {
          this.statusType.set('success');
          this.statusMessage.set(
            `Found ${physicalCount} printer(s) and ${serialPorts.length} COM port(s).`
          );
        }
      }
    } catch (err: any) {
      if (!silent) {
        this.statusType.set('error');
        this.statusMessage.set(
          err?.error?.message || err?.message || 'Unable to scan local printers at localhost:8080.'
        );
      }
    } finally {
      this.scanning.set(false);
    }
  }

  selectDesktopPrinter(printer: DiscoveredDesktopPrinter): void {
    this.printerName = printer.name;
    this.verified = false;
    if (!printer.is_online) {
      this.statusType.set('warning');
      this.statusMessage.set(
        `Selected ${printer.name} (${printer.port}), but Windows reports it as ${printer.status}: ${printer.status_detail || 'check printer connection'}.`
      );
    } else if (printer.jobs_queued > 0) {
      this.statusType.set('warning');
      this.statusMessage.set(
        `Selected ${printer.name} (${printer.port}). Note: ${printer.jobs_queued} job(s) are currently waiting in the Windows queue.`
      );
    } else {
      this.statusType.set('success');
      this.statusMessage.set(`Selected ${printer.name} (${printer.port || printer.transport})`);
    }
    this.emitSummary();
  }

  selectSerialPort(port: DiscoveredSerialPort): void {
    this.serialPort = port.port;
    this.verified = false;
    this.statusType.set('success');
    this.statusMessage.set(`Selected serial port ${port.port}`);
    this.emitSummary();
  }

  async checkConnection(): Promise<void> {
    if (this.isMobile || this.checking()) return;

    const desktopCfg = this.buildDesktopConfig();
    if (desktopCfg.mode === 'network' && !desktopCfg.network_ip) {
      this.statusType.set('error');
      this.statusMessage.set('Enter the LAN printer IP address before checking.');
      return;
    }
    if (desktopCfg.mode === 'usb' && !desktopCfg.printer_name) {
      this.statusType.set('error');
      this.statusMessage.set('Select or enter the OS USB printer queue name before checking.');
      return;
    }

    this.checking.set(true);
    this.statusMessage.set(null);
    this.statusType.set(null);

    try {
      const resp = await firstValueFrom(
        this.http.post<{ message?: string; data?: ConnectionCheckPayload }>(
          `${LOCAL_PRINT_API}/test-connection`,
          {
            mode: desktopCfg.mode,
            printer_name: desktopCfg.printer_name,
            serial_port: desktopCfg.serial_port,
            baud_rate: desktopCfg.baud_rate,
            network_ip: desktopCfg.network_ip,
            network_port: desktopCfg.network_port,
          }
        )
      );
      const data = resp?.data;
      const msg = data?.message || resp?.message || 'Printer connection verified.';
      this.verified = true;
      if (data && (data.jobs_queued ?? 0) > 0) {
        this.statusType.set('warning');
      } else {
        this.statusType.set('success');
      }
      this.statusMessage.set(msg);
      this.emitSummary();
      if (desktopCfg.mode === 'usb') {
        void this.scanDesktopPrinters(true);
      }
    } catch (err: any) {
      this.verified = false;
      const detail =
        err?.error?.message || err?.message || 'Connection check failed.';
      this.statusType.set('error');
      this.statusMessage.set(detail);
      this.emitSummary();
    } finally {
      this.checking.set(false);
    }
  }

  async save(persistToDeviceConfig = true): Promise<boolean> {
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
      if (persistToDeviceConfig) {
        await this.deviceConfig.save();
      }
      this.statusType.set('success');
      this.statusMessage.set(`Saved: ${saved.printer_name}`);
      this.emitSummary();
      return true;
    }

    if ((this.mode === 'tcp' || this.mode === 'lan') && this.isSelfIpEntered) {
      this.statusType.set('error');
      this.statusMessage.set(
        `${this.ip.trim()} is this POS computer's own IP address, not the printer's IP.`
      );
      return false;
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
    if (persistToDeviceConfig) {
      await this.deviceConfig.save();
    }
    this.statusType.set('success');
    this.statusMessage.set(`Saved: ${this.desktopLabel(desktopCfg)}`);
    this.emitSummary();
    return true;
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
    this.verified = false;
    this.statusType.set('success');
    this.statusMessage.set(`Selected ${device.name}`);
    this.emitSummary();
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
        if (!this.embedded) {
          await this.deviceConfig.save();
        }
        await this.nativePrinter.printTestReceipt(saved);
        this.verified = true;
        this.statusType.set('success');
        this.statusMessage.set(
          `Test receipt sent successfully to ${saved.printer_name}!`
        );
        this.emitSummary();
        return;
      }

      const desktopCfg = this.buildDesktopConfig();
      if (desktopCfg.mode === 'network' && !desktopCfg.network_ip) {
        throw new Error('Enter the LAN printer IP address before testing.');
      }
      if (desktopCfg.mode === 'network' && this.isSelfIpEntered) {
        throw new Error(
          `${desktopCfg.network_ip} is this POS computer's own IP address, not the printer's IP.`
        );
      }
      if (desktopCfg.mode === 'usb' && !desktopCfg.printer_name) {
        throw new Error('Enter the OS USB printer queue name before testing.');
      }
      const savedOk = await this.save(!this.embedded);
      if (!savedOk) {
        return;
      }

      const { orgId, storeId } = this.resolveDesktopOrgAndStore();
      await firstValueFrom(
        this.http.post(`${LOCAL_PRINT_API}/receipt`, {
          org_id: orgId,
          printer: {
            mode: desktopCfg.mode,
            printer_name: desktopCfg.printer_name,
            serial_port: desktopCfg.serial_port,
            baud_rate: desktopCfg.baud_rate,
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
      this.verified = true;
      this.statusType.set('success');
      this.statusMessage.set(
        `Test receipt sent successfully to ${this.desktopLabel(desktopCfg)}!`
      );
      this.emitSummary();
      if (desktopCfg.mode === 'usb') {
        void this.scanDesktopPrinters(true);
      }
    } catch (err: any) {
      this.verified = false;
      const detail =
        err?.error?.message || err?.message || 'Failed to send test receipt.';
      this.statusType.set('error');
      this.statusMessage.set(`Print failed: ${detail}`);
      this.emitSummary();
    } finally {
      this.testing.set(false);
    }
  }

  printerStatusLabel(printer: DiscoveredDesktopPrinter): string {
    switch (printer.status) {
      case 'ready':
        return 'Ready';
      case 'busy':
        return 'Printing';
      case 'offline':
        return 'Offline';
      case 'paused':
        return 'Paused';
      case 'paper_out':
        return 'Paper Out';
      case 'door_open':
        return 'Door Open';
      case 'error':
        return 'Error';
      default:
        return 'Unknown';
    }
  }

  getSummary(): PrinterSetupSummary {
    if (this.isMobile) {
      const label =
        this.mode === 'bluetooth'
          ? this.bluetoothName || this.bluetoothAddress || 'Bluetooth Printer'
          : this.ip.trim()
            ? `LAN ${this.ip.trim()}:${Number(this.tcpPort) || 9100}`
            : 'LAN Printer';
      const configured =
        this.mode === 'bluetooth'
          ? Boolean(this.bluetoothAddress.trim())
          : Boolean(this.ip.trim());
      return { configured, verified: this.verified, label };
    }

    const cfg = this.buildDesktopConfig();
    const configured =
      cfg.mode === 'network'
        ? Boolean(cfg.network_ip) && !this.isSelfIpEntered
        : cfg.mode === 'serial'
          ? Boolean(cfg.serial_port)
          : Boolean(cfg.printer_name);
    return {
      configured,
      verified: this.verified,
      label: this.desktopLabel(cfg),
    };
  }

  private emitSummary(): void {
    this.statusChange.emit(this.getSummary());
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
      Number(this.storeId || localStorage.getItem('store_id') || storeData['id'] || 0) || 0;
    const orgId =
      Number(
        this.orgId ||
          storeData['organization_id'] ||
          decoded['organization_id'] ||
          localStorage.getItem('organization_id') ||
          1
      ) || 1;
    return { orgId, storeId };
  }

  private desktopLabel(
    cfg: ReturnType<PosPrinterSetupPanelComponent['buildDesktopConfig']>
  ): string {
    if (cfg.mode === 'network') {
      return cfg.network_ip ? `LAN ${cfg.network_ip}:${cfg.network_port}` : 'LAN Printer';
    }
    if (cfg.mode === 'serial') return `Serial ${cfg.serial_port} (${cfg.baud_rate})`;
    return `USB ${cfg.printer_name}`;
  }
}
