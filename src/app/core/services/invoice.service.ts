import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { map, catchError } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

export interface InvoiceLinePayload {
  description: string;
  discount_amount: string;
  item_type: string;
  line_number: number;
  line_total: string;
  metadata?: Record<string, any>;
  order_line_id?: string | null;
  product_id: number;
  product_sku: string;
  product_variant_id?: number | null;
  quantity: string;
  tax_amount: string;
  tax_category_id: number;
  tax_rate: string;
  unit_price: string;
  uom_id: number;
}

export interface CreateInvoicePayload {
  billing_address?: Record<string, any>;
  created_by_user_id: number;
  currency_code: string;
  customer_email: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  customer_tax_id: string;
  due_date: string;
  exchange_rate: string;
  internal_notes?: string;
  invoice_date: string;
  invoice_number: string;
  invoice_status: string;
  invoice_type: string;
  is_recurring: boolean;
  lines: InvoiceLinePayload[];
  metadata?: Record<string, any>;
  next_invoice_date?: string | null;
  notes?: string;
  organization_id: number;
  payment_terms: string;
  recurrence_pattern?: string | null;
  reference_number?: string;
  related_invoice_id?: string | null;
  sales_order_id?: string | null;
  shipping_address?: Record<string, any>;
  store_id: number;
  tags?: string[];
}

export interface PaginatedInvoicesResponse {
  data: any[];
  total_count: number;
  page: number;
  limit: number;
  total_pages: number;
}

@Injectable({
  providedIn: 'root',
})
export class InvoiceService {
  private readonly baseUrl = environment.baseUrl;
  private readonly apiUrl = `${environment.baseUrl}/api/invoices`;

  constructor(
    private readonly http: HttpClient,
    private readonly authService: AuthService
  ) {}

  /**
   * GET /api/invoices?organization_id={orgId}&page={page}&limit={limit}
   * Get paginated invoices listing
   */
  getInvoices(
    organizationId?: number,
    storeId?: number,
    page: number = 1,
    limit: number = 50,
    otherParams?: any
  ): Observable<PaginatedInvoicesResponse> {
    const effectiveOrgId =
      organizationId && organizationId > 0
        ? organizationId
        : this.authService.getOrganizationId();

    let params: any = { ...otherParams, page, limit };
    if (effectiveOrgId) {
      params.organization_id = effectiveOrgId;
      params.organziation_id = effectiveOrgId;
    }
    if (storeId) {
      params.store_id = storeId;
    }

    return this.http.get<any>(this.apiUrl, { params }).pipe(
      map((res) => {
        let items: any[] = [];
        let totalCount = 0;
        let respPage = page;
        let respLimit = limit;
        let totalPages = 1;

        if (res?.data && Array.isArray(res.data.data)) {
          // Expected paginated format: { statusCode: 200, data: { data: [...], total_count: 5, page: 1, limit: 50, total_pages: 1 } }
          items = res.data.data;
          totalCount = res.data.total_count ?? items.length;
          respPage = res.data.page ?? page;
          respLimit = res.data.limit ?? limit;
          totalPages =
            res.data.total_pages ??
            (Math.ceil(totalCount / (respLimit || 1)) || 1);
        } else if (res?.data && Array.isArray(res.data)) {
          items = res.data;
          totalCount = res.total_count ?? res.total ?? items.length;
          respPage = res.page ?? page;
          respLimit = res.limit ?? limit;
          totalPages =
            res.total_pages ??
            (Math.ceil(totalCount / (respLimit || 1)) || 1);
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
          total_pages: totalPages,
        };
      }),
      catchError((err) => {
        console.error('Error fetching invoices from /api/invoices:', err);
        return of({
          data: [],
          total_count: 0,
          page: page,
          limit: limit,
          total_pages: 0,
        });
      })
    );
  }

  /**
   * GET /api/invoices/{id}
   * Get invoice details by ID
   */
  getInvoiceById(id: number | string): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/${id}`).pipe(
      map((res) => res?.data || res),
      catchError((err) => {
        console.error(`Error fetching invoice #${id}:`, err);
        return of(null);
      })
    );
  }

  /**
   * POST /api/invoices
   * Create a new invoice
   */
  createInvoice(payload: CreateInvoicePayload): Observable<any> {
    return this.http.post<any>(this.apiUrl, payload);
  }
}
