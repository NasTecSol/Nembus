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

export interface PaginatedGoodsReceiptsResponse {
  data: any[];
  total_count: number;
  page: number;
  limit: number;
  total_pages: number;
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
   * GET /api/goods-receipt-notes?organization_id={orgId}&page={page}&limit={limit}
   */
  getGoodsReceipts(
    organizationId?: number,
    storeId?: number,
    page: number = 1,
    limit: number = 50,
    otherParams?: any
  ): Observable<PaginatedGoodsReceiptsResponse> {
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
    if (page) {
      params.page = page;
    }
    if (limit) {
      params.limit = limit;
    }
    return this.http.get<any>(this.apiUrl, { params }).pipe(
      map(res => {
        let items: any[] = [];
        let totalCount = 0;
        let respPage = page;
        let respLimit = limit;
        let totalPages = 1;

        if (res?.data && Array.isArray(res.data.data)) {
          // Expected paginated format:
          // { statusCode: 200, data: { data: [...], total_count: 0, page: 1, limit: 50, total_pages: 0 } }
          items = res.data.data;
          totalCount = res.data.total_count ?? items.length;
          respPage = res.data.page ?? page;
          respLimit = res.data.limit ?? limit;
          totalPages = res.data.total_pages ?? (Math.ceil(totalCount / (respLimit || 1)) || 1);
        } else if (res?.data && Array.isArray(res.data)) {
          items = res.data;
          totalCount = res.total_count ?? res.total ?? items.length;
          respPage = res.page ?? page;
          respLimit = res.limit ?? limit;
          totalPages = res.total_pages ?? (Math.ceil(totalCount / (respLimit || 1)) || 1);
        } else if (Array.isArray(res)) {
          items = res;
          totalCount = items.length;
          totalPages = Math.ceil(totalCount / (limit || 1)) || 1;
        }

        return {
          data: items,
          total_count: totalCount,
          page: respPage,
          limit: respLimit,
          total_pages: totalPages
        };
      }),
      catchError(err => {
        console.error('Error fetching goods receipt notes:', err);
        return of({
          data: [],
          total_count: 0,
          page: page,
          limit: limit,
          total_pages: 0
        });
      })
    );
  }

  /**
   * Get Goods Receipt Note by ID
   * GET /api/goods-receipt-notes/{id}
   */
  getGoodsReceiptById(id: number | string): Observable<any> {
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
