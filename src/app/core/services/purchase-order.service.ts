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
  applied_contract_id?: number | null;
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

export interface PaginatedPurchaseOrdersResponse {
  data: any[];
  total_count: number;
  page: number;
  limit: number;
  total_pages: number;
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
   * Get Single Purchase Order by ID
   * GET /api/purchase-orders/{id}
   */
  getPurchaseOrderById(id: number | string): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/${id}`).pipe(
      map(res => {
        if (res?.data !== undefined) {
          return res.data?.data !== undefined ? res.data.data : res.data;
        }
        return res;
      }),
      catchError(err => {
        console.error(`Error fetching purchase order #${id}:`, err);
        return of(null);
      })
    );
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
   * GET /api/purchase-orders?organization_id={orgId}&page={page}&limit={limit}
   */
  getPurchaseOrders(
    organizationId?: number,
    storeId?: number,
    page: number = 1,
    limit: number = 20,
    otherParams?: any
  ): Observable<PaginatedPurchaseOrdersResponse> {
    const effectiveOrgId = (organizationId && organizationId > 0) ? organizationId : this.authService.getOrganizationId();
    let params: any = { ...otherParams };
    if (effectiveOrgId) {
      params.organization_id = effectiveOrgId;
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
          // { statusCode: 200, data: { data: [...], total_count: 0, page: 1, limit: 20, total_pages: 0 } }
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
        console.error('Error fetching purchase orders from API:', err);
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

  /**
   * Fetch Products Catalog by Category ID
   * GET /api/products/master-catalog/category/{categoryId}?organization_id={orgId}&limit={limit}&offset={offset}
   */
  getProductsByCategory(categoryId: number, organizationId?: number, limit: number = 200, offset: number = 0): Observable<any[]> {
    const effectiveOrgId = (organizationId && organizationId > 0) ? organizationId : this.authService.getOrganizationId();
    const params: any = { limit, offset };
    if (effectiveOrgId) {
      params.organization_id = effectiveOrgId;
    }
    return this.http.get<any>(`${this.baseUrl}/api/products/master-catalog/category/${categoryId}`, { params }).pipe(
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
        console.error(`Error fetching products for category ${categoryId}:`, err);
        return of([]);
      })
    );
  }

  /**
   * Search Master Products Catalog
   * GET /api/products/master-catalog/search?q={query}&organization_id={orgId}
   */
  searchProducts(query: string = '', organizationId?: number): Observable<any[]> {
    const effectiveOrgId = (organizationId && organizationId > 0) ? organizationId : this.authService.getOrganizationId();
    const trimmed = (query || '').trim();
    let url = `${this.baseUrl}/api/products/master-catalog/search?organization_id=${effectiveOrgId}`;
    if (trimmed) {
      url += `&q=${encodeURIComponent(trimmed)}&query=${encodeURIComponent(trimmed)}&search=${encodeURIComponent(trimmed)}`;
    }
    return this.http.get<any>(url).pipe(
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
        console.error('Error searching products master catalog:', err);
        return of([]);
      })
    );
  }
}
