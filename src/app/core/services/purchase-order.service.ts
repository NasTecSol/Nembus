import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { map, catchError } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

import { AuthService } from './auth.service';

export interface PurchaseOrderItemPayload {
  line_number: number;
  product_id: number;
  product_variant_id: number | null;
  uom_id: number;
  quantity: number;
  unit_price: number;
  discount_amount: number;
  tax_amount: number;
  metadata?: Record<string, any>;
}

export interface CreatePurchaseOrderPayload {
  created_by: number;
  expected_delivery_date: string;
  items: PurchaseOrderItemPayload[];
  metadata: Record<string, any>;
  organization_id: number;
  po_date: string;
  po_number: string;
  price_list_id: number;
  status: string;
  store_id: number;
  supplier_id: number;
}

@Injectable({
  providedIn: 'root'
})
export class PurchaseOrderService {
  private baseUrl = environment.baseUrl;
  private apiUrl = `${environment.baseUrl}/api/purchase-orders`;

  constructor(
    private http: HttpClient,
    private authService: AuthService
  ) {}

  /**
   * Create Purchase Order
   * POST /api/purchase-orders
   */
  createPurchaseOrder(payload: CreatePurchaseOrderPayload): Observable<any> {
    return this.http.post<any>(this.apiUrl, payload);
  }

  /**
   * Approve Purchase Order
   * POST /api/purchase-orders/{id}/approve
   */
  approvePurchaseOrder(poId: number, payload: { approved_by: number; status: string; [key: string]: any }): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/${poId}/approve`, payload);
  }

  /**
   * Get Purchase Order Lines / Products
   * GET /api/purchase-orders/{id}/lines
   */
  getPurchaseOrderLines(poId: number): Observable<any[]> {
    return this.http.get<any>(`${this.apiUrl}/${poId}/lines`).pipe(
      map(res => {
        let items: any[] = [];
        if (res?.data) {
          if (Array.isArray(res.data)) {
            items = res.data;
          } else if (Array.isArray(res.data.data)) {
            items = res.data.data;
          } else if (Array.isArray(res.data.lines)) {
            items = res.data.lines;
          }
        } else if (Array.isArray(res)) {
          items = res;
        } else if (Array.isArray(res?.lines)) {
          items = res.lines;
        }
        return items;
      }),
      catchError(err => {
        console.error(`Error fetching lines for PO #${poId}:`, err);
        return of([]);
      })
    );
  }

  /**
   * Get Purchase Orders List
   * GET /api/purchase-orders?organization_id={orgId}
   */
  getPurchaseOrders(organizationId?: number, storeId?: number, otherParams?: any): Observable<any[]> {
    const effectiveOrgId = (organizationId && organizationId > 0) ? organizationId : this.authService.getOrganizationId();
    let params: any = { ...otherParams };
    if (effectiveOrgId) {
      params.organization_id = effectiveOrgId;
    }
    if (storeId) {
      params.store_id = storeId;
    }
    return this.http.get<any>(this.apiUrl, { params }).pipe(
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
        console.error('Error fetching purchase orders from API:', err);
        return of([]);
      })
    );
  }

  /**
   * Fetch Suppliers / Business Partners
   * GET /api/business-partners?organization_id={orgId}
   */
  getSuppliers(organizationId?: number): Observable<any[]> {
    const effectiveOrgId = (organizationId && organizationId > 0) ? organizationId : this.authService.getOrganizationId();
    const params: any = {};
    if (effectiveOrgId) {
      params.organization_id = effectiveOrgId;
    }
    return this.http.get<any>(`${this.baseUrl}/api/business-partners`, { params }).pipe(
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
        console.error('Error fetching suppliers from /api/business-partners:', err);
        return of([]);
      })
    );
  }

  /**
   * Fetch Partner Price Contracts
   * GET /api/bp-price-contracts/partner/{partner_id}
   */
  getPartnerPriceContracts(partnerId: number): Observable<any[]> {
    return this.http.get<any>(`${this.baseUrl}/api/bp-price-contracts/partner/${partnerId}`).pipe(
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
        console.error(`Error fetching price contracts for partner #${partnerId}:`, err);
        return of([]);
      })
    );
  }

  /**
   * Fetch Stores / Warehouses
   */
  getStores(organizationId?: number): Observable<any[]> {
    const effectiveOrgId = (organizationId && organizationId > 0) ? organizationId : this.authService.getOrganizationId();
    const params: any = {};
    if (effectiveOrgId) {
      params.organization_id = effectiveOrgId;
    }
    return this.http.get<any>(`${this.baseUrl}/api/stores`, { params }).pipe(
      map(res => {
        const data = res?.data !== undefined ? res.data : res;
        return Array.isArray(data) ? data : [];
      }),
      catchError(err => {
        console.error('Error fetching stores:', err);
        return of([]);
      })
    );
  }

  /**
   * Fetch Price Lists
   */
  getPriceLists(organizationId?: number): Observable<any[]> {
    const effectiveOrgId = (organizationId && organizationId > 0) ? organizationId : this.authService.getOrganizationId();
    const params: any = {};
    if (effectiveOrgId) {
      params.organization_id = effectiveOrgId;
    }
    return this.http.get<any>(`${this.baseUrl}/api/price-lists`, { params }).pipe(
      map(res => {
        const data = res?.data !== undefined ? res.data : res;
        return Array.isArray(data) ? data : [];
      }),
      catchError(err => {
        console.error('Error fetching price lists:', err);
        return of([]);
      })
    );
  }

  /**
   * Fetch Units of Measure (UOMs)
   */
  getUoms(): Observable<any[]> {
    return this.http.get<any>(`${this.baseUrl}/api/uoms`).pipe(
      map(res => {
        const data = res?.data !== undefined ? res.data : res;
        return Array.isArray(data) ? data : [];
      }),
      catchError(err => {
        console.error('Error fetching UOMs:', err);
        return of([]);
      })
    );
  }

  /**
   * Fetch Products Catalog
   */
  getProducts(organizationId?: number): Observable<any[]> {
    const effectiveOrgId = (organizationId && organizationId > 0) ? organizationId : this.authService.getOrganizationId();
    const params: any = { limit: 200 };
    if (effectiveOrgId) {
      params.organization_id = effectiveOrgId;
    }
    return this.http.get<any>(`${this.baseUrl}/api/products/master-catalog`, { params }).pipe(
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
        console.error('Error fetching products master catalog:', err);
        return of([]);
      })
    );
  }
}
