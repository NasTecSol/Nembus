import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';

export type KitchenOutputMode = 'display' | 'printer' | 'both';
export type KitchenTaskStatus = 'queued' | 'preparing' | 'ready' | 'served' | 'cancelled';

export interface KitchenStation {
  id: string;
  store_id: number;
  code: string;
  name: string;
  output_mode: KitchenOutputMode;
  output_device_id?: string | null;
  is_active: boolean;
  display_order: number;
}

export interface KitchenTask {
  id: string;
  store_id: number;
  order_id: string;
  order_item_id: string;
  station_id: string;
  submission_id: string;
  item_snapshot: {
    name?: string;
    notes?: string | null;
    modifiers?: unknown[];
    combo_components?: unknown[];
    order_number?: string;
  };
  quantity: number;
  status: KitchenTaskStatus;
  version: number;
  queued_at: string;
  order_number: string;
  order_type: string;
  table_id?: number | null;
  table_name: string;
}

@Injectable({ providedIn: 'root' })
export class KitchenApiService {
  private get baseUrl(): string {
    const paired = !!sessionStorage.getItem('kitchen_display_token');
    const hub = localStorage.getItem('kitchen_hub_url')?.trim().replace(/\/$/, '');
    // Cloud Back Office must always write station configuration to cloud. The
    // LAN hub is a mobile-POS transport only; desktop POS talks to its own API.
    const apiRoot = paired
      ? window.location.origin
      : environment.appMode === 'mobile'
        ? (hub || environment.baseUrl)
        : environment.baseUrl;
    return `${apiRoot.replace(/\/$/, '')}/api/kitchen`;
  }
  private get displayHeaders(): HttpHeaders {
    const token = sessionStorage.getItem('kitchen_display_token');
    return token ? new HttpHeaders({ Authorization: `Bearer ${token}` }) : new HttpHeaders();
  }
  constructor(private readonly http: HttpClient) {}

  private request(method: string, path: string, body?: unknown, displaySession = false): Observable<any> {
    const options: any = { body };
    if (displaySession) options.headers = this.displayHeaders;
    const send = (url: string) => this.http.request(method, `${url}${path}`, options);
    return send(this.baseUrl).pipe(catchError(error => {
      const hub = localStorage.getItem('kitchen_hub_url')?.trim().replace(/\/$/, '');
      if (displaySession || error?.status !== 0 || !hub || hub === environment.baseUrl.replace(/\/$/, '')) return throwError(() => error);
      return send(`${environment.baseUrl.replace(/\/$/, '')}/api/kitchen`);
    }));
  }

  listStations(storeId: number): Observable<any> {
    return this.request('GET', `/stores/${storeId}/stations`);
  }

  listPrintJobs(stationId: string): Observable<any> {
    return this.request('GET', `/stations/${encodeURIComponent(stationId)}/print-jobs`);
  }

  createStation(storeId: number, station: Partial<KitchenStation>): Observable<any> {
    return this.request('POST', `/stores/${storeId}/stations`, station);
  }

  updateStation(stationId: string, station: Partial<KitchenStation>): Observable<any> {
    return this.request('PATCH', `/stations/${encodeURIComponent(stationId)}`, station);
  }

  getMenuItemRoutes(menuItemId: number): Observable<any> {
    return this.request('GET', `/menu-items/${menuItemId}/stations`);
  }

  setMenuItemRoutes(storeId: number, menuItemId: number, stationIds: string[]): Observable<any> {
    return this.request('PUT', `/stores/${storeId}/menu-items/${menuItemId}/stations`, { station_ids: stationIds });
  }

  submitOrder(orderId: string, submissionId: string): Observable<any> {
    return this.request('POST', `/orders/${encodeURIComponent(orderId)}/submit`, { submission_id: submissionId });
  }

  listTasks(storeId: number, stationId?: string | null, displaySession = false): Observable<any> {
    void storeId;
    const path = displaySession ? '/display/tasks' : `/stations/${encodeURIComponent(stationId || '')}/tasks`;
    return this.request('GET', path, undefined, displaySession);
  }

  updateTaskStatus(taskId: string, status: KitchenTaskStatus, version: number, displaySession = false): Observable<any> {
    const path = displaySession ? `/display/tasks/${encodeURIComponent(taskId)}/status` : `/tasks/${encodeURIComponent(taskId)}/status`;
    return this.request('PATCH', path, { status, version }, displaySession);
  }

  createPairCode(stationId: string): Observable<any> {
    return this.request('POST', `/stations/${encodeURIComponent(stationId)}/pair-codes`, {});
  }

  claimPrintJob(deviceId: string): Observable<any> {
    return this.request('POST', '/print-jobs/claim', { device_id: deviceId });
  }

  updatePrintJob(jobId: string, deviceId: string, status: 'printed' | 'failed', error = ''): Observable<any> {
    return this.request('PATCH', `/print-jobs/${encodeURIComponent(jobId)}/result`, { device_id: deviceId, status, error });
  }

  retryPrintJob(jobId: string): Observable<any> {
    return this.request('POST', `/print-jobs/${encodeURIComponent(jobId)}/retry`, {});
  }

  reprintJob(jobId: string): Observable<any> {
    return this.request('POST', `/print-jobs/${encodeURIComponent(jobId)}/reprint`, {});
  }
}
