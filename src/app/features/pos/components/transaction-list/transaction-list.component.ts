import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { StoreService, StoreData } from '../../../../core/services/store.service';
import { PosTransactionService, PosTransaction } from '../../../../core/services/pos-transaction.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { environment } from '../../../../../environments/environment';

@Component({
  selector: 'app-transaction-list',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './transaction-list.component.html',
  styleUrl: './transaction-list.component.scss'
})
export class TransactionListComponent implements OnInit, OnDestroy {
  submenuId = 21;
  submenuName = 'Transaction List';
  submenuCode = 'transaction_list';

  // Global Store State
  public selectedStore: StoreData | null = null;

  // Cashiers filter state
  public cashiersList: any[] = [];
  public selectedCashierId: number | 'all' = 'all';

  // Transactions state
  public transactions: PosTransaction[] = [];
  public filteredTransactions: PosTransaction[] = [];
  public isLoading: boolean = false;

  // Filters
  public searchKeyword: string = '';
  public statusFilter: string = 'all'; // all, completed, voided, refunded, pending
  public typeFilter: string = 'all';   // all, retail, wholesale
  public dateFilter: string = 'all';   // all, today, yesterday, last7, last30

  // Modals state
  public selectedTransaction: PosTransaction | null = null;
  public isFetchingFullDetails: boolean = false;

  public voidingTransaction: PosTransaction | null = null;
  public voidReason: string = 'Customer Cancellation / Mind Change';
  public isVoiding: boolean = false;

  private storeSub: Subscription | null = null;

  constructor(
    private storeService: StoreService,
    private posTransactionService: PosTransactionService,
    private toastyService: ToastyService,
    private http: HttpClient
  ) {}

  ngOnInit(): void {
    // Subscribe to store changes from the header StoreService
    this.storeSub = this.storeService.storeData$.subscribe(store => {
      this.selectedStore = store;
      if (store && store.id) {
        this.loadStoreCashiers(store.id);
        this.loadTransactions();
      } else {
        this.loadTransactions();
      }
    });
  }

  ngOnDestroy(): void {
    if (this.storeSub) {
      this.storeSub.unsubscribe();
    }
  }

  async loadStoreCashiers(storeId: number): Promise<void> {
    try {
      // 1. Fetch store users
      const usersUrl = `${environment.baseUrl}/api/users/store/${storeId}`;
      const usersRes: any = await this.http.get(usersUrl).toPromise();
      const users = Array.isArray(usersRes) ? usersRes : (usersRes?.data || usersRes?.users || []);
      const userMap = new Map<any, any>(users.map((u: any) => [u.id, u]));

      // 2. Fetch cashiers
      const cashiersUrl = `${environment.baseUrl}/api/cashiers/store/${storeId}`;
      const cashiersRes: any = await this.http.get(cashiersUrl).toPromise();
      const cashiers = Array.isArray(cashiersRes) ? cashiersRes : (cashiersRes?.data || []);

      this.cashiersList = cashiers.map((c: any) => {
        const u = userMap.get(c.user_id) as any;
        return {
          ...c,
          username: u ? u.username : `User #${c.user_id}`
        };
      });
    } catch (e) {
      console.warn('Error loading store cashiers for filter:', e);
      this.cashiersList = [];
    }
  }

  async loadTransactions(): Promise<void> {
    this.isLoading = true;
    this.transactions = [];
    this.filteredTransactions = [];

    try {
      const storeId = this.selectedStore?.id || 1;

      const data = await this.posTransactionService.getStoreTransactions(storeId);
      
      // Render initial transactions list
      this.transactions = data;
      this.applyFilters();

      // Parallel enrichment: Fetch full details for each transaction to populate customer_name & session info
      const enrichedPromises = data.map(async (t) => {
        try {
          const fullDetails = await this.posTransactionService.getTransactionFull(t.id);
          if (fullDetails) {
            return {
              ...t,
              ...fullDetails,
              customer_name: fullDetails.customer_name || t.customer_name || 'Walk-in Customer'
            };
          }
        } catch (e) {
          console.warn('Could not fetch full details for transaction', t.id, e);
        }
        return t;
      });

      const enrichedTransactions = await Promise.all(enrichedPromises);
      this.transactions = enrichedTransactions;
      this.applyFilters();
    } catch (error) {
      console.error('Error loading transactions:', error);
      this.toastyService.error('Failed to load transactions');
    } finally {
      this.isLoading = false;
    }
  }

