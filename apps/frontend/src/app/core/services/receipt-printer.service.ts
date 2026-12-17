import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, firstValueFrom } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { AppCapabilitiesService } from '../config/app-capabilities';
import { NativePrinterService } from './native-printer.service';

export interface PrintPayload {
  org_id?: number;
  printer?: {
    mode: string;
    printer_name?: string;
    serial_port?: string;
    network_ip?: string;
    network_port?: string;
  };
  receipt: any;
}

export type PrintResult = 'success' | 'proceed' | 'cancel';

export interface PrinterModalState {
  isOpen: boolean;
  payload: PrintPayload | null;
  isRetrying: boolean;
  errorMessage: string;
  showPreview: boolean;
  resolve?: (value: PrintResult) => void;
}

@Injectable({
  providedIn: 'root'
})
export class ReceiptPrinterService {
  private modalStateSubject = new BehaviorSubject<PrinterModalState>({
    isOpen: false,
    payload: null,
    isRetrying: false,
    errorMessage: '',
    showPreview: false
  });

  public modalState$ = this.modalStateSubject.asObservable();
  private readonly capabilities = inject(AppCapabilitiesService);
  private readonly nativePrinter = inject(NativePrinterService);

  constructor(
    private http: HttpClient,
    private toastr: ToastrService
  ) {}

  /**
   * Main entry point to send print requests.
   * On mobile POS, routes through NativePrinterService (LAN TCP 9100 or Bluetooth BLE).
   * On desktop POS, sends to localhost:8080 thermal printer.
   * If request fails, opens the Printer Error / Receipt Preview modal.
   */
  async printReceipt(payload: PrintPayload): Promise<PrintResult> {
    if (this.capabilities.isMobile) {
      const cfg = this.nativePrinter.getConfig();
      const enrichedPayload: PrintPayload = {
        ...payload,
        printer: {
          mode: cfg.mode,
          printer_name: cfg.printer_name || payload.printer?.printer_name || 'Mobile Printer',
        },
      };
      try {
        await this.nativePrinter.printWithConfig(payload.receipt);
        this.toastr.success('Receipt printed successfully');
        return 'success';
      } catch (err: any) {
        console.warn('⚠️ Mobile thermal print request failed:', err);
        return this.openPrinterErrorModal(enrichedPayload, this.printErrorMessage(err));
      }
    }

    const url = 'http://localhost:8080/api/print/receipt';
    const desktopPayload = this.enrichDesktopPayload(payload);

    try {
      console.log('🖨️ Sending print payload to thermal printer:', desktopPayload);
      const response = await firstValueFrom(this.http.post<any>(url, desktopPayload));
      this.notifyReceiptPrinted(response);
      return 'success';
    } catch (err: any) {
      console.warn('⚠️ Thermal print request failed:', err);
      return this.openPrinterErrorModal(desktopPayload, this.printErrorMessage(err));
    }
  }

  /**
   * Dispatches a non-blocking Kitchen Order Ticket (KOT) to the configured kitchen/station printer.
   * Never opens a blocking error modal so kitchen order flow stays uninterrupted if a physical printer is offline.
   */
  async printKitchenTicket(payload: PrintPayload): Promise<'success' | 'skipped'> {
    if (this.capabilities.isMobile) {
      try {
        await this.nativePrinter.printWithConfig(payload.receipt);
        return 'success';
      } catch (err: any) {
        console.warn('⚠️ Mobile kitchen ticket print skipped (printer unavailable):', err);
        return 'skipped';
      }
    }

    const url = 'http://localhost:8080/api/print/receipt';
    let savedKitchen: Record<string, any> = {};
    try {
      savedKitchen = JSON.parse(localStorage.getItem('kitchen_printer_settings') ?? '{}') || {};
    } catch {
      savedKitchen = {};
    }

    const kitchenPayload = this.enrichDesktopPayload({
      ...payload,
      printer: {
        mode: String(savedKitchen['mode'] ?? payload.printer?.mode ?? 'usb'),
        printer_name: String(savedKitchen['printer_name'] ?? payload.printer?.printer_name ?? 'POS-Kitchen'),
        network_ip: String(savedKitchen['network_ip'] ?? payload.printer?.network_ip ?? ''),
        network_port: String(savedKitchen['network_port'] ?? payload.printer?.network_port ?? '9100'),
        serial_port: String(savedKitchen['serial_port'] ?? payload.printer?.serial_port ?? 'COM1'),
      },
    });

    try {
      await firstValueFrom(this.http.post<any>(url, kitchenPayload));
      return 'success';
    } catch (err: any) {
      console.warn('⚠️ Kitchen ticket print skipped (printer unavailable):', err);
      return 'skipped';
    }
  }

