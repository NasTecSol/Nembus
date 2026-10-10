import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { map, catchError } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

export interface StockCountLine {
  id?: number;
  product_id: number;
  product_name?: string;
  product_sku?: string;
  product_variant_id: number | null;
  storage_location_id: number;
  storage_location_name?: string;
  uom_id: number;
  uom_name?: string;
  system_quantity: number;
  expected_quantity: number;
  counted_quantity: number;
  variance: number;
  variance_value: number;
  unit_cost?: number;
  batch_number: string;
  serial_number: string;
  counted_at?: string;
  metadata?: Record<string, any>;
  velocity_class?: 'A' | 'B' | 'C';
}

export interface StockCountItem {
  id: number;
  count_number: string;
  store_id: number;
  store_name?: string;
  storage_location_id: number;
  storage_location_name?: string;
  count_type: string;
  status: string;
  scheduled_date: string;
  started_at?: string | null;
  completed_at?: string | null;
  counted_by: number;
  counted_by_name?: string;
  approved_by?: number | null;
  approved_by_name?: string | null;
  metadata?: {
    partitions?: string[];
    auto_freeze?: boolean;
    execution_mode?: string;
    partition_mode?: string;
    scheduled_time?: string | null;
    recurrence_frequency?: string;
    recurrence_day_of_week?: string;
    recurrence_time?: string;
    cadence_termination?: string;
    cadence_end_date?: string;
    termination_occurrences?: number | null;
    monthly_option?: string | null;
    monthly_specific_day?: number | null;
    pre_count_cutoff_minutes?: number;
    scanner_enforced?: boolean;
    dual_counter_threshold?: boolean;
    exclude_in_transit?: boolean;
    peak_season_freeze?: boolean;
    storage_location_ids?: number[];
    counter_squad_ids?: number[];
    [key: string]: any;
  };
  created_at?: string;
  updated_at?: string;
  total_lines?: number;
  lines_with_variance?: number;
  total_variance_value?: number;
  lines?: StockCountLine[];
}

export interface CreateStockCountPayload {
  count_number: string;
  count_type: string;
  counted_by: number;
  lines: Array<{
    batch_number: string;
    counted_at: string;
    counted_quantity: number | null;
    expected_quantity: number;
    metadata: Record<string, any>;
    product_id: number;
    product_variant_id: number | null;
    serial_number: string;
    storage_location_id: number;
    system_quantity: number;
    uom_id: number;
    variance: number;
    variance_value: number;
  }>;
  metadata: Record<string, any>;
  scheduled_date: string;
  status: string;
  storage_location_id: number;
  store_id: number;
}

export interface StockCountListResponse {
  data: StockCountItem[];
  total_count: number;
  page: number;
  limit: number;
  total_pages: number;
}

@Injectable({
  providedIn: 'root'
})
export class StockCountService {
  private readonly baseUrl = environment.baseUrl;
  private readonly apiUrl = `${environment.baseUrl}/api/stock-counts`;

  constructor(private http: HttpClient) {}

  /**
   * Create a new stock count session
   * POST /api/stock-counts
   */
  createStockCount(payload: CreateStockCountPayload): Observable<any> {
    return this.http.post<any>(this.apiUrl, payload);
  }

  /**
   * Get list of stock counts
   * GET /api/stock-counts
   */
  getStockCounts(params?: {
    store_id?: number;
    storage_location_id?: number;
    status?: string;
    count_type?: string;
    page?: number;
    limit?: number;
    search?: string;
  }): Observable<{ data: StockCountItem[]; total_count: number; total_pages: number; page: number }> {
    let httpParams = new HttpParams();
    if (params) {
      Object.keys(params).forEach(key => {
        const value = (params as any)[key];
        if (value !== undefined && value !== null && value !== '' && value !== 'all' && value !== 'All') {
          httpParams = httpParams.set(key, String(value));
        }
      });
    }

    return this.http.get<any>(this.apiUrl, { params: httpParams }).pipe(
      map(res => {
        let items: StockCountItem[] = [];
        let totalCount = 0;
        let totalPages = 1;
        let currentPage = 1;

        if (res) {
          if (res.data) {
            if (Array.isArray(res.data.data)) {
              items = res.data.data;
              totalCount = res.data.total_count ?? items.length;
              totalPages = res.data.total_pages ?? 1;
              currentPage = res.data.page ?? 1;
            } else if (Array.isArray(res.data)) {
              items = res.data;
              totalCount = res.total_count ?? items.length;
              totalPages = res.total_pages ?? 1;
              currentPage = res.page ?? 1;
            } else if (Array.isArray(res.data.items)) {
              items = res.data.items;
              totalCount = res.data.total ?? items.length;
            }
          } else if (Array.isArray(res)) {
            items = res;
            totalCount = res.length;
          }
        }

        return {
          data: items,
          total_count: totalCount,
          total_pages: totalPages,
          page: currentPage
        };
      }),
      catchError(err => {
        console.error('Error fetching stock counts:', err);
        return of({ data: [], total_count: 0, total_pages: 1, page: 1 });
      })
    );
  }

  /**
   * Get stock count by ID
   * GET /api/stock-counts/{id}
   */
  getStockCountById(id: number | string): Observable<StockCountItem | null> {
    return this.http.get<any>(`${this.apiUrl}/${id}`).pipe(
      map(res => res?.data || res),
      catchError(err => {
        console.error(`Error fetching stock count #${id}:`, err);
        return of(null);
      })
    );
  }

  /**
   * Start a stock count (moves from planned -> in_progress)
   * PATCH /api/stock-counts/{id} or POST /api/stock-counts/{id}/start
   */
  startStockCount(id: number | string): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/${id}`, { status: 'in_progress', started_at: new Date().toISOString() }).pipe(
      catchError(() => this.http.post<any>(`${this.apiUrl}/${id}/start`, {}))
    );
  }

  /**
   * Complete a stock count (moves to completed)
   */
  completeStockCount(id: number | string): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/${id}`, { status: 'completed', completed_at: new Date().toISOString() }).pipe(
      catchError(() => this.http.post<any>(`${this.apiUrl}/${id}/complete`, {}))
    );
  }

  /**
   * Delete / Cancel a stock count
   */
  deleteStockCount(id: number | string): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/${id}`);
  }

  /**
   * Generate a unique session count number
   * e.g., SC-YYYYMMDD-0001
   */
  generateCountNumber(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    return `SC-${year}${month}${day}-${randomSuffix}`;
  }
}