  applyFilters(): void {
    const keyword = this.searchKeyword.toLowerCase().trim();
    let result = [...this.transactions];

    if (this.statusFilter !== 'all') {
      result = result.filter(t => (t.status || 'completed').toLowerCase() === this.statusFilter.toLowerCase());
    }

    if (this.typeFilter !== 'all') {
      result = result.filter(t => (t.transaction_type || 'retail').toLowerCase() === this.typeFilter.toLowerCase());
    }

    if (this.selectedCashierId !== 'all') {
      result = result.filter(t => t.cashier_id === Number(this.selectedCashierId));
    }

    if (this.dateFilter !== 'all') {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

      result = result.filter(t => {
        const trxDate = new Date(this.getUtcDate(t.transaction_date || t.created_at));
        const dayOnly = new Date(trxDate.getFullYear(), trxDate.getMonth(), trxDate.getDate());

        if (this.dateFilter === 'today') {
          return dayOnly.getTime() === today.getTime();
        } else if (this.dateFilter === 'yesterday') {
          const yest = new Date(today);
          yest.setDate(today.getDate() - 1);
          return dayOnly.getTime() === yest.getTime();
        } else if (this.dateFilter === 'last7') {
          const d7 = new Date(today);
          d7.setDate(today.getDate() - 7);
          return dayOnly >= d7;
        } else if (this.dateFilter === 'last30') {
          const d30 = new Date(today);
          d30.setDate(today.getDate() - 30);
          return dayOnly >= d30;
        }
        return true;
      });
    }

    if (keyword) {
      result = result.filter(t => 
        (t.transaction_number && t.transaction_number.toLowerCase().includes(keyword)) ||
        (t.customer_name && t.customer_name.toLowerCase().includes(keyword)) ||
        (t.cashier_name && t.cashier_name.toLowerCase().includes(keyword)) ||
        (t.cashier_code && t.cashier_code.toLowerCase().includes(keyword)) ||
        (t.sales_order_id && t.sales_order_id.toLowerCase().includes(keyword)) ||
        (t.payment_method && t.payment_method.toLowerCase().includes(keyword))
      );
    }

    this.filteredTransactions = result.sort((a, b) => {
      const dA = this.getUtcDate(a.transaction_date || a.created_at).getTime();
      const dB = this.getUtcDate(b.transaction_date || b.created_at).getTime();
      return dB - dA;
    });
  }

  // --- Computed Metrics ---

  get totalRevenue(): number {
    return this.filteredTransactions
      .filter(t => t.status !== 'voided')
      .reduce((sum, t) => sum + (t.total_amount || 0), 0);
  }

  get completedCount(): number {
    return this.filteredTransactions.filter(t => t.status !== 'voided').length;
  }

  get avgOrderValue(): number {
    const validCount = this.completedCount;
    return validCount > 0 ? this.totalRevenue / validCount : 0;
  }

  get totalDiscounts(): number {
    return this.filteredTransactions.reduce((sum, t) => sum + (t.discount_amount || 0), 0);
  }

  get voidedCount(): number {
    return this.filteredTransactions.filter(t => t.status === 'voided').length;
  }

  get voidedAmount(): number {
    return this.filteredTransactions
      .filter(t => t.status === 'voided')
      .reduce((sum, t) => sum + (t.total_amount || 0), 0);
  }

  // --- Details Modal ---

  async openDetails(trx: PosTransaction): Promise<void> {
    this.selectedTransaction = trx;
    this.isFetchingFullDetails = true;

    try {
      const full = await this.posTransactionService.getTransactionFull(trx.id);
      if (full) {
        this.selectedTransaction = {
          ...trx,
          ...full,
          lines: full.lines && full.lines.length > 0 ? full.lines : (trx.lines || [])
        };
      }
    } catch (e) {
      console.warn('Using existing line items:', e);
    } finally {
      this.isFetchingFullDetails = false;
    }
  }

  closeDetails(): void {
    this.selectedTransaction = null;
  }

  // --- Void Modal ---

  openVoidModal(trx: PosTransaction, event?: Event): void {
    if (event) {
      event.stopPropagation();
    }
    if (trx.status === 'voided') {
      this.toastyService.info('This transaction is already voided');
      return;
    }
    this.voidingTransaction = trx;
    this.voidReason = 'Customer Cancellation / Mind Change';
  }

  closeVoidModal(): void {
    this.voidingTransaction = null;
    this.isVoiding = false;
  }

