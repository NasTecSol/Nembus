import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { map, catchError } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

import { AuthService } from './auth.service';

export interface GoodsReceiptItemPayload {
  batch_number?: string;
  expiry_date?: string | null;
  notes?: string;
  product_id: number;
  product_variant_id: number | null;
  purchase_order_line_id: number | null;
  quantity_received: number;
  quantity_rejected: number;
  rejection_reason?: string;
  storage_location_id: number;
  unit_cost: number;
  uom_id: number;
}

export interface CreateGoodsReceiptPayload {
  delivery_note_number: string;
  grn_number: string;
  items: GoodsReceiptItemPayload[];
  metadata?: Record<string, any>;
  notes?: string;
  organization_id: number;
  purchase_order_id: number | null;
  receipt_date: string;
  received_by: number;
  store_id: number;
  supplier_id: number;
}

@Injectable({
  providedIn: 'root'
})
export class GoodsReceiptService {
  private baseUrl = environment.baseUrl;
  private apiUrl = `${environment.baseUrl}/api/goods-receipt-notes`;

  constructor(
    private http: HttpClient,
    private authService: AuthService
  ) {}

  /**
   * Create Goods Receipt Note (GRN)
   * POST /api/goods-receipt-notes
   */
  createGoodsReceipt(payload: CreateGoodsReceiptPayload): Observable<any> {
    return this.http.post<any>(this.apiUrl, payload);
  }

  /**
   * Get Goods Receipt Notes List
   * GET /api/goods-receipt-notes?organization_id=1
   */
  getGoodsReceipts(organizationId?: number, storeId?: number, otherParams?: any): Observable<any[]> {
    const effectiveOrgId = (organizationId && organizationId > 0) ? organizationId : this.authService.getOrganizationId();
    let params: any = { ...otherParams };
    if (effectiveOrgId) {
      params.organization_id = effectiveOrgId;
      // also send organziation_id query param to handle any backend spelling variation
      params.organziation_id = effectiveOrgId;
    }
    if (storeId) {
      params.store_id = storeId;
    }
    return this.http.get<any>(this.apiUrl, { params }).pipe(
      map(res => {
        let items: any[] = [];
        if (res?.data) {
          if (Array.isArray(res.data)) {
            items = res.data;
          } else if (res.data.data && Array.isArray(res.data.data)) {
            items = res.data.data;
          } else if (res.data.items && Array.isArray(res.data.items)) {
            items = res.data.items;
          }
        } else if (Array.isArray(res)) {
          items = res;
        }
        return items;
      }),
      catchError(err => {
        console.error('Error fetching goods receipt notes:', err);
        return of([]);
      })
    );
  }

  /**
   * Get Goods Receipt Note by ID
   * GET /api/goods-receipt-notes/{id}
   */
  getGoodsReceiptById(id: number): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/${id}`).pipe(
      map(res => res?.data || res),
      catchError(err => {
        console.error(`Error fetching GRN #${id}:`, err);
        return of(null);
      })
    );
  }

  /**
   * Post / Complete Goods Receipt Note (GRN)
   * POST /api/goods-receipt-notes/{id}/post
   */
  postGoodsReceipt(id: number): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/${id}/post`, {});
  }

  /**
   * Get Goods Receipt Lines / Items
   * GET /api/goods-receipt-notes/{id}/lines
   */
  getGoodsReceiptLines(id: number): Observable<any[]> {
    return this.http.get<any>(`${this.apiUrl}/${id}/lines`).pipe(
      map(res => {
        let items: any[] = [];
        if (res?.data) {
          if (Array.isArray(res.data)) {
            items = res.data;
          } else if (Array.isArray(res.data.data)) {
            items = res.data.data;
          } else if (Array.isArray(res.data.lines)) {
            items = res.data.lines;
          } else if (Array.isArray(res.data.items)) {
            items = res.data.items;
          }
        } else if (Array.isArray(res)) {
          items = res;
        } else if (Array.isArray(res?.lines)) {
          items = res.lines;
        } else if (Array.isArray(res?.items)) {
          items = res.items;
        }
        return items;
      }),
      catchError(err => {
        console.warn(`Lines endpoint failed for GRN #${id}, falling back to single GRN details:`, err);
        return this.getGoodsReceiptById(id).pipe(
          map(res => {
            const data = res?.data || res;
            if (data?.items && Array.isArray(data.items)) return data.items;
            if (data?.lines && Array.isArray(data.lines)) return data.lines;
            if (Array.isArray(data)) return data;
            return [];
          }),
          catchError(() => of([]))
        );
      })
    );
  }

  /**
   * Get Storage Locations
   * GET /api/storage-locations or /api/stores/{storeId}/storage-locations
   */
  getStorageLocations(storeId?: number, organizationId?: number): Observable<any[]> {
    const effectiveOrgId = (organizationId && organizationId > 0) ? organizationId : this.authService.getOrganizationId();
    let url = `${this.baseUrl}/api/storage-locations`;
    const params: any = {};
    if (effectiveOrgId) {
      params.organization_id = effectiveOrgId;
    }
    if (storeId) {
      params.store_id = storeId;
    }

    return this.http.get<any>(url, { params }).pipe(
      map(res => {
        let items: any[] = [];
        if (res?.data) {
          items = Array.isArray(res.data) ? res.data : (res.data.data || []);
        } else if (Array.isArray(res)) {
          items = res;
        }
        return items;
      }),
      catchError(err => {
        console.error('Error fetching storage locations:', err);
        return of([]);
      })
    );
  }
}
