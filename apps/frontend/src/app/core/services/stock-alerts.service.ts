import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from './chart-of-accounts.service';

export type StockAlertSeverity = 'out_of_stock' | 'low_stock' | 'all';

export interface StockAlertItem {
  product_id: number;
  sku: string;
  barcode: string;
  name: string;
  store_id: number;
  on_hand_qty: number;
  reorder_level: number;
  deficit_qty: number;
  cost_price: number;
  selling_price: number;
  severity: 'out_of_stock' | 'low_stock' | string;
}

export interface StockAlertReport {
  store_id?: number;
  severity: string;
  out_of_stock_count: number;
  low_stock_count: number;
  alert_count: number;
  items: StockAlertItem[];
}

export interface StockAlertThresholdUpdate {
  product_id: number;
  store_id?: number;
  reorder_level?: number;
  min_stock_level?: number;
}

export interface UpdateStockAlertThresholdsRequest {
  items?: StockAlertThresholdUpdate[];
  product_id?: number;
  store_id?: number;
  reorder_level?: number;
  min_stock_level?: number;
}

export interface StockAlertThresholdUpdateResult {
  product_id: number;
  store_id?: number;
  reorder_level: number;
  min_stock_level?: number;
  updated_inventory: boolean;
  updated_product: boolean;
}

export interface UpdateStockAlertThresholdsResponse {
  updated: number;
  items: StockAlertThresholdUpdateResult[];
}

export interface NotificationInboxItem {
  id: string;
  title: string;
  message: string;
  action_url?: string;
  is_read: boolean;
  read_at?: string;
  created_at?: string;
  type: string;
  severity: string;
}

export interface NotificationInboxResponse {
  items: NotificationInboxItem[];
  unread_count: number;
  limit: number;
  offset: number;
}

export interface EvaluateAlertsRequest {
  store_id?: number;
  include_digests?: boolean;
}

export interface EvaluateAlertsResponse {
  created: number;
  skipped_duplicates: number;
  low_stock_alerts: number;
  out_of_stock_alerts: number;
  digests_created: number;
  evaluated_at: string;
  generated_types: string[];
}

@Injectable({ providedIn: 'root' })
export class StockAlertsService {
  private readonly baseUrl = environment.baseUrl;

  constructor(private readonly http: HttpClient) {}

  private isLocalKarma(): boolean {
    if (typeof window === 'undefined') return false;
    const host = window.location.hostname;
    const port = window.location.port;
    return (host === 'localhost' || host === '127.0.0.1') && port === '9876';
  }

  private url(path: string): string {
    // Keep relative in Karma; otherwise use configured baseUrl.
    if (this.isLocalKarma() || !this.baseUrl) return path;
    return `${this.baseUrl}${path}`;
  }

  getStockAlerts(params?: { store_id?: number; severity?: StockAlertSeverity }): Observable<ApiResponse<StockAlertReport>> {
    let httpParams = new HttpParams();
    if (params?.store_id) httpParams = httpParams.set('store_id', String(params.store_id));
    if (params?.severity) httpParams = httpParams.set('severity', params.severity);
    return this.http.get<ApiResponse<StockAlertReport>>(this.url('/api/v1/inventory/stock-alerts'), { params: httpParams });
  }

  updateThresholds(payload: UpdateStockAlertThresholdsRequest): Observable<ApiResponse<UpdateStockAlertThresholdsResponse>> {
    return this.http.put<ApiResponse<UpdateStockAlertThresholdsResponse>>(this.url('/api/v1/inventory/stock-alerts/thresholds'), payload);
  }

  getInbox(params?: { limit?: number; offset?: number; unread_only?: boolean }): Observable<ApiResponse<NotificationInboxResponse>> {
    let httpParams = new HttpParams();
    if (params?.limit != null) httpParams = httpParams.set('limit', String(params.limit));
    if (params?.offset != null) httpParams = httpParams.set('offset', String(params.offset));
    if (params?.unread_only != null) httpParams = httpParams.set('unread_only', String(params.unread_only));
    return this.http.get<ApiResponse<NotificationInboxResponse>>(this.url('/api/v1/notifications/inbox'), { params: httpParams });
  }

  evaluateAlerts(payload?: EvaluateAlertsRequest): Observable<ApiResponse<EvaluateAlertsResponse>> {
    return this.http.post<ApiResponse<EvaluateAlertsResponse>>(this.url('/api/v1/notifications/inbox/evaluate-alerts'), payload || {});
  }

  markInboxRead(id: string): Observable<ApiResponse<NotificationInboxItem>> {
    return this.http.post<ApiResponse<NotificationInboxItem>>(this.url(`/api/v1/notifications/inbox/${encodeURIComponent(id)}/read`), {});
  }
}