  async confirmVoid(): Promise<void> {
    if (!this.voidingTransaction) return;

    this.isVoiding = true;
    try {
      await this.posTransactionService.voidTransaction(
        this.voidingTransaction.id, 
        this.voidReason
      );

      this.voidingTransaction.status = 'voided';
      this.voidingTransaction.voided_at = new Date().toISOString();
      this.voidingTransaction.void_reason = this.voidReason;

      const foundIndex = this.transactions.findIndex(t => t.id === this.voidingTransaction?.id);
      if (foundIndex !== -1) {
        this.transactions[foundIndex].status = 'voided';
        this.transactions[foundIndex].voided_at = new Date().toISOString();
        this.transactions[foundIndex].void_reason = this.voidReason;
      }

      this.applyFilters();
      this.toastyService.success(`Transaction ${this.voidingTransaction.transaction_number} voided successfully!`);

      if (this.selectedTransaction && this.selectedTransaction.id === this.voidingTransaction.id) {
        this.selectedTransaction.status = 'voided';
        this.selectedTransaction.voided_at = new Date().toISOString();
        this.selectedTransaction.void_reason = this.voidReason;
      }

      this.closeVoidModal();
    } catch (error) {
      console.error('Error voiding transaction:', error);
      this.toastyService.error('Failed to void transaction');
    } finally {
      this.isVoiding = false;
    }
  }

  // --- Export & Print ---

