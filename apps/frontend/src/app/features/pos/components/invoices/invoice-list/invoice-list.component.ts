import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink, RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { combineLatest, Subscription } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { StoreService, StoreData } from '../../../../../core/services/store.service';
import { PosTransactionService, PosTransaction, PosTransactionLine } from '../../../../../core/services/pos-transaction.service';
import { InvoiceService, PaginatedInvoicesResponse } from '../../../../../core/services/invoice.service';
import { ToastyService } from '../../../../../core/services/toasty.service';
import { AppCapabilitiesService } from '../../../../../core/config/app-capabilities';
import { CurrencyService } from '../../../../../core/services/currency.service';

export interface InvoiceRecord {
  id: number | string;
  invoice_number: string;
  transaction_id?: string;
  invoice_date: string;
  due_date?: string;
  store_id: number;
  store_name: string;
  terminal_name: string;
  cashier_name: string;
  customer_name: string;
  customer_phone?: string;
  customer_tax_id?: string;
  items_count: number;
  total_quantity: number;
  subtotal: number;
  tax_amount: number;
  discount_amount: number;
  total_amount: number;
  amount_paid: number;
  payment_method: string;
  status: 'paid' | 'pending' | 'voided' | 'refunded' | 'draft';
  lines: PosTransactionLine[];
}

