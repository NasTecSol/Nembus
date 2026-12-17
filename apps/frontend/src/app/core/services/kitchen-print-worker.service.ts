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
        const storeData = JSON.parse(localStorage.getItem('store_data') || '{}');
        const orgId = Number(storeData?.organization_id ?? storeData?.org_id ?? localStorage.getItem('organization_id'));
        if (!Number.isInteger(orgId) || orgId <= 0) {
          throw new Error('Organization ID is missing; select the organization again before printing kitchen tickets.');
        }

        const payload = job.payload || {};
        const getNames = (values: unknown): string[] => Array.isArray(values)
          ? values.map((value: any) => typeof value === 'string' ? value : String(value?.name || value?.label || '')).filter(Boolean)
          : [];
        const modifiers = [...getNames(payload.modifiers), ...getNames(payload.combo_components)];
        const result = await this.printer.printKitchenTicket({
          org_id: orgId,
          receipt: {
            type: 'KITCHEN_TICKET',
            is_kitchen_ticket: true,
            receipt_number: payload.order_number || `KOT-${job.id}`,
            order_id: payload.order_id || '',
            order_type: payload.order_type || '',
            table_name: payload.table_name || '',
            station_name: payload.station_name || '',
            store_id: job.store_id || Number(localStorage.getItem('store_id')) || 0,
            items: [{
              name: payload.item_name || 'Kitchen item',
              qty: Number(payload.quantity) || 1,
              price: 0,
              modifiers,
              notes: payload.notes || '',
            }],
          },
        });
        const status = result === 'success' ? 'printed' : 'failed';
        await firstValueFrom(this.kitchenApi.updatePrintJob(job.id, deviceId, status, status === 'failed' ? 'Kitchen printer did not accept the ticket.' : ''));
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
