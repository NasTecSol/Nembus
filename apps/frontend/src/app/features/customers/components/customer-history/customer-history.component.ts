import { Component, OnInit, OnDestroy, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ToastyService } from '../../../../core/services/toasty.service';
import { HttpClient, HttpParams } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';
import { Subject, Subscription, firstValueFrom } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { PosTransaction } from '../../../../core/services/pos-transaction.service';
import { ReceiptComponent } from '../receipt/receipt.component';

export interface CustomerHistoryProfile {
  id: string;
  customer_code: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  customer_type: string;
  price_list_id: number;
  credit_limit: number;
  outstanding_balance: number;
  loyalty_points: number;
  is_active: boolean;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  organization_id: number;

  // Simple computed helpers for UI
  avatarText: string;
  availableCredit: number;
  creditUsagePercent: number;
}

export interface PosTransactionLine {
  id: string;
  line_number: number | null;
  product_id: number;
  product_name: string;
  product_sku: string;
  quantity: number;
  unit_price: number;
  discount_amount: number;
  line_total: number;
  subtotal?: number;
  scanned_barcode: string | null;
  returned_quantity: number;
}

export interface PosTransactionItem {
  id: string;
  store_id: number;
  store_name?: string;
  cashier_id: number;
  cashier_code?: string;
  cashier_name?: string;
  cashier_session_id: string;
  customer_id: string | null;
  customer_name?: string;
  pos_terminal_id: number;
  pos_terminal_name?: string;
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
  metadata: Record<string, unknown>;
  created_at: string;
  lines: PosTransactionLine[];

  // Computed summary for UI rendering
  itemsSummary: string;
}

export interface ReturnItem {
  id: string;
  rmaNumber: string;
  date: string;
  originalTxn: string;
  reason: string;
  refundAmount: number;
  status: string;
}

export interface LoyaltyLedgerEntry {
  id: string;
  date: string;
  type: string;
  description: string;
  reference: string;
  points: number;
  balance: number;
}

export interface ArAgingBucket {
  current: number;
  days1To30: number;
  days31To60: number;
  days61To90: number;
  days90Plus: number;
}

@Component({
  selector: 'app-customer-history',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ReceiptComponent],
  templateUrl: './customer-history.component.html',
})
export class CustomerHistoryComponent implements OnInit, OnDestroy {

  @ViewChild(ReceiptComponent) receiptComponentRef?: ReceiptComponent;

  // Search and Directory State
  customers: CustomerHistoryProfile[] = [];
  customerSearchQuery: string = '';
  selectedFilter: 'all' | 'active' | 'inactive' = 'all';
  selectedCustomer: CustomerHistoryProfile | null = null;
  isLoading: boolean = false;
  isRefreshing: boolean = false;

  // Reactive search subject for customer directory
  private searchSubject = new Subject<string>();
  private searchSubscription?: Subscription;

  // Metrics & Aging State
  agingSchedule: ArAgingBucket = {
    current: 0,
    days1To30: 0,
    days31To60: 0,
    days61To90: 0,
    days90Plus: 0,
  };

  // Transactions Tab State
  activeTab: 'transactions' | 'returns' | 'loyalty' = 'transactions';
  selectedStoreFilter: string = 'ALL';
  txnSearchQuery: string = '';
  isLoadingTransactions: boolean = false;

  // Receipt Modal State
  selectedTransaction: PosTransactionItem | null = null;
  showReceiptModal: boolean = false;
  isPrintingThermal: boolean = false;
  isLoadingReceiptDetails: boolean = false;
  loadingReceiptTxnId: string | null = null;
  printingThermalTxnId: string | null = null;
  receiptToPrint: any = null;

  // Quick picker state
  isCustomerPickerOpen: boolean = false;

  toggleCustomerPicker(): void {
    this.isCustomerPickerOpen = !this.isCustomerPickerOpen;
  }

  closeCustomerPicker(): void {
    this.isCustomerPickerOpen = false;
  }

