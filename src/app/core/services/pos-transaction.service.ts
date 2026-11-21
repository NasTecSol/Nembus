import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface PosTransactionLine {
  id: string;
  line_id?: string;
  transaction_id: string;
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
  id?: string;
  transaction_id?: string;
  payment_method: string;
  amount: number;
  currency?: string;
  reference_code?: string;
  card_last_four?: string;
  status?: string;
  created_at?: string;
}

export interface PosTransaction {
  id: string;
  store_id: number;
  cashier_id: number;
  cashier_session_id: string;
  customer_id: string | null;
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
  sales_order_id: string | null;
  source_cart_id: string | null;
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
  async getStoreTransactions(storeId: number, page: number = 1, limit: number = 50): Promise<PaginatedPosTransactions> {
    const url = `${this.apiUrl}/api/pos/stores/${storeId}/transactions?page=${page}&limit=${limit}`;
    console.log(':large_blue_circle: Fetching POS transactions for store:', storeId, 'URL:', url);

    try {
      const response = await firstValueFrom(this.http.get<any>(url));
      let transactions: PosTransaction[] = [];
      let total_count = 0;
      let respPage = page;
      let respLimit = limit;
      let total_pages = 1;

      if (response && response.data && Array.isArray(response.data.data)) {
        // Expected format: { statusCode: 200, message: "...", data: { data: [...], total_count: 5, page: 1, limit: 50, total_pages: 1 } }
        transactions = response.data.data;
        total_count = response.data.total_count ?? transactions.length;
        respPage = response.data.page ?? page;
        respLimit = response.data.limit ?? limit;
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

      console.log(':white_check_mark: Loaded', transactions.length, 'real transactions for store', storeId, 'Total count:', total_count);
      return {
        data: transactions,
        total_count,
        page: respPage,
        limit: respLimit,
        total_pages
      };
    } catch (error) {
      console.error(':x: Error fetching store transactions from API:', error);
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
    console.log(':large_blue_circle: Fetching POS transactions for cashier:', cashierId, 'URL:', url);

    try {
      const response = await firstValueFrom(this.http.get<any>(url));
      let transactions: PosTransaction[] = [];

      if (response && Array.isArray(response.data)) {
        transactions = response.data;
      } else if (Array.isArray(response)) {
        transactions = response;
      }

      console.log(':white_check_mark: Loaded', transactions.length, 'transactions');
      return transactions;
    } catch (error) {
      console.error(':x: Error fetching cashier transactions:', error);
      return [];
    }
  }

  /**
   * GET /api/pos/transactions/{id}/full
   * Get POS transaction with lines
   */
  async getTransactionFull(id: string): Promise<PosTransaction | null> {
    const url = `${this.apiUrl}/api/pos/transactions/${id}/full`;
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
    let headerObj: any = null;

    if (response && response.data && typeof response.data === 'object' && !Array.isArray(response.data)) {
      headerObj = response.data;
      if (Array.isArray(response.data.lines)) {
        items = response.data.lines;
      }
    } else if (response && Array.isArray(response.data)) {
      items = response.data;
    } else if (Array.isArray(response)) {
      items = response;
    } else if (typeof response === 'object' && (response.transaction_number || response.lines)) {
      headerObj = response;
      if (Array.isArray(response.lines)) {
        items = response.lines;
      }
    }

    const first = headerObj || (items.length > 0 ? items[0] : null);
    if (!first || (!first.id && !first.transaction_number)) {
      return null;
    }

    const txnStatus = (first.status || 'completed').toLowerCase();

    // Filter out dummy/empty items that don't represent products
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

      return {
        id: String(item.line_id || item.id || ''),
        line_id: String(item.line_id || item.id || ''),
        transaction_id: String(first.id || ''),
        product_id: item.product_id,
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

    const totalAmount = parseFloat(first.total_amount) || lines.reduce((acc, l) => acc + l.line_total, 0);
    let discountAmount = parseFloat(first.discount_amount) || lines.reduce((acc, l) => acc + l.discount_amount, 0);
    let subtotal = parseFloat(first.subtotal) || 0;
    let taxAmount = parseFloat(first.tax_amount) || 0;

    if (subtotal === 0) {
      subtotal = lines.reduce((acc, l) => acc + (l.quantity * l.unit_price), 0);
    }

    if (taxAmount === 0 && totalAmount > (subtotal - discountAmount)) {
      taxAmount = parseFloat((totalAmount - (subtotal - discountAmount)).toFixed(2));
    }

    const calculatedLineRefundTotal = lines.reduce((acc, l) => acc + (l.refund_amount || 0), 0);
    const parsedTotalRefund = parseFloat(first.total_refund_amount || first.refund_amount);
    const totalRefundAmount = !isNaN(parsedTotalRefund) && parsedTotalRefund > 0
      ? parsedTotalRefund
      : (txnStatus === 'refunded' ? totalAmount : calculatedLineRefundTotal);

    const transaction: PosTransaction = {
      id: String(first.id || ''),
      store_id: first.store_id || 1,
      cashier_id: first.cashier_id || 1,
      cashier_session_id: String(first.cashier_session_id || ''),
      customer_id: first.customer_id ? String(first.customer_id) : null,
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
      total_cost: parseFloat(first.total_cost) || 0,
      amount_paid: parseFloat(first.amount_paid || first.total_amount) || totalAmount,
      change_given: parseFloat(first.change_given) || 0,
      status: first.status || 'completed',
      price_list_id: first.price_list_id || null,
      sales_order_id: first.sales_order_id || null,
      source_cart_id: first.source_cart_id || null,
      voided_by: first.voided_by || null,
      voided_at: first.voided_at || null,
      void_reason: first.void_reason || null,
      metadata: first.metadata || {},
      created_at: first.transaction_date || first.created_at,
      lines: lines,
      session_number: first.session_number || '',
      store_name: first.store_name,
      customer_name: first.customer_name || 'Walk-in Customer',
      customer_phone: first.customer_phone || '-',
      cashier_name: first.cashier_name || `Cashier #${first.cashier_id}`,
      cashier_code: first.cashier_code || '',
      terminal_name: first.terminal_name || `Terminal #${first.pos_terminal_id}`,
      payment_method: first.payment_method || 'Cash'
    };

    return transaction;
  }

  /**
   * GET /api/pos/transactions/{id}/payment-summary
   */
  async getTransactionPaymentSummary(id: string): Promise<any> {
    const url = `${this.apiUrl}/api/pos/transactions/${id}/payment-summary`;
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
  async getTransactionPayments(id: string): Promise<PosPaymentDetail[]> {
    const url = `${this.apiUrl}/api/pos/transactions/${id}/payments`;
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
  async voidTransaction(id: string, reason?: string, voidedBy: number = 1): Promise<any> {
    const url = `${this.apiUrl}/api/pos/transactions/${id}/void`;
    const payload = {
      void_reason: reason || 'Voided by manager from Backoffice',
      voided_by: voidedBy,
      voided_at: new Date().toISOString()
    };

    console.log(':large_blue_circle: Voiding POS transaction:', id, 'Payload:', payload);
    const response = await firstValueFrom(this.http.post<any>(url, payload));
    console.log(':white_check_mark: Transaction voided successfully');
    return response;
  }
}
