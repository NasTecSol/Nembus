import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  NativePrinterService,
  NembusHardwarePluginInterface,
} from './native-printer.service';

describe('NativePrinterService', () => {
  let service: NativePrinterService;
  let httpMock: HttpTestingController;
  const originalCapacitor = (window as any).Capacitor;

  beforeEach(() => {
    delete (window as any).Capacitor;

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        NativePrinterService,
      ],
    });

    service = TestBed.inject(NativePrinterService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    if (originalCapacitor !== undefined) {
      (window as any).Capacitor = originalCapacitor;
    } else {
      delete (window as any).Capacitor;
    }
  });

  it('prints via LAN/TCP by posting { host, port, receipt } to /api/mobile/print/lan', async () => {
    const receipt = { order_number: 'ORD-1001', total: 115.0 };
    const promise = service.printLan({
      host: '192.168.1.50',
      port: 9100,
      receipt,
    });

    const req = httpMock.expectOne('/api/mobile/print/lan');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      host: '192.168.1.50',
      port: 9100,
      receipt,
    });
    req.flush({ code: 200, message: 'OK' });

    await promise;
  });

  it('prints via Bluetooth by encoding ESC/POS on /api/mobile/print/escpos and calling NembusHardware plugin', async () => {
    const hardwareSpy: jasmine.SpyObj<NembusHardwarePluginInterface> = jasmine.createSpyObj(
      'NembusHardware',
      ['listPrinters', 'printBluetoothEscPos']
    );
    hardwareSpy.printBluetoothEscPos.and.resolveTo({ printed: true });

    (window as any).Capacitor = {
      Plugins: {
        NembusHardware: hardwareSpy,
      },
    };

    const receipt = { order_number: 'ORD-2002', total: 42.5 };
    const promise = service.printBluetooth('AA:BB:CC:DD:EE:FF', receipt);

    const req = httpMock.expectOne('/api/mobile/print/escpos');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ receipt });
    req.flush({
      code: 200,
      data: {
        escpos_base64: 'G0A=',
      },
    });

    await promise;

    expect(service.isBluetoothSupported()).toBeTrue();
    expect(hardwareSpy.printBluetoothEscPos).toHaveBeenCalledOnceWith({
      deviceAddress: 'AA:BB:CC:DD:EE:FF',
      base64Data: 'G0A=',
    });
  });

  it('lists paired Bluetooth printers from NembusHardware plugin and returns [] in browser fallback', async () => {
    expect(service.isBluetoothSupported()).toBeFalse();
    expect(await service.listBluetoothPrinters()).toEqual([]);

    const hardwareSpy: jasmine.SpyObj<NembusHardwarePluginInterface> = jasmine.createSpyObj(
      'NembusHardware',
      ['listPrinters', 'printBluetoothEscPos']
    );
    hardwareSpy.listPrinters.and.resolveTo({
      printers: [
        { name: 'Epson TM-P20', address: '00:11:22:33:44:55' },
        { name: 'Star SM-L200', address: '66:77:88:99:AA:BB' },
      ],
    });

    (window as any).Capacitor = {
      Plugins: {
        NembusHardware: hardwareSpy,
      },
    };

    const printers = await service.listBluetoothPrinters();
    expect(printers).toEqual([
      { name: 'Epson TM-P20', address: '00:11:22:33:44:55' },
      { name: 'Star SM-L200', address: '66:77:88:99:AA:BB' },
    ]);
  });

  it('persists LAN printer config and sends test receipt via /api/mobile/print/lan', async () => {
    localStorage.removeItem('printer_settings');
    const saved = service.saveConfig({
      mode: 'lan',
      ip: '192.168.18.52',
      tcp_port: 9100,
      paper_width_mm: 80,
    });

    expect(saved.ip).toBe('192.168.18.52');
    expect(saved.printer_name).toBe('LAN 192.168.18.52:9100');
    expect(service.isConfigured()).toBeTrue();

    const promise = service.printTestReceipt();
    const req = httpMock.expectOne('/api/mobile/print/lan');
    expect(req.request.method).toBe('POST');
    expect(req.request.body.host).toBe('192.168.18.52');
    expect(req.request.body.port).toBe(9100);
    expect(req.request.body.receipt.store_name).toBe('Nembus Mobile POS');
    req.flush({ code: 200, message: 'OK' });

    await promise;
    localStorage.removeItem('printer_settings');
  });
});
