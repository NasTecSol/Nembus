import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ApiEntityId,
  coerceEntityId,
  toApiPathId,
} from '../utils/api-ids';

export interface PosTransactionLine {
  id: ApiEntityId;
  line_id?: ApiEntityId;
  transaction_id: ApiEntityId;
  product_id: number;
  product_name: string;
  product_sku: string;
  product_variant_id: number | null;
  quantity: number;
  returned_quantity?: number;
  already_returned?: boolean;
  refund_amount?: number;
  unit_price: number;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  line_total: number;
  scanned_barcode: string | null;
  batch_number: string | null;
  serial_number: string | null;
  uom_id: number | null;
  line_number: number | null;
  cost_price: number;
  metadata?: any;
}

export interface PosPaymentDetail {
  id?: ApiEntityId;
  transaction_id?: ApiEntityId;
  payment_method: string;
  amount: number;
  currency?: string;
  reference_code?: string;
  card_last_four?: string;
  status?: string;
  created_at?: string;
}

export interface PosTransaction {
  id: ApiEntityId;
  store_id: number;
  cashier_id: number;
  cashier_session_id: ApiEntityId;
  customer_id: ApiEntityId | null;
  pos_terminal_id: number;
  transaction_number: string;
  transaction_date: string;
  transaction_type: string | null;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  total_refund_amount?: number;
  refund_amount?: number;
  total_cost: number;
  amount_paid: number;
  change_given: number;
  status: string;
  price_list_id: number | null;
  sales_order_id: ApiEntityId | null;
  source_cart_id: ApiEntityId | null;
  voided_by: number | null;
  voided_at: string | null;
  void_reason?: string | null;
  metadata?: any;
  created_at: string;
  lines: PosTransactionLine[];

  // Display helper properties
  session_number?: string;
  total_quantity?: number;
  items_count?: number;
  store_name?: string;
  customer_name?: string;
  customer_phone?: string;
  cashier_name?: string;
  cashier_code?: string;
  terminal_name?: string;
  payment_method?: string;
  payments?: PosPaymentDetail[];
  payment_summary?: any;
}

export interface PosTransactionPage {
  transactions: PosTransaction[];
  total?: number;
  hasNext?: boolean;
}

export interface PaginatedPosTransactions {
  data: PosTransaction[];
  total_count: number;
  page: number;
  limit: number;
  total_pages: number;
}

@Injectable({
  providedIn: 'root'
})
export class PosTransactionService {
  private apiUrl = environment.baseUrl;

  constructor(private http: HttpClient) {}

  /**
   * GET /api/pos/stores/{store_id}/transactions?page=1&limit=50
   * List POS transactions for a store (Paginated)
   */
  async getStoreTransactions(
    storeId: number,
    page: number = 1,
    limit: number = 50,
    fromDate?: string,
    toDate?: string,
  ): Promise<PaginatedPosTransactions> {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (fromDate) params.set('from_date', fromDate);
    if (toDate) params.set('to_date', toDate);
    const url = `${this.apiUrl}/api/pos/stores/${storeId}/transactions?${params.toString()}`;
    console.log('🔵 Fetching POS transactions for store:', storeId, 'URL:', url);

    try {
      const response = await firstValueFrom(this.http.get<any>(url));
      let transactions: PosTransaction[] = [];
      let total_count = 0;
      let respPage = page;
      let respLimit = limit;
      let total_pages = 1;

      if (response && response.data && Array.isArray(response.data.data)) {
        transactions = response.data.data;
        total_count = response.data.total_count ?? transactions.length;
        respPage = response.data.page ?? page;
        respLimit = response.data.limit ?? limit;
        total_pages = response.data.total_pages ?? (Math.ceil(total_count / (respLimit || 1)) || 1);
      } else if (response?.data?.transactions && Array.isArray(response.data.transactions)) {
        transactions = response.data.transactions;
        total_count = response.data.total_count ?? response.data.total ?? transactions.length;
        total_pages = response.data.total_pages ?? (Math.ceil(total_count / (respLimit || 1)) || 1);
      } else if (response && Array.isArray(response.data)) {
        transactions = response.data;
        total_count = response.total_count ?? response.total ?? transactions.length;
        respPage = response.page ?? page;
        respLimit = response.limit ?? limit;
        total_pages = response.total_pages ?? (Math.ceil(total_count / (respLimit || 1)) || 1);
      } else if (Array.isArray(response)) {
        transactions = response;
        total_count = transactions.length;
        total_pages = Math.ceil(total_count / (limit || 1)) || 1;
      }

      console.log('✅ Loaded', transactions.length, 'real transactions for store', storeId, 'Total count:', total_count);
      return {
        data: transactions,
        total_count,
        page: respPage,
        limit: respLimit,
        total_pages
      };
    } catch (error) {
      console.error('❌ Error fetching store transactions from API:', error);
      return {
        data: [],
        total_count: 0,
        page,
        limit,
        total_pages: 1
      };
    }
  }