  // Transactions list
  transactions: PosTransactionItem[] = [];
  returns: ReturnItem[] = [];
  loyaltyEntries: LoyaltyLedgerEntry[] = [];

  // Pagination for Transactions Table
  currentPage: number = 1;
  pageSize: number = 10;
  pageSizeOptions: number[] = [5, 10, 20, 50];

  // API Fetch limit for transactions
  transactionLimit: number = 20;
  readonly transactionLimitOptions: number[] = [20, 50, 100];

  private readonly apiUrl = environment.baseUrl;

  constructor(
    private readonly router: Router,
    private readonly toasty: ToastyService,
    private readonly http: HttpClient,
    private readonly translate: TranslateService,
  ) {}

  ngOnInit(): void {
    this.initSearchPipeline();
    this.fetchCustomers();
  }

  ngOnDestroy(): void {
    this.searchSubscription?.unsubscribe();
  }

  // Cache of all customers loaded from server
  private allCustomers: CustomerHistoryProfile[] = [];

  private initSearchPipeline(): void {
    this.searchSubscription = this.searchSubject
      .pipe(
        debounceTime(250),
        distinctUntilChanged()
      )
      .subscribe((query) => {
        this.executeSearch(query);
      });
  }

  onSearchChange(query: string): void {
    this.searchSubject.next(query);
  }

  fetchCustomers(): void {
    this.isLoading = true;
    const orgId = this.getOrganizationId();
    if (orgId === null) { this.isLoading = false; return; }

    this.http
      .get<any>(`${this.apiUrl}/api/customers`, { params: new HttpParams().set('organization_id', orgId) })
      .subscribe({
        next: (res) => {
          const apiList: any[] = res?.data ?? [];
          this.allCustomers = apiList.map((c, index) => this.mapApiCustomerToProfile(c, index));
          this.customers = [...this.allCustomers];

          // If a customer was already selected, maintain their reference
          if (this.selectedCustomer) {
            const matched = this.customers.find((c) => c.id === this.selectedCustomer?.id);
            if (matched) {
              this.selectedCustomer = matched;
            }
          } else if (this.customers.length > 0) {
            // Option A: Auto-select the first active customer or first customer on initial load
            const firstActive = this.customers.find((c) => c.is_active) || this.customers[0];
            this.selectCustomer(firstActive);
          }
          this.isLoading = false;
        },
        error: (err) => {
          console.error('Failed to fetch customers:', err);
          this.isLoading = false;
          this.toasty.error(this.translate.instant('CUSTOMER_HISTORY.MSG_CUSTOMERS_LOAD_FAILED'));
        },
      });
  }

  searchCustomers(query: string): void {
    this.searchSubject.next(query);
  }

  clearCustomerSearch(): void {
    this.customerSearchQuery = '';
    this.customers = [...this.allCustomers];
    if (this.selectedCustomer && !this.customers.some((c) => c.id === this.selectedCustomer?.id)) {
      this.customers.unshift(this.selectedCustomer);
    }
  }

  private executeSearch(query: string): void {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      this.customers = [...this.allCustomers];
      if (this.selectedCustomer && !this.customers.some((c) => c.id === this.selectedCustomer?.id)) {
        this.customers.unshift(this.selectedCustomer);
      }
      return;
    }

    // Fast instant search against cached list
    const localMatches = this.allCustomers.filter((c) => {
      return (
        c.name.toLowerCase().includes(trimmed) ||
        c.customer_code.toLowerCase().includes(trimmed) ||
        (c.phone && c.phone.toLowerCase().includes(trimmed)) ||
        (c.email && c.email.toLowerCase().includes(trimmed)) ||
        (c.address && c.address.toLowerCase().includes(trimmed))
      );
    });

    if (localMatches.length > 0) {
      this.customers = localMatches;
      // If currently selected customer isn't in matches, keep selected customer reference intact
      return;
    }

    // If no local match, query server endpoint as fallback
    this.isLoading = true;
    const orgId = this.getOrganizationId();

