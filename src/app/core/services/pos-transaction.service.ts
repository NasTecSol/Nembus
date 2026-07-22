import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface PosTransactionLine {
  id: number;
  transaction_id: number;
  product_id: number;
  product_name: string;
  product_sku: string;
  product_variant_id: number | null;
  quantity: number;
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
  metadata: any;
}

export interface PosTransaction {
  id: number;
  store_id: number;
  cashier_id: number;
  cashier_session_id: number;
  customer_id: number | null;
  pos_terminal_id: number;
  transaction_number: string;
  transaction_date: string;
  transaction_type: string | null;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  total_cost: number;
  amount_paid: number;
  change_given: number;
  status: string;
  price_list_id: number | null;
  sales_order_id: string | null;
  source_cart_id: string | null;
  voided_by: number | null;
  voided_at: string | null;
  metadata: any;
  created_at: string;
  lines: PosTransactionLine[];
}

@Injectable({
  providedIn: 'root'
})
export class PosTransactionService {
  private apiUrl = environment.baseUrl;

  constructor(private http: HttpClient) {}

  /**
   * GET /api/pos/transactions/by-cashier-session?cashier_id={id}
   */
  async getTransactionsByCashierSession(cashierId: number): Promise<PosTransaction[]> {
    const url = `${this.apiUrl}/api/pos/transactions/by-cashier-session?cashier_id=${cashierId}`;
    console.log('🔵 Fetching POS transactions for cashier:', cashierId, 'URL:', url);

    const response = await firstValueFrom(this.http.get<any>(url));

    let transactions: PosTransaction[] = [];

    if (response && Array.isArray(response.data)) {
      transactions = response.data;
    } else if (Array.isArray(response)) {
      transactions = response;
    }

    console.log('✅ Loaded', transactions.length, 'transactions');
    return transactions;
  }

  /**
   * GET /api/pos/transactions/{id}
   * Fetches full transaction details including populated customer info
   */
  async getTransactionById(transactionId: number): Promise<any> {
    const url = `${this.apiUrl}/api/pos/transactions/${transactionId}/full`;
    console.log('🔵 Fetching full POS transaction by ID:', transactionId, 'URL:', url);
    const response = await firstValueFrom(this.http.get<any>(url));
    return response;
  }
}