  /**
   * GET /api/pos/transactions/by-cashier-session?cashier_id={id}
   */
  async getTransactionsByCashierSession(cashierId: number): Promise<PosTransaction[]> {
    const url = `${this.apiUrl}/api/pos/transactions/by-cashier-session?cashier_id=${cashierId}`;
    console.log('🔵 Fetching POS transactions for cashier:', cashierId, 'URL:', url);

    try {
      const response = await firstValueFrom(this.http.get<any>(url));
      let transactions: PosTransaction[] = [];

      if (response?.data?.data && Array.isArray(response.data.data)) {
        transactions = response.data.data;
      } else if (response?.data?.transactions && Array.isArray(response.data.transactions)) {
        transactions = response.data.transactions;
      } else if (response && Array.isArray(response.data)) {
        transactions = response.data;
      } else if (response && Array.isArray(response.transactions)) {
        transactions = response.transactions;
      } else if (Array.isArray(response)) {
        transactions = response;
      }

      console.log('✅ Loaded', transactions.length, 'transactions');
      return transactions;
    } catch (error) {
      console.error('❌ Error fetching cashier transactions:', error);
      return [];
    }
  }

  /**
   * GET /api/pos/transactions/by-cashier-session?cashier_id={id}&page={page}&limit={limit}
   * Fetch one bounded page for the bills list.
   */
  async getTransactionsByCashierSessionPage(
    cashierId: number,
    page: number = 1,
    requestedLimit: number = 50,
    cashierSessionId?: string
  ): Promise<PosTransactionPage> {
    const limit = Math.min(50, Math.max(1, Math.floor(requestedLimit) || 50));
    const safePage = Math.max(1, Math.floor(page) || 1);
    const params = new URLSearchParams({
      page: String(safePage),
      limit: String(limit),
      offset: String((safePage - 1) * limit)
    });
    if (cashierId > 0) params.set('cashier_id', String(cashierId));
    if (cashierSessionId) params.set('cashier_session_id', cashierSessionId);
    const url = `${this.apiUrl}/api/pos/transactions/by-cashier-session?${params.toString()}`;

    try {
      const response = await firstValueFrom(this.http.get<any>(url));
      const containers = [
        response?.data,
        response?.data?.data,
        response?.data?.meta,
        response?.data?.pagination,
        response?.pagination,
        response?.meta?.pagination,
        response?.meta
      ];
      let transactions: PosTransaction[] = [];

      if (Array.isArray(response?.data?.data)) transactions = response.data.data;
      else if (Array.isArray(response?.data?.transactions)) transactions = response.data.transactions;
      else if (Array.isArray(response?.data?.items)) transactions = response.data.items;
      else if (Array.isArray(response?.data)) transactions = response.data;
      else if (Array.isArray(response?.transactions)) transactions = response.transactions;
      else if (Array.isArray(response?.items)) transactions = response.items;
      else if (Array.isArray(response)) transactions = response;

      const totalValue = containers
        .map((container: any) => container?.total ?? container?.total_count ?? container?.total_records ?? container?.count)
        .find((value: any) => value !== undefined && value !== null);
      const total = Number(totalValue);
      const hasNextValue = containers
        .map((container: any) => container?.has_next_page ?? container?.hasNextPage ?? container?.has_more ?? container?.hasMore)
        .find((value: any) => value !== undefined && value !== null);
      const totalPagesValue = containers
        .map((container: any) => container?.total_pages ?? container?.totalPages)
        .find((value: any) => value !== undefined && value !== null);

      // Protect the UI even if the API ignores the requested limit.
      return {
        transactions: transactions.slice(0, limit),
        ...(Number.isFinite(total) ? { total } : {}),
        ...(hasNextValue !== undefined
          ? { hasNext: Boolean(hasNextValue) }
          : totalPagesValue !== undefined
            ? { hasNext: safePage < Number(totalPagesValue) }
            : {})
      };
    } catch (error) {
      console.error('Error fetching a page of cashier transactions:', error);
      throw error;
    }
  }