    this.http
      .get<any>(
        `${this.apiUrl}/api/customers/search?organization_id=${orgId}&q=${encodeURIComponent(trimmed)}&limit=25`
      )
      .subscribe({
        next: (res) => {
          const apiList: any[] = res?.data ?? [];
          this.customers = apiList.map((c, index) => this.mapApiCustomerToProfile(c, index));

          // Ensure selected customer remains known
          if (this.selectedCustomer && !this.customers.some((c) => c.id === this.selectedCustomer?.id)) {
            const matched = this.allCustomers.find((c) => c.id === this.selectedCustomer?.id);
            if (matched) {
              this.selectedCustomer = matched;
            }
          }
          this.isLoading = false;
        },
        error: (err) => {
          console.error('Customer search failed:', err);
          this.customers = [];
          this.isLoading = false;
        },
      });
  }

  private mapApiCustomerToProfile(c: any, index: number): CustomerHistoryProfile {
    const rawOutstanding = parseFloat(c.outstanding_balance || '0');
    const rawLimit = parseFloat(c.credit_limit || '0');
    const headroom = Math.max(0, rawLimit - rawOutstanding);
    const usagePercent = rawLimit > 0 ? Math.min(100, Math.round((rawOutstanding / rawLimit) * 100)) : 0;

    const initials = (c.name || 'CU')
      .split(' ')
      .filter(Boolean)
      .map((n: string) => n[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();

    return {
      id: String(c.id ?? ''),
      customer_code: c.customer_code || `CUST-${String(index + 1).padStart(5, '0')}`,
      name: c.name || 'Unnamed Customer',
      email: c.email ?? null,
      phone: c.phone ?? null,
      address: c.address ?? null,
      customer_type: c.customer_type || 'regular',
      price_list_id: Number(c.price_list_id || 0),
      credit_limit: rawLimit,
      outstanding_balance: rawOutstanding,
      loyalty_points: parseFloat(c.loyalty_points || '0'),
      is_active: Boolean(c.is_active),
      metadata: c.metadata || {},
      created_at: c.created_at,
      updated_at: c.updated_at,
      organization_id: Number(c.organization_id || 1),

      avatarText: initials || 'CU',
      availableCredit: headroom,
      creditUsagePercent: usagePercent,
    };
  }

  private getOrganizationId(): number | null {
    const valid = (v: unknown): number | null => {
      const n = Number(v);
      return Number.isInteger(n) && n > 0 ? n : null;
    };
    try {
      const storeData = JSON.parse(localStorage.getItem('store_data') ?? '{}');
      const fromStore = valid(storeData?.organization_id);
      if (fromStore) return fromStore;
      const rawDecoded = localStorage.getItem('decoded');
      if (rawDecoded) return valid(JSON.parse(rawDecoded)?.organization_id);
    } catch { /* fall through */ }
    return null;
  }

  // ══════════════════════════════════════════════════════════════
  // Selection & Transactions
  // ══════════════════════════════════════════════════════════════

  // Cache maps for Store names, Cashier names, and Terminal names
  private readonly storeNames = new Map<number, string>();
  private readonly cashierNames = new Map<number, string>();
  private readonly terminalNames = new Map<number, string>();

  selectCustomer(customer: CustomerHistoryProfile): void {
    this.selectedCustomer = customer;
    this.isCustomerPickerOpen = false;
    this.currentPage = 1;
    if (!this.customers.some((c) => c.id === customer.id)) {
      this.customers.unshift(customer);
    }
    this.loadTransactionsForSelectedCustomer();
  }

  loadTransactionsForSelectedCustomer(): Promise<void> {
    if (!this.selectedCustomer) {
      this.transactions = [];
      this.returns = [];
      this.loyaltyEntries = [];
      return Promise.resolve();
    }

    const customerId = this.selectedCustomer.id;
    this.isLoadingTransactions = true;

    this.returns = [];
    this.loyaltyEntries = [];
    this.loadLoyaltyBalance(customerId);

    return this.getCustomerTransactions(customerId, 1, this.transactionLimit)
      .then(async (txns: PosTransaction[]) => {
        if (this.selectedCustomer?.id !== customerId) return;

        this.transactions = txns.map((t) => this.mapPosTransactionToItem(t));
        this.isLoadingTransactions = false;

        // Fetch store names, cashier names, and terminal names for unique IDs
        await this.resolveStoresAndCashiers(this.transactions);
      })
      .catch((err) => {
        console.error('Error fetching customer transactions:', err);
        if (this.selectedCustomer?.id === customerId) {
          this.transactions = [];
          this.isLoadingTransactions = false;
        }
      });
  }

  private loadLoyaltyBalance(customerId: string): void {
    this.http.get<any>(`${this.apiUrl}/api/customers/${customerId}/loyalty-balance`).subscribe({
      next: (res) => {
        if (this.selectedCustomer?.id !== customerId) return;
        const data = res?.data ?? res;
        const points = Number(data?.loyalty_points ?? 0);
        const tier = data?.loyalty_tier ? String(data.loyalty_tier) : '';
        this.loyaltyEntries = [
          {
            id: `${customerId}-balance`,
            date: new Date().toISOString().slice(0, 10),
            type: tier ? `BALANCE · ${tier}` : 'BALANCE',
            description: 'Current loyalty balance',
            reference: this.selectedCustomer?.customer_code || '',
            points,
            balance: points,
          },
        ];
      },
      error: (err) => {
        console.warn('Loyalty balance unavailable:', err);
        if (this.selectedCustomer?.id === customerId) {
          this.loyaltyEntries = [];
        }
      },
    });
  }

  onTransactionLimitChange(): void {
    if (this.selectedCustomer) {
      this.loadTransactionsForSelectedCustomer();
    }
  }

  async getCustomerTransactions(customerId: string, page: number = 1, limit: number = this.transactionLimit): Promise<PosTransaction[]> {
    const url = `${this.apiUrl}/api/pos/transactions/customer/${customerId}?page=${page}&limit=${limit}`;
    console.log('🔵 Fetching POS transactions for customer:', customerId, 'URL:', url);

    try {
      const response = await firstValueFrom(this.http.get<any>(url));
      const rawPayload = response?.data ?? response;

      let transactions: PosTransaction[] = [];

      if (response && response.data && Array.isArray(response.data.data)) {
        transactions = response.data.data;
      } else if (response && Array.isArray(response.data)) {
        transactions = response.data;
      } else if (Array.isArray(response)) {
        transactions = response;
      }

      console.log('✅ Loaded', transactions.length, 'transactions for customer', customerId);
      return transactions;
    } catch (error) {
      console.error('❌ Error fetching customer transactions:', error);
      return [];
    }
  }

  private async resolveStoresAndCashiers(transactions: PosTransactionItem[]): Promise<void> {
    const storeIds = Array.from(new Set(transactions.map((t) => t.store_id).filter(Boolean)));
    const cashierIds = Array.from(new Set(transactions.map((t) => t.cashier_id).filter(Boolean)));
    const terminalIds = Array.from(new Set(transactions.map((t) => t.pos_terminal_id).filter(Boolean)));

    const storePromises = storeIds.map((id) => this.fetchStoreName(id));
    const cashierPromises = cashierIds.map((id) => this.fetchCashierName(id));
    const terminalPromises = terminalIds.map((id) => this.fetchTerminalName(id));

    await Promise.all([...storePromises, ...cashierPromises, ...terminalPromises]);

    // Update transactions with fetched store_name, cashier_name, and pos_terminal_name
    for (const t of transactions) {
      if (t.store_id && this.storeNames.has(t.store_id)) {
        t.store_name = this.storeNames.get(t.store_id);
      }
      if (t.cashier_id && this.cashierNames.has(t.cashier_id)) {
        const name = this.cashierNames.get(t.cashier_id);
        t.cashier_name = name;
        t.cashier_code = name;
      }
      if (t.pos_terminal_id && this.terminalNames.has(t.pos_terminal_id)) {
        t.pos_terminal_name = this.terminalNames.get(t.pos_terminal_id);
      }
    }
  }

  private async fetchStoreName(storeId: number): Promise<string> {
    if (this.storeNames.has(storeId)) {
      return this.storeNames.get(storeId)!;
    }
    try {
      const res: any = await this.http.get<any>(`${this.apiUrl}/api/stores/${storeId}`).toPromise();
      const storeData = res?.data ?? res;
      const name = storeData?.name || storeData?.code || `Store #${storeId}`;
      this.storeNames.set(storeId, name);
      return name;
    } catch (err) {
      console.warn(`Failed to fetch store #${storeId}:`, err);
      const fallback = `Store #${storeId}`;
      this.storeNames.set(storeId, fallback);
      return fallback;
    }
  }

  private async fetchCashierName(cashierId: number): Promise<string> {
    if (this.cashierNames.has(cashierId)) {
      return this.cashierNames.get(cashierId)!;
    }
    try {
      const res: any = await this.http.get<any>(`${this.apiUrl}/api/cashiers/${cashierId}/limits`).toPromise();
      const cashierData = res?.data ?? res;
      const fullName = [cashierData?.first_name, cashierData?.last_name].filter(Boolean).join(' ').trim();
      const name = fullName || cashierData?.cashier_code || `Cashier #${cashierId}`;
      this.cashierNames.set(cashierId, name);
      return name;
    } catch (err) {
      console.warn(`Failed to fetch cashier #${cashierId}:`, err);
      const fallback = `Cashier #${cashierId}`;
      this.cashierNames.set(cashierId, fallback);
      return fallback;
    }
  }

  private async fetchTerminalName(terminalId: number): Promise<string> {
    if (this.terminalNames.has(terminalId)) {
      return this.terminalNames.get(terminalId)!;
    }
    try {
      const res: any = await this.http.get<any>(`${this.apiUrl}/api/pos/terminals/${terminalId}`).toPromise();
      const terminalData = res?.data ?? res;
      const name = terminalData?.terminal_name || terminalData?.terminal_code || `Terminal #${terminalId}`;
      this.terminalNames.set(terminalId, name);
      return name;
    } catch (err) {
      console.warn(`Failed to fetch terminal #${terminalId}:`, err);
      const fallback = `Terminal #${terminalId}`;
      this.terminalNames.set(terminalId, fallback);
      return fallback;
    }
  }

  getStoreDisplayName(storeId: number): string {
    return this.storeNames.get(storeId) || `Store #${storeId}`;
  }

  getCashierDisplayName(cashierId: number): string {
    return this.cashierNames.get(cashierId) || `Cashier #${cashierId}`;
  }

  getTerminalDisplayName(terminalId: number): string {
    return this.terminalNames.get(terminalId) || `Terminal #${terminalId}`;
  }

  private mapPosTransactionToItem(t: PosTransaction): PosTransactionItem {
    const itemsCount = t.lines ? t.lines.length : 0;
    const countText = this.translate.instant('CUSTOMER_HISTORY.ITEMS_SUMMARY', { count: itemsCount });
    const summary = t.lines && t.lines.length > 0
      ? `${countText} (${t.lines.slice(0, 2).map((l: any) => l.product_name || 'Item').join(', ')}${itemsCount > 2 ? '...' : ''})`
      : countText;

    const mappedLines: PosTransactionLine[] = (t.lines || []).map((l: any) => ({
      id: String(l.id ?? ''),
      line_number: l.line_number ?? null,
      product_id: Number(l.product_id || 0),
      product_name: l.product_name || `Product #${l.product_id || l.id}`,
      product_sku: l.product_sku || l.sku || '',
      quantity: Number(l.quantity ?? 1),
      unit_price: Number(l.unit_price ?? 0),
      discount_amount: Number(l.discount_amount ?? 0),
      line_total: Number(l.line_total ?? l.subtotal ?? 0),
      scanned_barcode: l.scanned_barcode ?? null,
      returned_quantity: Number(l.returned_quantity ?? 0),
    }));

    return {
      id: String(t.id ?? ''),
      store_id: Number(t.store_id),
      store_name: this.storeNames.get(Number(t.store_id)),
      cashier_id: Number(t.cashier_id),
      cashier_code: this.cashierNames.get(Number(t.cashier_id)),
      cashier_name: this.cashierNames.get(Number(t.cashier_id)),
      cashier_session_id: String(t.cashier_session_id ?? ''),
      customer_id: t.customer_id ? String(t.customer_id) : null,
      pos_terminal_id: Number(t.pos_terminal_id),
      pos_terminal_name: this.terminalNames.get(Number(t.pos_terminal_id)),
      transaction_number: t.transaction_number || `TXN-${t.id}`,
      transaction_date: t.transaction_date || t.created_at || '',
      transaction_type: t.transaction_type ?? null,
      subtotal: Number(t.subtotal || 0),
      discount_amount: Number(t.discount_amount || 0),
      tax_amount: Number(t.tax_amount || 0),
      total_amount: Number(t.total_amount || 0),
      total_cost: Number(t.total_cost || 0),
      amount_paid: Number(t.amount_paid || 0),
      change_given: Number(t.change_given || 0),
      status: t.status || 'completed',
      price_list_id: t.price_list_id ? Number(t.price_list_id) : null,
      sales_order_id: t.sales_order_id != null ? String(t.sales_order_id) : null,
      source_cart_id: t.source_cart_id != null ? String(t.source_cart_id) : null,
      voided_by: t.voided_by ? Number(t.voided_by) : null,
      voided_at: t.voided_at ?? null,
      metadata: t.metadata || {},
      created_at: t.created_at || '',
      lines: mappedLines,
      itemsSummary: summary,
    };
  }

  // ══════════════════════════════════════════════════════════════
  // Computed Properties & Filters
  // ══════════════════════════════════════════════════════════════

  get filteredCustomers(): CustomerHistoryProfile[] {
    const q = this.customerSearchQuery.trim().toLowerCase();
    return this.customers.filter((c) => {
      if (this.selectedFilter === 'active' && !c.is_active) return false;
      if (this.selectedFilter === 'inactive' && c.is_active) return false;

      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.customer_code.toLowerCase().includes(q) ||
        (c.phone && c.phone.toLowerCase().includes(q)) ||
        (c.email && c.email.toLowerCase().includes(q)) ||
        (c.address && c.address.toLowerCase().includes(q))
      );
    });
  }

  selectFirstMatchingCustomer(): void {
    const matches = this.filteredCustomers;
    if (matches.length > 0) {
      this.selectCustomer(matches[0]);
    }
  }

  get activeCustomerCount(): number {
    return this.customers.filter((c) => c.is_active).length;
  }

  get inactiveCustomerCount(): number {
    return this.customers.filter((c) => !c.is_active).length;
  }

  get availableStoreIds(): number[] {
    const ids = new Set<number>();
    for (const t of this.transactions) {
      if (t.store_id) ids.add(t.store_id);
    }
    return Array.from(ids).sort((a, b) => a - b);
  }

  get filteredTransactions(): PosTransactionItem[] {
    const q = this.txnSearchQuery.trim().toLowerCase();
    return this.transactions.filter((txn) => {
      if (this.selectedStoreFilter !== 'ALL' && String(txn.store_id) !== this.selectedStoreFilter) {
        return false;
      }
      if (!q) return true;
      return txn.transaction_number?.toLowerCase().includes(q);
    });
  }

  get paginatedTransactions(): PosTransactionItem[] {
    const items = this.filteredTransactions;
    const startIndex = (this.currentPage - 1) * this.pageSize;
    return items.slice(startIndex, startIndex + this.pageSize);
  }

  get totalPages(): number {
    return Math.ceil(this.filteredTransactions.length / this.pageSize) || 1;
  }

  get paginationStartIndex(): number {
    if (this.filteredTransactions.length === 0) return 0;
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  get paginationEndIndex(): number {
    return Math.min(this.currentPage * this.pageSize, this.filteredTransactions.length);
  }

  goToPage(page: number): void {
    if (page >= 1 && page <= this.totalPages) {
      this.currentPage = page;
    }
  }

  nextPage(): void {
    if (this.currentPage < this.totalPages) {
      this.currentPage++;
    }
  }

  previousPage(): void {
    if (this.currentPage > 1) {
      this.currentPage--;
    }
  }

  onPageSizeChange(): void {
    this.currentPage = 1;
  }

  onTxnFilterChange(): void {
    this.currentPage = 1;
  }

  // ══════════════════════════════════════════════════════════════
  // Action Handlers & Modals
  // ══════════════════════════════════════════════════════════════

  setFilter(filter: 'all' | 'active' | 'inactive'): void {
    this.selectedFilter = filter;
  }

  async refreshDashboard(): Promise<void> {
    this.isRefreshing = true;
    if (this.selectedCustomer) {
      await this.loadTransactionsForSelectedCustomer();
    }
    this.isRefreshing = false;
    this.toasty.success(this.translate.instant('CUSTOMER_HISTORY.MSG_REFRESHED'));
  }

  goToAddCustomer(): void {
    this.router.navigate(['/customers/new']);
  }
  
  private async fetchFullTransaction(txn: PosTransactionItem): Promise<PosTransactionItem | null> {
    const res: any = await this.http.get<any>(`${this.apiUrl}/api/pos/transactions/${txn.id}/full`).toPromise();
    const rows = res?.data;

    if (!rows || !Array.isArray(rows) || rows.length === 0) {
      this.toasty.error(this.translate.instant('CUSTOMER_HISTORY.MSG_NO_DETAILS'));
      return null;
    }

    const lines: PosTransactionLine[] = rows.map((row: any) => ({
      id: String(row.line_id || row.id || ''),
      line_number: row.line_number !== undefined && row.line_number !== null ? Number(row.line_number) : null,
      product_id: Number(row.product_id),
      product_name: row.product_name || `Product #${row.product_id}`,
      product_sku: row.sku || row.product_sku || '',
      quantity: Number(row.quantity ?? 1),
      unit_price: Number(row.unit_price ?? 0),
      discount_amount: Number(row.discount_amount_2 ?? row.discount_amount ?? 0),
      line_total: Number(row.line_total ?? 0),
      scanned_barcode: row.scanned_barcode !== undefined && row.scanned_barcode !== null ? String(row.scanned_barcode) : null,
      returned_quantity: Number(row.returned_quantity ?? 0),
    }));

    const first = rows[0];
    return {
      ...txn,
      id: String(first.id ?? txn.id ?? ''),
      transaction_number: first.transaction_number || txn.transaction_number,
      transaction_date: first.transaction_date || txn.transaction_date,
      status: first.status || txn.status,
      subtotal: first.subtotal !== undefined && first.subtotal !== null ? Number(first.subtotal) : txn.subtotal,
      tax_amount: first.tax_amount !== undefined && first.tax_amount !== null ? Number(first.tax_amount) : txn.tax_amount,
      discount_amount: first.discount_amount !== undefined && first.discount_amount !== null ? Number(first.discount_amount) : txn.discount_amount,
      total_amount: first.total_amount !== undefined && first.total_amount !== null ? Number(first.total_amount) : txn.total_amount,
      total_cost: first.total_cost !== undefined && first.total_cost !== null ? Number(first.total_cost) : txn.total_cost,
      cashier_name: first.cashier_name || txn.cashier_name,
      cashier_code: first.cashier_name || txn.cashier_code,
      pos_terminal_name: first.terminal_name || txn.pos_terminal_name,
      customer_name: first.customer_name || txn.customer_name || this.selectedCustomer?.name,
      lines,
      itemsSummary: this.translate.instant('CUSTOMER_HISTORY.ITEMS_SUMMARY', { count: lines.length }),
    };
  }

  async openViewReceipt(txn: PosTransactionItem): Promise<void> {
    if (this.isLoadingReceiptDetails) return;

    this.loadingReceiptTxnId = txn.id;
    this.isLoadingReceiptDetails = true;

    try {
      const fullTxn = await this.fetchFullTransaction(txn);
      if (!fullTxn) {
        return;
      }
      this.selectedTransaction = fullTxn;
      this.showReceiptModal = true;
    } catch (err: any) {
      console.error('Failed to load transaction receipt details:', err);
      this.toasty.error(err?.message || this.translate.instant('CUSTOMER_HISTORY.MSG_LOAD_FAILED'));
    } finally {
      this.isLoadingReceiptDetails = false;
      this.loadingReceiptTxnId = null;
    }
  }

  closeViewReceipt(): void {
    this.showReceiptModal = false;
    this.selectedTransaction = null;
  }

  private async ensureFullTransaction(txn?: PosTransactionItem): Promise<PosTransactionItem | null> {
    const target = txn || this.selectedTransaction;
    if (!target) return null;

    let fullTxn = target;
    const hasFullLines =
      target.lines &&
      target.lines.length > 0 &&
      target.lines.every((l) => l.returned_quantity !== undefined);

    if (!hasFullLines) {
      this.loadingReceiptTxnId = target.id;
      try {
        const fetched = await this.fetchFullTransaction(target);
        if (fetched) {
          fullTxn = fetched;
        }
      } catch (err) {
        console.warn('Failed to fetch full details before printing, using existing data:', err);
      } finally {
        this.loadingReceiptTxnId = null;
      }
    }
    return fullTxn;
  }

  async printReceiptA4(txn?: PosTransactionItem): Promise<void> {
    const fullTxn = await this.ensureFullTransaction(txn);
    if (!fullTxn) return;

    this.receiptToPrint = fullTxn;
    setTimeout(() => {
      if (this.receiptComponentRef) {
        this.receiptComponentRef.print();
      }
    }, 50);
  }

  async printReceiptThermal(txn?: PosTransactionItem): Promise<void> {
    if (this.isPrintingThermal) return;

    const targetTxn = txn || this.selectedTransaction;
    if (!targetTxn) return;

    this.isPrintingThermal = true;
    this.printingThermalTxnId = targetTxn.id;

    try {
      const fullTxn = await this.ensureFullTransaction(targetTxn);
      if (!fullTxn) return;

      this.receiptToPrint = fullTxn;

      if (this.receiptComponentRef) {
        const result = await this.receiptComponentRef.printThermal();
        if (result === 'success') {
          this.toasty.success(this.translate.instant('CUSTOMER_HISTORY.MSG_THERMAL_SENT'));
        } else {
          this.toasty.error(this.translate.instant('CUSTOMER_HISTORY.MSG_THERMAL_OFFLINE'));
        }
      }
    } catch (err) {
      console.warn('Thermal print failed:', err);
      this.toasty.error(this.translate.instant('CUSTOMER_HISTORY.MSG_THERMAL_OFFLINE'));
    } finally {
      this.isPrintingThermal = false;
      this.printingThermalTxnId = null;
    }
  }

  printReceipt(txn?: PosTransactionItem): void {
    this.printReceiptA4(txn);
  }

  exportTransactions(): void {
    const rows = this.filteredTransactions;
    if (rows.length === 0) {
      this.toasty.error(this.translate.instant('CUSTOMER_HISTORY.MSG_NO_TRANSACTIONS'));
      return;
    }
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Transaction #', 'Date', 'Store', 'Cashier', 'Terminal', 'Subtotal', 'Discount', 'Tax', 'Total', 'Amount Paid', 'Status'];
    const lines = rows.map((t) => [
      t.transaction_number,
      t.transaction_date,
      t.store_name ?? `Store #${t.store_id}`,
      t.cashier_name ?? `Cashier #${t.cashier_id}`,
      t.pos_terminal_name ?? `Terminal #${t.pos_terminal_id}`,
      t.subtotal,
      t.discount_amount,
      t.tax_amount,
      t.total_amount,
      t.amount_paid,
      t.status,
    ].map(esc).join(','));
    const csv = [header.map(esc).join(','), ...lines].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `customer-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    this.toasty.success(this.translate.instant('CUSTOMER_HISTORY.MSG_EXPORTING', { count: rows.length }));
  }
}