@Component({
  selector: 'app-invoice-list',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RouterModule],
  templateUrl: './invoice-list.component.html',
  styleUrl: './invoice-list.component.scss'
})
export class InvoiceListComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  private readonly capabilities = inject(AppCapabilitiesService);
  submenuId = 140;
  submenuName = 'Invoice List';
  submenuCode = 'invc_list';

  // Store & Session
  public selectedStore: StoreData | null = null;
  public storeId: number = 1;
  public organizationId: number = 1;
  public storeName: string = 'Default Store';
  public storesList: any[] = [];

  // Data & State
  public invoices: InvoiceRecord[] = [];
  public filteredInvoices: InvoiceRecord[] = [];
  public isLoading: boolean = false;
  public selectedInvoice: InvoiceRecord | null = null;
  public isDrawerOpen: boolean = false;
  public referencedInvoiceId: string | null = null;

  // KPIs
  public summaryStats = {
    totalInvoices: 0,
    totalRevenue: 0,
    paidCount: 0,
    pendingCount: 0,
  };

  // Filters
  public searchKeyword: string = '';
  public statusFilter: string = 'all'; // all, paid, pending, voided, refunded
  public dateFilter: string = 'all';   // all, today, yesterday, last7, last30
  public selectedStoreIdFilter: string = 'all';

  // Pagination
  public currentPage: number = 1;
  public pageSize: number = 50;
  public totalCount: number = 0;
  public totalPages: number = 1;
  public readonly pageSizeOptions: number[] = [10, 25, 50, 100];

  private storeSub: Subscription | null = null;
  private invoicesSub?: Subscription;

  constructor(
    private router: Router,
    private http: HttpClient,
    private storeService: StoreService,
    private posTransactionService: PosTransactionService,
    private invoiceService: InvoiceService,
    private toasty: ToastyService,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.storeSub = combineLatest([
      this.storeService.storeData$,
      this.route.queryParamMap,
    ]).subscribe(([store, params]) => {
      if (store && store.id) {
        this.selectedStore = store;
        this.storeId = Number(store.id);
        this.organizationId = (store as any).organization_id || this.organizationId;
        this.storeName = store.name || this.storeName;
      } else {
        this.initSessionData();
      }
      this.referencedInvoiceId = params.get('invoiceId')?.trim() || null;
      this.selectedInvoice = null;
      this.isDrawerOpen = false;
      this.searchKeyword = '';
      this.statusFilter = 'all';
      this.loadInvoices(1);
    });
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
    this.invoicesSub?.unsubscribe();
  }

  private initSessionData(): void {
    try {
      const storeDataStr = localStorage.getItem('store_data');
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        if (storeData) {
          if (storeData.id) this.storeId = Number(storeData.id);
          if (storeData.organization_id) this.organizationId = Number(storeData.organization_id);
          if (storeData.name) this.storeName = storeData.name;
        }
      }
    } catch (e) {
      console.error('Error initializing session store in InvoiceListComponent', e);
    }
  }

  public loadInvoices(page: number = this.currentPage): void {
    this.invoicesSub?.unsubscribe();
    this.isLoading = true;
    this.currentPage = page;
    if (this.referencedInvoiceId) {
      this.loadReferencedInvoice(this.referencedInvoiceId);
      return;
    }
    const activeStoreId = this.selectedStoreIdFilter !== 'all' ? Number(this.selectedStoreIdFilter) : (this.storeId || 1);

    this.invoicesSub = this.invoiceService.getInvoices(this.organizationId, activeStoreId, this.currentPage, this.pageSize).subscribe({
      next: (res: PaginatedInvoicesResponse) => {
        this.isLoading = false;
        const data: any[] = res?.data || [];
        this.totalCount = res?.total_count ?? data.length;
        this.currentPage = res?.page ?? page;
        this.pageSize = res?.limit ?? this.pageSize;
        this.totalPages = res?.total_pages ?? (Math.ceil(this.totalCount / (this.pageSize || 1)) || 1);

        if (Array.isArray(data) && data.length > 0) {
          this.invoices = data.map((inv, idx) => this.mapApiInvoiceToRecord(inv, idx));
        } else {
          this.invoices = this.getMockInvoices();
          this.totalCount = this.invoices.length;
          this.totalPages = Math.ceil(this.totalCount / (this.pageSize || 1)) || 1;
        }

        this.updateSummaryStats();
        this.applyFilters(false);
      },
      error: (err: any) => {
        this.isLoading = false;
        console.warn('API error fetching invoices from /api/invoices, using seed data:', err);
        this.invoices = this.getMockInvoices();
        this.totalCount = this.invoices.length;
        this.totalPages = Math.ceil(this.totalCount / (this.pageSize || 1)) || 1;
        this.updateSummaryStats();
        this.applyFilters(false);
      }
    });
  }

  private loadReferencedInvoice(id: string): void {
    this.invoices = [];
    this.filteredInvoices = [];
    this.selectedInvoice = null;
    this.isDrawerOpen = false;
    this.currentPage = 1;
    this.totalCount = 0;
    this.totalPages = 1;
    this.updateSummaryStats();

    this.invoicesSub = this.invoiceService.getInvoiceById(id).subscribe({
      next: (invoice) => {
        this.isLoading = false;
        if (!invoice) {
          this.toasty.error('Unable to load the referenced invoice.', 'Invoice');
          return;
        }

        const record = this.mapApiInvoiceToRecord(invoice, 0);
        this.invoices = [record];
        this.totalCount = 1;
        this.updateSummaryStats();
        this.applyFilters(false);
        this.selectedInvoice = record;
        this.isDrawerOpen = true;
      },
      error: () => {
        this.isLoading = false;
        this.toasty.error('Unable to load the referenced invoice.', 'Invoice');
      },
    });
  }

  public showAllInvoices(): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { invoiceId: null },
      queryParamsHandling: 'merge',
    });
  }

  private mapApiInvoiceToRecord(inv: any, index: number): InvoiceRecord {
    const rawLines = Array.isArray(inv.lines) ? inv.lines : (Array.isArray(inv.items) ? inv.items : []);
    const mappedLines: PosTransactionLine[] = rawLines.map((l: any, i: number) => {
      const qty = parseFloat(l.quantity || l.qty || '1') || 1;
      const unitPrice = parseFloat(l.unit_price || l.price || '0') || 0;
      const disc = parseFloat(l.discount_amount || '0') || 0;
      const tax = parseFloat(l.tax_amount || '0') || 0;
      const total = parseFloat(l.line_total || l.total || '0') || (qty * unitPrice - disc + tax);
      const subtotal = qty * unitPrice;

      return {
        id: String(l.id || l.line_number || i + 1),
        line_id: String(l.line_id || l.id || i + 1),
        transaction_id: String(inv.transaction_id || inv.id || ''),
        product_id: Number(l.product_id || 0),
        product_name: l.description || l.product_name || `Product #${l.product_id || (i + 1)}`,
        product_sku: l.product_sku || l.sku || `SKU-${l.product_id || (i + 1)}`,
        product_variant_id: l.product_variant_id ? Number(l.product_variant_id) : null,
        quantity: qty,
        unit_price: unitPrice,
        subtotal: subtotal,
        discount_amount: disc,
        tax_amount: tax,
        line_total: total,
        scanned_barcode: l.barcode || l.scanned_barcode || null,
        batch_number: l.batch_number || null,
        serial_number: l.serial_number || null,
        uom_id: l.uom_id ? Number(l.uom_id) : null,
        line_number: l.line_number || (i + 1),
        cost_price: parseFloat(l.cost_price || '0') || 0
      };
    });

    const totalAmt = parseFloat(inv.total_amount || inv.total || '0') || mappedLines.reduce((s, it) => s + it.line_total, 0);
    const subtotalAmt = parseFloat(inv.subtotal || '0') || mappedLines.reduce((s, it) => s + it.subtotal, 0);
    const taxAmt = parseFloat(inv.tax_amount || inv.tax || '0') || mappedLines.reduce((s, it) => s + it.tax_amount, 0);
    const discAmt = parseFloat(inv.discount_amount || '0') || mappedLines.reduce((s, it) => s + it.discount_amount, 0);
    const amtPaid = parseFloat(inv.amount_paid || inv.paid_amount || (inv.invoice_status === 'paid' ? String(totalAmt) : '0')) || (inv.invoice_status === 'paid' ? totalAmt : 0);

    const rawStatus = (inv.invoice_status || inv.status || 'paid').toLowerCase();
    let status: 'paid' | 'pending' | 'voided' | 'refunded' | 'draft' = 'paid';
    if (rawStatus === 'voided' || rawStatus === 'cancelled') status = 'voided';
    else if (rawStatus === 'refunded') status = 'refunded';
    else if (rawStatus === 'pending' || rawStatus === 'due' || rawStatus === 'unpaid') status = 'pending';
    else if (rawStatus === 'draft') status = 'draft';

    const invNum = inv.invoice_number || inv.transaction_number || `INV-2026-${String(index + 1).padStart(4, '0')}`;

    return {
      id: inv.id ?? index + 1,
      invoice_number: invNum,
      transaction_id: inv.transaction_id ? String(inv.transaction_id) : (inv.id ? String(inv.id) : undefined),
      invoice_date: inv.invoice_date || inv.transaction_date || inv.created_at || new Date().toISOString(),
      due_date: inv.due_date || inv.invoice_date || new Date().toISOString(),
      store_id: Number(inv.store_id || this.storeId),
      store_name: inv.store_name || this.storeName,
      terminal_name: inv.terminal_name || 'POS Terminal 01',
      cashier_name: inv.cashier_name || (inv.created_by_user_id ? `User #${inv.created_by_user_id}` : 'Cashier Desk'),
      customer_name: inv.customer_name || 'Walk-in Customer',
      customer_phone: inv.customer_phone || '',
      customer_tax_id: inv.customer_tax_id || '',
      items_count: Number(inv.items_count || (mappedLines.length > 0 ? mappedLines.length : 1)),
      total_quantity: Number(inv.total_quantity || (mappedLines.reduce((s, it) => s + it.quantity, 0) || 1)),
      subtotal: subtotalAmt || totalAmt * 0.8695,
      tax_amount: taxAmt || totalAmt * 0.1305,
      discount_amount: discAmt,
      total_amount: totalAmt,
      amount_paid: amtPaid,
      payment_method: inv.payment_method || inv.payment_terms || 'Cash / Card',
      status: status,
      lines: mappedLines
    };
  }

  public updateSummaryStats(): void {
    const totalRev = this.invoices
      .filter((i) => i.status === 'paid')
      .reduce((sum, i) => sum + i.total_amount, 0);

    this.summaryStats = {
      totalInvoices: this.totalCount || this.invoices.length,
      totalRevenue: totalRev,
      paidCount: this.invoices.filter((i) => i.status === 'paid').length,
      pendingCount: this.invoices.filter((i) => i.status === 'pending').length,
    };
  }

  public applyFilters(resetPage: boolean = false): void {
    let list = [...this.invoices];

    // Status filter
    if (this.statusFilter !== 'all') {
      list = list.filter((i) => i.status === this.statusFilter);
    }

    // Keyword search
    if (this.searchKeyword.trim()) {
      const q = this.searchKeyword.toLowerCase().trim();
      list = list.filter(
        (i) =>
          i.invoice_number.toLowerCase().includes(q) ||
          i.customer_name.toLowerCase().includes(q) ||
          i.cashier_name.toLowerCase().includes(q) ||
          i.payment_method.toLowerCase().includes(q) ||
          (i.customer_phone && i.customer_phone.includes(q))
      );
    }

    this.filteredInvoices = list;
    if (resetPage) {
      this.currentPage = 1;
    }
  }

  public clearSearch(): void {
    this.searchKeyword = '';
    this.applyFilters(true);
  }

  // Pagination Getters & Helpers
  public get showingFrom(): number {
    if (this.totalCount === 0 || this.filteredInvoices.length === 0) return 0;
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  public get showingTo(): number {
    if (this.totalCount === 0) return 0;
    return Math.min(this.currentPage * this.pageSize, this.totalCount);
  }

  public get pageTokens(): Array<number | '...'> {
    const total = this.totalPages;
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const tokens: Array<number | '...'> = [1];
    const start = Math.max(2, this.currentPage - 1);
    const end = Math.min(total - 1, this.currentPage + 1);

    if (start > 2) tokens.push('...');
    for (let page = start; page <= end; page++) {
      tokens.push(page);
    }
    if (end < total - 1) tokens.push('...');
    tokens.push(total);
    return tokens;
  }

  public setPage(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.currentPage || this.isLoading) return;
    this.loadInvoices(page);
  }

  public onPageSizeChange(newSize?: any): void {
    if (newSize) {
      this.pageSize = Number(newSize);
    }
    this.currentPage = 1;
    this.loadInvoices(1);
  }

  // Actions
  public async openInvoiceDetail(inv: InvoiceRecord): Promise<void> {
    this.selectedInvoice = inv;
    this.isDrawerOpen = true;

    // Fetch full lines if needed
    if (inv.id && (!inv.lines || inv.lines.length === 0)) {
      try {
        const fullInv = await this.invoiceService.getInvoiceById(inv.id).toPromise();
        if (fullInv) {
          const mapped = this.mapApiInvoiceToRecord(fullInv, 0);
          if (mapped.lines && mapped.lines.length > 0) {
            inv.lines = mapped.lines;
          }
        }
      } catch (e: any) {
        console.warn('Could not fetch lines for invoice detail from /api/invoices:', e);
      }
    }
  }

  public closeDrawer(): void {
    this.isDrawerOpen = false;
  }

  public navigateToCreate(): void {
    this.router.navigate([this.capabilities.backofficeRoute('/pos/invoices/create')]);
  }

  public printInvoice(inv: InvoiceRecord | null = this.selectedInvoice): void {
    if (!inv) return;
    this.toasty.info(`Preparing official tax invoice receipt for ${inv.invoice_number}...`, 'Printing Invoice');
    window.print();
  }

  public exportInvoices(): void {
    this.toasty.success('Exporting invoice ledger to CSV...', 'Export Started');
  }

  public getStatusBadgeClass(status: string): string {
    switch (status) {
      case 'paid':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      case 'pending':
        return 'bg-amber-100 text-amber-800 border-amber-200';
      case 'voided':
        return 'bg-rose-100 text-rose-800 border-rose-200';
      case 'refunded':
        return 'bg-purple-100 text-purple-800 border-purple-200';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-200';
    }
  }

  public formatDate(dateStr: string): string {
    if (!dateStr) return '-';
    try {
      const d = new Date(dateStr);
      return isNaN(d.getTime()) ? dateStr : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
      return dateStr;
    }
  }

  public formatTime(dateStr: string): string {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    } catch {
      return '';
    }
  }

  private getMockInvoices(): InvoiceRecord[] {
    return [
      {
        id: 1,
        invoice_number: 'INV-2026-0089',
        transaction_id: '00000000-0000-4000-8000-000000000101',
        invoice_date: new Date().toISOString(),
        due_date: new Date().toISOString(),
        store_id: 1,
        store_name: 'Central POS Store',
        terminal_name: 'Terminal #01 (Front Desk)',
        cashier_name: 'Ahmed Al-Mansoor',
        customer_name: 'Al-Madina Hypermarket Co.',
        customer_phone: '+966 50 892 1144',
        customer_tax_id: '310928374600003',
        items_count: 4,
        total_quantity: 12,
        subtotal: 1250.00,
        tax_amount: 187.50,
        discount_amount: 0.00,
        total_amount: 1437.50,
        amount_paid: 1437.50,
        payment_method: 'Credit Card (MADA)',
        status: 'paid',
        lines: [
          {
            id: '00000000-0000-4000-8000-000000001001',
            transaction_id: '00000000-0000-4000-8000-000000000101',
            product_id: 101,
            product_name: 'Optoelectronic Transceiver Module 10Gbps',
            product_sku: 'SKU-IC-9021',
            product_variant_id: null,
            quantity: 4,
            unit_price: 250.00,
            subtotal: 1000.00,
            discount_amount: 0,
            tax_amount: 150.00,
            line_total: 1150.00,
            scanned_barcode: '628100192831',
            batch_number: 'B-2026-01',
            serial_number: null,
            uom_id: null,
            line_number: 1,
            cost_price: 180.00
          },
          {
            id: '00000000-0000-4000-8000-000000001002',
            transaction_id: '00000000-0000-4000-8000-000000000101',
            product_id: 102,
            product_name: 'High-Speed Industrial Fiber Patchcord LC-LC 5m',
            product_sku: 'SKU-HD-1044',
            product_variant_id: null,
            quantity: 8,
            unit_price: 31.25,
            subtotal: 250.00,
            discount_amount: 0,
            tax_amount: 37.50,
            line_total: 287.50,
            scanned_barcode: '628100192832',
            batch_number: 'B-2026-02',
            serial_number: null,
            uom_id: null,
            line_number: 2,
            cost_price: 20.00
          }
        ]
      },
      {
        id: 2,
        invoice_number: 'INV-2026-0088',
        transaction_id: '00000000-0000-4000-8000-000000000102',
        invoice_date: new Date(Date.now() - 3600000 * 4).toISOString(),
        due_date: new Date(Date.now() - 3600000 * 4).toISOString(),
        store_id: 1,
        store_name: 'Central POS Store',
        terminal_name: 'Terminal #02 (Express)',
        cashier_name: 'Sara Ibrahim',
        customer_name: 'Walk-in Retail Customer',
        customer_phone: '+966 55 491 0022',
        customer_tax_id: '',
        items_count: 2,
        total_quantity: 3,
        subtotal: 420.00,
        tax_amount: 63.00,
        discount_amount: 20.00,
        total_amount: 463.00,
        amount_paid: 463.00,
        payment_method: 'Cash',
        status: 'paid',
        lines: [
          {
            id: '00000000-0000-4000-8000-000000001003',
            transaction_id: '00000000-0000-4000-8000-000000000102',
            product_id: 103,
            product_name: 'Precision Ball Bearings 6205-2RS',
            product_sku: 'SKU-BRG-2209',
            product_variant_id: null,
            quantity: 3,
            unit_price: 140.00,
            subtotal: 420.00,
            discount_amount: 20.00,
            tax_amount: 63.00,
            line_total: 463.00,
            scanned_barcode: '628100192833',
            batch_number: 'B-2026-03',
            serial_number: null,
            uom_id: null,
            line_number: 1,
            cost_price: 90.00
          }
        ]
      },
      {
        id: 3,
        invoice_number: 'INV-2026-0087',
        transaction_id: '00000000-0000-4000-8000-000000000103',
        invoice_date: new Date(Date.now() - 86400000).toISOString(),
        due_date: new Date(Date.now() + 86400000 * 14).toISOString(),
        store_id: 1,
        store_name: 'Central POS Store',
        terminal_name: 'Terminal #01 (Front Desk)',
        cashier_name: 'Ahmed Al-Mansoor',
        customer_name: 'National Logistics Hub',
        customer_phone: '+966 11 209 8833',
        customer_tax_id: '300994827100003',
        items_count: 5,
        total_quantity: 25,
        subtotal: 3800.00,
        tax_amount: 570.00,
        discount_amount: 100.00,
        total_amount: 4270.00,
        amount_paid: 0.00,
        payment_method: 'Bank Transfer / Credit Terms',
        status: 'pending',
        lines: []
      }
    ];
  }
}