  /**
   * GET /api/pos/transactions/{id}/full
   * Get POS transaction with lines
   */
  async getTransactionFull(id: ApiEntityId): Promise<PosTransaction | null> {
    const url = `${this.apiUrl}/api/pos/transactions/${toApiPathId(id)}/full`;
    try {
      const response = await firstValueFrom(this.http.get<any>(url));
      return this.parseTransactionDetailsResponse(response);
    } catch (error) {
      console.error('Error fetching full transaction:', error);
      return null;
    }
  }

  /**
   * Parse transaction details response array/object into PosTransaction model with line items
   */
  public parseTransactionDetailsResponse(response: any): PosTransaction | null {
    if (!response) return null;

    let items: any[] = [];
    let headerData: any = {};

    const rawData = response.data?.data || response.data || response;

    if (Array.isArray(rawData)) {
      items = rawData;
    } else if (rawData && typeof rawData === 'object') {
      headerData = rawData;
      if (Array.isArray(rawData.lines)) {
        items = rawData.lines;
      } else if (Array.isArray(rawData.items)) {
        items = rawData.items;
      } else if (rawData.id || rawData.transaction_number) {
        items = [];
      } else {
        items = [rawData];
      }
    } else if (typeof response === 'object') {
      headerData = response;
      if (Array.isArray(response.lines)) {
        items = response.lines;
      }
    }

    const first = headerData.id || headerData.transaction_number ? headerData : (items[0] || headerData);
    if (!first || (!first.id && !first.transaction_number)) return null;

    const txnStatus = (first.status || headerData.status || 'completed').toLowerCase();
    const validItems = items.filter(item => item && (item.product_id || item.line_id || item.product_name || item.unit_price !== undefined));

    const lines: PosTransactionLine[] = validItems.map((item, idx) => {
      const qty = parseFloat(item.quantity) || 1;
      const unitPrice = parseFloat(item.unit_price) || 0;
      const disc = parseFloat(item.discount_amount_2 || item.discount_amount || 0);
      const lineTotal = parseFloat(item.line_total || item.total_price) || (qty * unitPrice - disc);
      const lineSub = parseFloat(item.subtotal) || (qty * unitPrice);
      const lineTax = parseFloat(item.tax_amount) || Math.max(0, lineTotal - lineSub + disc);

      const parsedReturnedQty = parseFloat(item.returned_quantity);
      const returnedQty = !isNaN(parsedReturnedQty) && parsedReturnedQty > 0
        ? parsedReturnedQty
        : (txnStatus === 'refunded' ? qty : 0);

      const isAlreadyReturned = item.already_returned === true ||
        item.already_returned === 1 ||
        txnStatus === 'refunded' ||
        (returnedQty >= qty && qty > 0);

      const parsedRefundAmt = parseFloat(item.refund_amount);
      const refundAmt = !isNaN(parsedRefundAmt) && parsedRefundAmt > 0
        ? parsedRefundAmt
        : (isAlreadyReturned ? lineTotal : (qty > 0 ? (returnedQty * (lineTotal / qty)) : 0));

      const lineId = coerceEntityId(item.line_id ?? item.id, idx + 1)!;
      const txnId = coerceEntityId(
        first.transaction_id ?? first.id ?? headerData.id,
        ''
      )!;

      return {
        id: lineId,
        line_id: lineId,
        transaction_id: txnId,
        product_id: Number(item.product_id) || 0,
        product_name: item.product_name || `Product #${item.product_id}`,
        product_sku: item.sku || item.product_sku || '',
        product_variant_id: item.product_variant_id || null,
        quantity: qty,
        returned_quantity: returnedQty,
        already_returned: isAlreadyReturned,
        refund_amount: parseFloat(refundAmt.toFixed(2)),
        unit_price: unitPrice,
        subtotal: lineSub,
        discount_amount: disc,
        tax_amount: lineTax,
        line_total: lineTotal,
        scanned_barcode: item.scanned_barcode || item.barcode || null,
        batch_number: item.batch_number || null,
        serial_number: item.serial_number || null,
        uom_id: item.uom_id || null,
        line_number: item.line_number || idx + 1,
        cost_price: parseFloat(item.cost_price || item.unit_cost || 0),
        metadata: item.metadata || {}
      };
    });

    const totalAmount = parseFloat(first.total_amount || headerData.total_amount) || lines.reduce((acc, l) => acc + l.line_total, 0);
    let discountAmount = parseFloat(first.discount_amount || headerData.discount_amount) || lines.reduce((acc, l) => acc + l.discount_amount, 0);
    let subtotal = parseFloat(first.subtotal || headerData.subtotal) || 0;
    let taxAmount = parseFloat(first.tax_amount || headerData.tax_amount) || 0;

    if (subtotal === 0) {
      subtotal = lines.reduce((acc, l) => acc + (l.quantity * l.unit_price), 0);
    }

    if (taxAmount === 0 && totalAmount > (subtotal - discountAmount)) {
      taxAmount = parseFloat((totalAmount - (subtotal - discountAmount)).toFixed(2));
    }

    const calculatedLineRefundTotal = lines.reduce((acc, l) => acc + (l.refund_amount || 0), 0);
    const parsedTotalRefund = parseFloat(first.total_refund_amount || first.refund_amount || headerData.total_refund_amount || headerData.refund_amount);
    const totalRefundAmount = !isNaN(parsedTotalRefund) && parsedTotalRefund > 0
      ? parsedTotalRefund
      : (txnStatus === 'refunded' ? totalAmount : calculatedLineRefundTotal);

    const transaction: PosTransaction = {
      id: coerceEntityId(first.id ?? headerData.id, '')!,
      store_id: first.store_id || 1,
      cashier_id: first.cashier_id || 1,
      cashier_session_id: coerceEntityId(first.cashier_session_id ?? headerData.cashier_session_id, '')!,
      customer_id: coerceEntityId(first.customer_id ?? headerData.customer_id, null),
      pos_terminal_id: first.pos_terminal_id || 1,
      transaction_number: first.transaction_number,
      transaction_date: first.transaction_date,
      transaction_type: first.transaction_type || 'retail',
      subtotal: parseFloat(subtotal.toFixed(2)),
      discount_amount: parseFloat(discountAmount.toFixed(2)),
      tax_amount: parseFloat(taxAmount.toFixed(2)),
      total_amount: parseFloat(totalAmount.toFixed(2)),
      total_refund_amount: parseFloat(totalRefundAmount.toFixed(2)),
      refund_amount: parseFloat(totalRefundAmount.toFixed(2)),
      total_cost: parseFloat(first.total_cost || headerData.total_cost) || 0,
      amount_paid: parseFloat(first.amount_paid || headerData.amount_paid || first.total_amount) || totalAmount,
      change_given: parseFloat(first.change_given || headerData.change_given) || 0,
      status: first.status || headerData.status || 'completed',
      price_list_id: first.price_list_id || headerData.price_list_id || null,
      sales_order_id: first.sales_order_id || headerData.sales_order_id || null,
      source_cart_id: first.source_cart_id || headerData.source_cart_id || null,
      voided_by: first.voided_by || headerData.voided_by || null,
      voided_at: first.voided_at || headerData.voided_at || null,
      void_reason: first.void_reason || headerData.void_reason || null,
      metadata: first.metadata || headerData.metadata || {},
      created_at: first.transaction_date || first.created_at || headerData.created_at,
      lines: lines,
      session_number: first.session_number || headerData.session_number || '',
      store_name: first.store_name || headerData.store_name,
      customer_name: first.customer_name || headerData.customer_name || 'Walk-in Customer',
      customer_phone: first.customer_phone || headerData.customer_phone || '-',
      cashier_name: first.cashier_name || headerData.cashier_name || `Cashier #${first.cashier_id || headerData.cashier_id || 1}`,
      cashier_code: first.cashier_code || headerData.cashier_code || '',
      terminal_name: first.terminal_name || headerData.terminal_name || `Terminal #${first.pos_terminal_id || headerData.pos_terminal_id || 1}`,
      payment_method: first.payment_method || headerData.payment_method || 'Cash'
    };
    return transaction;
  }