  exportToCsv(): void {
    if (this.filteredTransactions.length === 0) {
      this.toastyService.warning('No data to export');
      return;
    }

    const headers = [
      'Transaction Number',
      'Date & Time (Local)',
      'Store ID',
      'Cashier',
      'Customer',
      'Type',
      'Payment Method',
      'Subtotal (SAR)',
      'Discount (SAR)',
      'Tax (SAR)',
      'Total Amount (SAR)',
      'Status'
    ];

    const rows = this.filteredTransactions.map(t => [
      `"${t.transaction_number || ''}"`,
      `"${this.formatUtcToLocal(t.transaction_date || t.created_at)}"`,
      `"${t.store_id}"`,
      `"${t.cashier_name || t.cashier_code || ''}"`,
      `"${t.customer_name || 'Walk-in Customer'}"`,
      `"${t.transaction_type || 'retail'}"`,
      `"${t.payment_method || 'Cash'}"`,
      (t.subtotal || 0).toFixed(2),
      (t.discount_amount || 0).toFixed(2),
      (t.tax_amount || 0).toFixed(2),
      (t.total_amount || 0).toFixed(2),
      `"${t.status || 'completed'}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' 
      + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `pos_transactions_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    this.toastyService.success('Transactions exported to CSV');
  }

  printReceipt(trx: PosTransaction, event?: Event): void {
    if (event) {
      event.stopPropagation();
    }

    const printWindow = window.open('', '_blank', 'width=400,height=600');
    if (!printWindow) {
      this.toastyService.error('Please allow popups to print receipt');
      return;
    }

    const linesHtml = (trx.lines || []).map(line => `
      <tr>
        <td style="padding: 4px 0;">${line.product_name}<br><small style="color: #666;">SKU: ${line.product_sku}</small></td>
        <td style="text-align: center;">${line.quantity}</td>
        <td style="text-align: right;">SAR ${line.unit_price.toFixed(2)}</td>
        <td style="text-align: right;">SAR ${line.line_total.toFixed(2)}</td>
      </tr>
    `).join('');

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Receipt - ${trx.transaction_number}</title>
        <style>
          body { font-family: monospace; font-size: 12px; padding: 15px; width: 280px; margin: 0 auto; }
          .header { text-align: center; margin-bottom: 12px; border-bottom: 1px dashed #000; padding-bottom: 8px; }
          .title { font-size: 16px; font-weight: bold; }
          table { width: 100%; border-collapse: collapse; margin-top: 8px; }
          th { border-bottom: 1px solid #000; text-align: left; padding-bottom: 4px; }
          .totals { margin-top: 10px; border-top: 1px dashed #000; padding-top: 8px; }
          .row { display: flex; justify-content: space-between; margin-bottom: 4px; }
          .bold { font-weight: bold; }
          .footer { text-align: center; margin-top: 15px; font-size: 10px; color: #555; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="title">NPOS BACKOFFICE</div>
          <div>Point of Sale Tax Invoice</div>
          <div>${trx.store_name || 'Main Store'}</div>
          <div>Trx #: ${trx.transaction_number}</div>
          <div>Date: ${this.formatUtcToLocal(trx.transaction_date || trx.created_at)}</div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th style="text-align: center;">Qty</th>
              <th style="text-align: right;">Price</th>
              <th style="text-align: right;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${linesHtml || '<tr><td colspan="4">Standard Transaction Line</td></tr>'}
          </tbody>
        </table>
        <div class="totals">
          <div class="row"><span>Subtotal:</span><span>SAR ${(trx.subtotal || 0).toFixed(2)}</span></div>
          <div class="row"><span>Discount:</span><span>SAR ${(trx.discount_amount || 0).toFixed(2)}</span></div>
          <div class="row"><span>Tax (15% VAT):</span><span>SAR ${(trx.tax_amount || 0).toFixed(2)}</span></div>
          <div class="row bold" style="font-size: 14px; margin-top: 4px;"><span>TOTAL:</span><span>SAR ${(trx.total_amount || 0).toFixed(2)}</span></div>
          <div class="row"><span>Payment Method:</span><span>${trx.payment_method || 'Cash'}</span></div>
          <div class="row"><span>Paid:</span><span>SAR ${(trx.amount_paid || trx.total_amount).toFixed(2)}</span></div>
          <div class="row"><span>Change:</span><span>SAR ${(trx.change_given || 0).toFixed(2)}</span></div>
        </div>
        ${trx.status === 'voided' ? '<div style="text-align:center; color:red; font-size:16px; font-weight:bold; margin-top:10px;">*** VOIDED TRANSACTION ***</div>' : ''}
        <div class="footer">
          Thank you for shopping with us!<br>
          VAT No: 310000000000003
        </div>
        <script>
          window.onload = function() { window.print(); }
        </script>
      </body>
      </html>
    `;

    printWindow.document.write(htmlContent);
    printWindow.document.close();
  }

  // --- UTC to Local Time Helpers ---

  public getUtcDate(dateStr?: string | null): Date {
    if (!dateStr) return new Date();
    try {
      let utcIso = dateStr.trim();
      if (!utcIso.endsWith('Z') && !/[+-]\d{2}:\d{2}$/.test(utcIso)) {
        utcIso += 'Z';
      }
      return new Date(utcIso);
    } catch (e) {
      return new Date(dateStr);
    }
  }

  formatDate(dateStr?: string | null): string {
    if (!dateStr) return '-';
    try {
      const date = this.getUtcDate(dateStr);
      if (isNaN(date.getTime())) return dateStr;
      return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
    } catch (e) {
      return dateStr;
    }
  }

  formatTime(dateStr?: string | null): string {
    if (!dateStr) return '-';
    try {
      const date = this.getUtcDate(dateStr);
      if (isNaN(date.getTime())) return dateStr;
      return date.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    } catch (e) {
      return dateStr;
    }
  }

  formatDateTimeFull(dateStr?: string | null): string {
    if (!dateStr) return '-';
    return `${this.formatDate(dateStr)} ${this.formatTime(dateStr)}`;
  }

  formatUtcToLocal(dateStr?: string | null): string {
    if (!dateStr) return '-';
    try {
      const date = this.getUtcDate(dateStr);
      if (isNaN(date.getTime())) return dateStr;

      const datePart = date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });

      const timePart = date.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });

      return `${datePart} ${timePart}`;
    } catch (e) {
      return dateStr;
    }
  }

  getStatusBadgeClass(status?: string): string {
    const s = (status || 'completed').toLowerCase();
    switch (s) {
      case 'completed':
      case 'paid':
        return 'bg-emerald-50 text-emerald-800 border-emerald-100';
      case 'voided':
      case 'cancelled':
        return 'bg-rose-50 text-rose-800 border-rose-100';
      case 'refunded':
        return 'bg-amber-50 text-amber-800 border-amber-100';
      case 'pending':
        return 'bg-slate-50 text-slate-700 border-slate-200';
      default:
        return 'bg-gray-50 text-gray-700 border-gray-200';
    }
  }

  getPaymentMethodIcon(method?: string): string {
    const m = (method || 'cash').toLowerCase();
    if (m.includes('cash')) return 'fa-money-bill-wave text-emerald-600';
    if (m.includes('mada')) return 'fa-credit-card text-sky-600';
    if (m.includes('card') || m.includes('visa') || m.includes('master')) return 'fa-credit-card text-sky-700';
    if (m.includes('apple')) return 'fa-mobile-alt text-slate-800';
    return 'fa-receipt text-gray-600';
  }
}