  private notifyReceiptPrinted(response: any): void {
    if (response?.data?.qr_status === 'not_reported' || response?.data?.qr_status === 'unavailable') {
      this.toastr.warning('Receipt printed without ZATCA QR; reporting is still pending or unavailable');
    } else {
      this.toastr.success('Receipt printed successfully');
    }
  }

  private printErrorMessage(err: any): string {
    return err?.error?.message || err?.message || 'Printer service offline at localhost:8080';
  }

  /**
   * Opens the error modal and returns a Promise that resolves when user acts.
   */
  private openPrinterErrorModal(payload: PrintPayload, errorMessage: string): Promise<PrintResult> {
    return new Promise<PrintResult>((resolve) => {
      this.modalStateSubject.next({
        isOpen: true,
        payload,
        isRetrying: false,
        errorMessage,
        showPreview: false,
        resolve
      });
    });
  }

  /**
   * Retries hitting the thermal print endpoint.
   */
  async retryPrint(): Promise<boolean> {
    const currentState = this.modalStateSubject.value;
    if (!currentState.payload) return false;

    this.modalStateSubject.next({ ...currentState, isRetrying: true });

    if (this.capabilities.isMobile) {
      try {
        await this.nativePrinter.printWithConfig(currentState.payload.receipt);
        this.toastr.success('Receipt printed successfully');
        if (currentState.resolve) {
          currentState.resolve('success');
        }
        this.closeModal();
        return true;
      } catch (err: any) {
        console.warn('⚠️ Mobile retry print failed:', err);
        const msg = this.printErrorMessage(err);
        this.toastr.error(msg);
        this.modalStateSubject.next({
          ...currentState,
          isRetrying: false,
          errorMessage: msg
        });
        return false;
      }
    }

    const url = 'http://localhost:8080/api/print/receipt';
    const desktopPayload = this.enrichDesktopPayload(currentState.payload);
    try {
      const response = await firstValueFrom(this.http.post<any>(url, desktopPayload));
      this.notifyReceiptPrinted(response);
      
      // Close modal and resolve promise with success
      if (currentState.resolve) {
        currentState.resolve('success');
      }
      this.closeModal();
      return true;
    } catch (err: any) {
      console.warn('⚠️ Retry print failed:', err);
      this.toastr.error(this.printErrorMessage(err));
      this.modalStateSubject.next({
        ...currentState,
        isRetrying: false,
        errorMessage: this.printErrorMessage(err)
      });
      return false;
    }
  }

  /**
   * Switches modal state to show digital receipt preview on screen.
   */
  togglePreview(show: boolean): void {
    const currentState = this.modalStateSubject.value;
    this.modalStateSubject.next({ ...currentState, showPreview: show });
  }

  /**
   * User chooses to proceed without printing.
   */
  proceedWithoutPrinting(): void {
    const currentState = this.modalStateSubject.value;
    if (currentState.resolve) {
      currentState.resolve('proceed');
    }
    this.closeModal();
  }

  /**
   * Close modal and reset state.
   */
  closeModal(): void {
    this.modalStateSubject.next({
      isOpen: false,
      payload: null,
      isRetrying: false,
      errorMessage: '',
      showPreview: false
    });
  }

  private enrichDesktopPayload(payload: PrintPayload): PrintPayload {
    let saved: Record<string, any> = {};
    try {
      saved = JSON.parse(localStorage.getItem('printer_settings') ?? '{}') || {};
    } catch {
      saved = {};
    }
    const rawMode = String(saved['mode'] ?? payload.printer?.mode ?? 'usb').toLowerCase();
    const mode =
      rawMode === 'network' || rawMode === 'tcp' || rawMode === 'lan'
        ? 'network'
        : rawMode === 'serial'
          ? 'serial'
          : 'usb';
    return {
      ...payload,
      printer: {
        ...payload.printer,
        mode,
        printer_name: String(saved['printer_name'] ?? payload.printer?.printer_name ?? 'POS-Receipt'),
        network_ip: String(saved['network_ip'] ?? saved['ip'] ?? payload.printer?.network_ip ?? ''),
        network_port: String(saved['network_port'] ?? saved['tcp_port'] ?? payload.printer?.network_port ?? '9100'),
        serial_port: String(saved['serial_port'] ?? saved['port'] ?? payload.printer?.serial_port ?? 'COM1'),
      },
    };
  }
}
