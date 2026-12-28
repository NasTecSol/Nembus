import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { StoreService, StoreData } from '../../../../core/services/store.service';
import { PosTransactionService, PosTransaction, PosTransactionLine, PosPaymentDetail } from '../../../../core/services/pos-transaction.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { environment } from '../../../../../environments/environment';
import { CurrencyService } from '../../../../core/services/currency.service';

@Component({
  selector: 'app-transaction-list',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './transaction-list.component.html',
  styleUrl: './transaction-list.component.scss'
})
export class TransactionListComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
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

  // Pagination state
  public currentPage: number = 1;
  public pageSize: number = 50;
  public totalCount: number = 0;
  public totalPages: number = 1;
  public pageSizeOptions: number[] = [10, 25, 50, 100];

  // Filters
  public searchKeyword: string = '';
  public statusFilter: string = 'all'; // all, completed, voided, refunded, pending
  public typeFilter: string = 'all';   // all, retail, wholesale
  public customFromDate = this.getTodayDate();
  public customToDate = this.getTodayDate();
  public readonly maxDate = this.getTodayDate();
  public invalidDateField: 'from' | 'to' | null = null;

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
      this.currentPage = 1;
      if (store && store.id) {
        this.loadStoreCashiers(store.id);
        this.loadTransactions(1);
      } else {
        this.loadTransactions(1);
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

  async loadTransactions(page: number = this.currentPage): Promise<void> {
    this.isLoading = true;
    this.currentPage = page;
    this.transactions = [];
    this.filteredTransactions = [];

    try {
      const storeId = this.selectedStore?.id || 1;

      const { fromDate, toDate } = this.getDateRange();
      const result = await this.posTransactionService.getStoreTransactions(
        storeId,
        this.currentPage,
        this.pageSize,
        fromDate,
        toDate,
      );
      
      this.transactions = result.data || [];
      this.totalCount = result.total_count ?? this.transactions.length;
      this.totalPages = result.total_pages || Math.max(1, Math.ceil(this.totalCount / (this.pageSize || 1)));
      this.currentPage = result.page || this.currentPage;

      this.applyFilters();
    } catch (error) {
      console.error('Error loading transactions:', error);
      this.toastyService.error('Failed to load transactions');
    } finally {
      this.isLoading = false;
    }
  }

  onPageChange(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.currentPage || this.isLoading) {
      return;
    }
    this.loadTransactions(page);
  }

  onPageSizeChange(newSize?: any): void {
    if (newSize) {
      this.pageSize = Number(newSize);
    }
    this.currentPage = 1;
    this.loadTransactions(1);
  }

  onDateRangeChange(changed: 'from' | 'to'): void {
    this.invalidDateField = null;
    if (changed === 'from' && this.customFromDate && !this.customToDate) {
      this.customToDate = this.customFromDate;
    }
    if (changed === 'to' && this.customToDate && !this.customFromDate) {
      this.customFromDate = this.customToDate;
    }
    if (this.customFromDate && this.customToDate && this.customFromDate > this.customToDate) {
      this.invalidDateField = changed;
      return;
    }
    const today = this.getTodayDate();
    if ((this.customFromDate && this.customFromDate > today) || (this.customToDate && this.customToDate > today)) {
      this.invalidDateField = this.customFromDate > today ? 'from' : 'to';
      return;
    }
    this.currentPage = 1;
    void this.loadTransactions(1);
  }

  resetDateRange(): void {
    const today = this.getTodayDate();
    this.customFromDate = today;
    this.customToDate = today;
    this.invalidDateField = null;
    this.currentPage = 1;
    void this.loadTransactions(1);
  }

  get startIndex(): number {
    if (this.totalCount === 0 || this.filteredTransactions.length === 0) return 0;
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  get endIndex(): number {
    if (this.totalCount === 0) return 0;
    return Math.min(this.currentPage * this.pageSize, this.totalCount);
  }

  get visiblePages(): (number | string)[] {
    const total = this.totalPages;
    const current = this.currentPage;

    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }

    const pages: (number | string)[] = [];
    pages.push(1);

    if (current > 3) {
      pages.push('...');
    }

    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);

    for (let i = start; i <= end; i++) {
      pages.push(i);
    }

    if (current < total - 2) {
      pages.push('...');
    }

    pages.push(total);
    return pages;
  }

  applyFilters(): void {
    const keyword = this.searchKeyword.toLowerCase().trim();
    let result = [...this.transactions];

    if (this.statusFilter !== 'all') {
      const sf = this.statusFilter.toLowerCase();
      if (sf === 'refunded') {
        result = result.filter(t => (t.status || '').toLowerCase() === 'refunded' || this.isRefunded(t));
      } else if (sf === 'partially_refunded') {
        result = result.filter(t => (t.status || '').toLowerCase() === 'partially_refunded' || (this.isRefunded(t) && !this.isFullyRefunded(t)));
      } else {
        result = result.filter(t => (t.status || 'completed').toLowerCase() === sf);
      }
    }

    if (this.typeFilter !== 'all') {
      result = result.filter(t => (t.transaction_type || 'retail').toLowerCase() === this.typeFilter.toLowerCase());
    }

    if (this.selectedCashierId !== 'all') {
      result = result.filter(t => t.cashier_id === Number(this.selectedCashierId));
    }

    if (keyword) {
      result = result.filter(t => 
        (t.transaction_number && t.transaction_number.toLowerCase().includes(keyword)) ||
        (t.customer_name && t.customer_name.toLowerCase().includes(keyword)) ||
        (t.cashier_name && t.cashier_name.toLowerCase().includes(keyword)) ||
        (t.cashier_code && t.cashier_code.toLowerCase().includes(keyword)) ||
        (t.sales_order_id && String(t.sales_order_id).toLowerCase().includes(keyword)) ||
        (this.getRawPaymentMethod(t).toLowerCase().includes(keyword)) ||
        this.getTransactionPayments(t).some(p => (p.payment_method || '').toLowerCase().includes(keyword))
      );
    }

    this.filteredTransactions = result.sort((a, b) => {
      const dateA = a.transaction_date || a.created_at;
      const dateB = b.transaction_date || b.created_at;
      const dA = dateA ? this.getUtcDate(dateA).getTime() : 0;
      const dB = dateB ? this.getUtcDate(dateB).getTime() : 0;
      return dB - dA;
    });
  }

  private getDateRange(): { fromDate?: string; toDate?: string } {
    return {
      fromDate: this.customFromDate || undefined,
      toDate: this.customToDate || undefined,
    };
  }

  private getTodayDate(): string {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  // --- Computed Metrics ---

  get totalRevenue(): number {
    return this.filteredTransactions
      .filter(t => t.status !== 'voided')
      .reduce((sum, t) => sum + this.getNetTotal(t), 0);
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

  get refundedCount(): number {
    return this.filteredTransactions.filter(t => this.isRefunded(t)).length;
  }

  get refundedAmount(): number {
    return this.filteredTransactions
      .filter(t => t.status !== 'voided')
      .reduce((sum, t) => sum + this.getTotalRefunded(t), 0);
  }

  // --- Refund & Return Helpers ---

  isRefunded(trx?: PosTransaction | null): boolean {
    if (!trx) return false;
    const s = (trx.status || '').toLowerCase();
    if (s === 'refunded' || s === 'partially_refunded') return true;
    if (trx.total_refund_amount && trx.total_refund_amount > 0) return true;
    if (trx.refund_amount && trx.refund_amount > 0) return true;
    if (trx.lines && trx.lines.some(l => l.already_returned || (l.returned_quantity && l.returned_quantity > 0))) return true;
    return false;
  }

  isFullyRefunded(trx?: PosTransaction | null): boolean {
    if (!trx) return false;
    const s = (trx.status || '').toLowerCase();
    if (s === 'refunded') return true;
    const total = trx.total_amount || 0;
    const refunded = this.getTotalRefunded(trx);
    return total > 0 && refunded >= total;
  }

  getTotalRefunded(trx?: PosTransaction | null): number {
    if (!trx) return 0;
    const s = (trx.status || '').toLowerCase();
    if (s === 'refunded') {
      return trx.total_refund_amount || trx.refund_amount || trx.total_amount || 0;
    }
    if (trx.total_refund_amount !== undefined && trx.total_refund_amount !== null && trx.total_refund_amount > 0) {
      return trx.total_refund_amount;
    }
    if (trx.refund_amount !== undefined && trx.refund_amount !== null && trx.refund_amount > 0) {
      return trx.refund_amount;
    }
    if (trx.lines && trx.lines.length > 0) {
      return trx.lines.reduce((acc, l) => {
        if (l.refund_amount !== undefined && l.refund_amount !== null && l.refund_amount > 0) {
          return acc + l.refund_amount;
        }
        if (l.already_returned) {
          return acc + l.line_total;
        }
        const retQty = l.returned_quantity || 0;
        if (retQty > 0 && l.quantity > 0) {
          return acc + (retQty * (l.line_total / l.quantity));
        }
        return acc;
      }, 0);
    }
    return 0;
  }

  getNetTotal(trx?: PosTransaction | null): number {
    if (!trx) return 0;
    if (trx.status === 'voided') return 0;
    if (this.isFullyRefunded(trx)) return 0;
    const total = trx.total_amount || 0;
    const refunded = this.getTotalRefunded(trx);
    return Math.max(0, parseFloat((total - refunded).toFixed(2)));
  }

  getReturnedQty(line: PosTransactionLine, trx?: PosTransaction | null): number {
    if (line.returned_quantity !== undefined && line.returned_quantity !== null && line.returned_quantity > 0) {
      return line.returned_quantity;
    }
    if (line.already_returned || trx?.status === 'refunded') {
      return line.quantity;
    }
    return 0;
  }

  getRemainingQty(line: PosTransactionLine, trx?: PosTransaction | null): number {
    return Math.max(0, line.quantity - this.getReturnedQty(line, trx));
  }

  isLineFullyRefunded(line: PosTransactionLine, trx?: PosTransaction | null): boolean {
    if (line.already_returned) return true;
    if (trx?.status === 'refunded') return true;
    const retQty = this.getReturnedQty(line, trx);
    return retQty >= line.quantity && line.quantity > 0;
  }

  isLinePartiallyRefunded(line: PosTransactionLine, trx?: PosTransaction | null): boolean {
    if (this.isLineFullyRefunded(line, trx)) return false;
    const retQty = this.getReturnedQty(line, trx);
    return retQty > 0 && retQty < line.quantity;
  }

  getReturnReference(trx?: PosTransaction | null): string {
    if (!trx) return '';
    return trx.metadata?.return_reference || trx.metadata?.return_id || trx.metadata?.return_transaction_number || '';
  }

  getReturnNotes(trx?: PosTransaction | null): string {
    if (!trx) return '';
    return trx.metadata?.return_reason || trx.metadata?.notes || trx.metadata?.refund_reason || '';
  }

  formatStatus(status?: string): string {
    if (!status) return 'Completed';
    return status.replace(/_/g, ' ');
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
          metadata: full.metadata && Object.keys(full.metadata).length > 0 ? full.metadata : trx.metadata,
          payments: full.payments && full.payments.length > 0 ? full.payments : trx.payments,
          payment_method: full.payment_method || trx.payment_method,
          lines: full.lines && full.lines.length > 0 ? full.lines : (trx.lines || [])
        };
      }
      if (this.getTransactionPayments(this.selectedTransaction).length === 0) {
        const fetchedPayments = await this.posTransactionService.getTransactionPayments(trx.id);
        if (fetchedPayments.length > 0 && this.selectedTransaction) {
          this.selectedTransaction = {
            ...this.selectedTransaction,
            payments: fetchedPayments
          };
        }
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
    if (this.isRefunded(trx)) {
      this.toastyService.warning('Refunded transactions cannot be voided');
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
      'Refunded Amount (SAR)',
      'Net Amount (SAR)',
      'Status'
    ];

    const rows = this.filteredTransactions.map(t => [
      `"${t.transaction_number || ''}"`,
      `"${this.formatUtcToLocal(t.transaction_date || t.created_at)}"`,
      `"${t.store_id}"`,
      `"${t.cashier_name || t.cashier_code || ''}"`,
      `"${t.customer_name || 'Walk-in Customer'}"`,
      `"${t.transaction_type || 'retail'}"`,
      `"${this.formatPaymentMethodDisplay(t)}"`,
      (t.subtotal || 0).toFixed(2),
      (t.discount_amount || 0).toFixed(2),
      (t.tax_amount || 0).toFixed(2),
      (t.total_amount || 0).toFixed(2),
      this.getTotalRefunded(t).toFixed(2),
      this.getNetTotal(t).toFixed(2),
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

    const linesHtml = (trx.lines || []).map(line => {
      const isLineRef = this.isLineFullyRefunded(line, trx);
      return `
        <tr style="${isLineRef ? 'text-decoration: line-through; color: #888;' : ''}">
          <td style="padding: 4px 0;">${line.product_name} ${isLineRef ? '<b style="color:red;">[REFUNDED]</b>' : ''}<br><small style="color: #666;">SKU: ${line.product_sku}</small></td>
          <td style="text-align: center;">${line.quantity}</td>
          <td style="text-align: right;">SAR ${line.unit_price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })}</td>
          <td style="text-align: right;">SAR ${line.line_total.toFixed(2)}</td>
        </tr>
      `;
    }).join('');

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
          ${this.isRefunded(trx) ? `
            <div class="row" style="color: red;"><span>Refunded:</span><span>-SAR ${this.getTotalRefunded(trx).toFixed(2)}</span></div>
            <div class="row bold" style="font-size: 14px; margin-top: 4px;"><span>NET TOTAL:</span><span>SAR ${this.getNetTotal(trx).toFixed(2)}</span></div>
          ` : ''}
          <div class="row"><span>Payment Method:</span><span>${this.formatPaymentMethodDisplay(trx)}</span></div>
          <div class="row"><span>Paid:</span><span>SAR ${(trx.amount_paid || trx.total_amount).toFixed(2)}</span></div>
          <div class="row"><span>Change:</span><span>SAR ${(trx.change_given || 0).toFixed(2)}</span></div>
        </div>
        ${this.isFullyRefunded(trx) ? '<div style="text-align:center; color:red; font-size:14px; font-weight:bold; margin-top:10px;">*** FULLY REFUNDED ***</div>' : ''}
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
        return 'bg-red-50 text-red-700 border-red-200';
      case 'refunded':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'partially_refunded':
        return 'bg-orange-50 text-orange-800 border-orange-200';
      case 'pending':
        return 'bg-slate-50 text-slate-700 border-slate-200';
      default:
        return 'bg-gray-50 text-gray-700 border-gray-200';
    }
  }

  getTransactionPayments(trx: PosTransaction | null | undefined): PosPaymentDetail[] {
    if (!trx) return [];
    if (Array.isArray(trx.payments) && trx.payments.length > 0) {
      return trx.payments;
    }
    const metaPayments = trx.metadata?.payments;
    if (Array.isArray(metaPayments) && metaPayments.length > 0) {
      return metaPayments;
    }
    return [];
  }

  getRawPaymentMethod(trx: PosTransaction | null | undefined): string {
    if (!trx) return '';
    if (trx.payment_method) return String(trx.payment_method).trim();
    if (trx.metadata?.payment_method) return String(trx.metadata.payment_method).trim();
    const payments = this.getTransactionPayments(trx);
    if (payments.length > 1) return 'partial';
    if (payments.length === 1 && payments[0].payment_method) {
      return String(payments[0].payment_method).trim();
    }
    return '';
  }

  isPartialPayment(trx: PosTransaction | null | undefined): boolean {
    const raw = this.getRawPaymentMethod(trx).toLowerCase();
    return raw === 'partial' || raw === 'split' || this.getTransactionPayments(trx).length > 1;
  }

  formatPaymentMethodDisplay(trx: PosTransaction): string {
    const raw = this.getRawPaymentMethod(trx);
    if (!raw) return '—';
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  }

  formatSinglePaymentLabel(method?: string): string {
    const m = (method || 'other').trim();
    return m.charAt(0).toUpperCase() + m.slice(1).toLowerCase();
  }

  getPaymentMethodIcon(method?: string): string {
    const m = (method || '').toLowerCase();
    if (m.includes('partial') || m.includes('split')) return 'fa-columns text-indigo-600';
    if (m.includes('cash')) return 'fa-money-bill-wave text-emerald-600';
    if (m.includes('mada')) return 'fa-credit-card text-sky-600';
    if (m.includes('card') || m.includes('visa') || m.includes('master')) return 'fa-credit-card text-sky-700';
    if (m.includes('apple')) return 'fa-mobile-alt text-slate-800';
    return 'fa-receipt text-gray-600';
  }
}