  /**
   * GET /api/pos/transactions/{id}/payment-summary
   */
  async getTransactionPaymentSummary(id: ApiEntityId): Promise<any> {
    const url = `${this.apiUrl}/api/pos/transactions/${toApiPathId(id)}/payment-summary`;
    try {
      return await firstValueFrom(this.http.get<any>(url));
    } catch (error) {
      console.error('Error fetching payment summary:', error);
      return null;
    }
  }

  /**
   * GET /api/pos/transactions/{id}/payments
   */
  async getTransactionPayments(id: ApiEntityId): Promise<PosPaymentDetail[]> {
    const url = `${this.apiUrl}/api/pos/transactions/${toApiPathId(id)}/payments`;
    try {
      const response = await firstValueFrom(this.http.get<any>(url));
      if (response && Array.isArray(response.data)) return response.data;
      if (Array.isArray(response)) return response;
      return [];
    } catch (error) {
      console.error('Error fetching payments:', error);
      return [];
    }
  }

  /**
   * POST /api/pos/transactions/{id}/void
   * Void a POS transaction
   */
  async voidTransaction(id: ApiEntityId, reason?: string, voidedBy: number = 1): Promise<any> {
    const url = `${this.apiUrl}/api/pos/transactions/${toApiPathId(id)}/void`;
    const payload = {
      void_reason: reason || 'Voided by manager from Backoffice',
      voided_by: voidedBy,
      voided_at: new Date().toISOString()
    };


    console.log('🔵 Voiding POS transaction:', id, 'Payload:', payload);
    const response = await firstValueFrom(this.http.post<any>(url, payload));
    console.log('✅ Transaction voided successfully');
    return response;
  }

  /**
   * POST /api/pos/returns
   * Process a sales return / refund for a POS transaction
   */
  async returnTransaction(payloadOrId: any, maybePayload?: any, authToken?: string): Promise<any> {
    let payload: any;
    let token: string | undefined;

    if (typeof maybePayload === 'string') {
      payload = payloadOrId;
      token = maybePayload;
    } else if (maybePayload !== undefined) {
      payload = maybePayload;
      token = authToken;
    } else {
      payload = payloadOrId;
      token = authToken;
    }

    if (!token) {
      token = sessionStorage.getItem('supervisor_authorization_token') || undefined;
    }

    const url = `${this.apiUrl}/api/pos/returns`;
    console.log('🔄 Processing POS return:', url, 'Payload:', payload, 'AuthToken:', token ? '[PRESENT]' : '[NONE]');

    let headers = new HttpHeaders();
    if (token) {
      headers = headers.set('X-Authorization-Token', token);
    }

    const response = await firstValueFrom(this.http.post<any>(url, payload, { headers }));
    return response;
  }
}
