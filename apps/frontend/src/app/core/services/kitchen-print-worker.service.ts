import { Injectable } from '@angular/core';
import { KitchenApiService } from './kitchen-api.service';
import { ReceiptPrinterService } from './receipt-printer.service';
import { firstValueFrom } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class KitchenPrintWorkerService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;

  constructor(private kitchenApi: KitchenApiService, private printer: ReceiptPrinterService) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.poll(), 4000);
    void this.poll();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async poll(): Promise<void> {
    const deviceId = localStorage.getItem('kitchen_printer_device_id')?.trim();
    if (!deviceId || this.polling) return;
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
    } catch (error) {
      console.debug('Kitchen print queue is unavailable:', error);
    } finally {
      this.polling = false;
    }
  }
}
