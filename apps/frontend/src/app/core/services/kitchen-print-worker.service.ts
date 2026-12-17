import { Injectable } from '@angular/core';
import { KitchenApiService } from './kitchen-api.service';
import { ReceiptPrinterService } from './receipt-printer.service';
import { firstValueFrom } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class KitchenPrintWorkerService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private authPausedToken: string | null = null;

  constructor(private kitchenApi: KitchenApiService, private printer: ReceiptPrinterService) {}

  start(): void {
    this.authPausedToken = null;
    if (this.timer) return;
    this.timer = setInterval(() => void this.poll(), 4000);
    void this.poll();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private currentAuthToken(): string {
    try {
      return (
        sessionStorage.getItem('kitchen_display_token') ||
        localStorage.getItem('token') ||
        localStorage.getItem('auth_token') ||
        ''
      ).trim();
    } catch {
      return '';
    }
  }

  private async poll(): Promise<void> {
    const deviceId = localStorage.getItem('kitchen_printer_device_id')?.trim();
    if (!deviceId || this.polling) return;
    const token = this.currentAuthToken();
    if (!token || (this.authPausedToken !== null && this.authPausedToken === token)) {
      return;
    }
    this.authPausedToken = null;
    this.polling = true;
    try {
      const response: any = await firstValueFrom(this.kitchenApi.claimPrintJob(deviceId));
      const job = response?.data;
      if (!job?.id) return;
      try {
        const result = await this.printer.printReceipt({ receipt: { type: 'kitchen_ticket', ...job.payload } });
        const status = result === 'success' ? 'printed' : 'failed';
        await firstValueFrom(this.kitchenApi.updatePrintJob(job.id, deviceId, status, status === 'failed' ? 'Printer did not confirm the ticket.' : ''));
      } catch (error: any) {
        await firstValueFrom(this.kitchenApi.updatePrintJob(job.id, deviceId, 'failed', error?.message || 'Kitchen ticket print failed.'));
      }
    } catch (error: any) {
      if (error?.status === 401) {
        this.authPausedToken = token;
      }
      console.debug('Kitchen print queue is unavailable:', error);
    } finally {
      this.polling = false;
    }
  }
}
