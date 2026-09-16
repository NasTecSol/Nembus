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

export interface CreateStockCountPayload {
  count_number: string;
  count_type: string;
  counted_by: number;
  lines: Array<{
    batch_number: string;
    counted_at: string;
    counted_quantity: number;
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
    limit?: number;
    offset?: number;
    search?: string;
  }): Observable<any> {
    let httpParams = new HttpParams();
    if (params) {
      Object.keys(params).forEach(key => {
        const value = (params as any)[key];
        if (value !== undefined && value !== null && value !== '') {
          httpParams = httpParams.set(key, String(value));
        }
      });
    }

    return this.http.get<any>(this.apiUrl, { params: httpParams }).pipe(
      catchError(err => {
        console.error('Error fetching stock counts:', err);
        return of({ data: [], count: 0 });
      })
    );
  }

  /**
   * Get stock count by ID
   * GET /api/stock-counts/{id}
   */
  getStockCountById(id: number | string): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/${id}`).pipe(
      map(res => res?.data || res),
      catchError(err => {
        console.error(`Error fetching stock count #${id}:`, err);
        return of(null);
      })
    );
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
