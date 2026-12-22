import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink, RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { combineLatest, Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { GoodsReceiptService } from '../../../../core/services/goods-receipt.service';
import { PurchaseOrderService } from '../../../../core/services/purchase-order.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { StoreService } from '../../../../core/services/store.service';

export interface GrnDetailLine {
  id?: number;
  grn_id?: number;
  product_id?: number;
  sku: string;
  name: string;
  variant_name?: string | null;
  qc_status: 'passed' | 'issue' | 'pending';
  qc_badge_text?: string;
  total_pcs: number;
  uom_name: string;
  batch_number: string;
  storage_location_name: string;
  accepted_qty: number;
  rejected_qty: number;
  rejection_reason?: string;
  expiry_date?: string | null;
  action_recommendation?: string;
  serial_tracked?: boolean;
}

export interface GoodsReceiptRecord {
  id: number;
  grn_number: string;
  location_badge?: string;
  po_number: string;
  is_direct: boolean;
  supplier_id?: number;
  supplier_name: string;
  supplier_code: string;
  delivery_note_number: string;
  sku_count: number;
  total_received_qty: number;
  total_rejected_qty: number;
  receipt_date: string;
  receipt_time: string;
  received_by_name: string;
  received_by_initials: string;
  status: 'posted' | 'receiving' | 'inspection' | 'draft';
  status_label: string;
  qc_badge_label?: string;
  ordered_units: number;
  accepted_units: number;
  rejected_units: number;
  staging_facility: string;
  dock_receiver: string;
  items: GrnDetailLine[];
}

@Component({
  selector: 'app-goods-receipts-list',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RouterModule],
  templateUrl: './goods-receipts-list.component.html',
  styleUrl: './goods-receipts-list.component.scss'
})
export class GoodsReceiptsListComponent implements OnInit, OnDestroy {
  // Session & Store
  public storeId: number = 1;
  public organizationId: number = 1;
  public storeName: string = 'Central DC (CDC-01)';

  // UI State
  public isLoading: boolean = false;
  public isPosting: boolean = false;
  public isDrawerOpen: boolean = true;
  public isDrawerExpanded: boolean = false;
  public isDenseView: boolean = false;
  public selectedGrn: GoodsReceiptRecord | null = null;
  public selectedIds: Set<number> = new Set();

  // Filters & Tabs
  public activeTab: 'all' | 'posted' | 'receiving' | 'inspection' | 'draft' = 'all';
  public searchTerm: string = '';
  public selectedStoreFilter: string = 'all';
  public selectedSupplierFilter: string = 'all';
  public dateRangeFilter: string = '';
  public fromDate: string = '';
  public toDate: string = '';

  // Dropdown Collections
  public storesList: any[] = [];
  public suppliersList: any[] = [];
  public suppliersMap: Map<number, string> = new Map();
  public productsMap: Map<number, any> = new Map();

  // Data Collections
  public allReceipts: GoodsReceiptRecord[] = [];
  public filteredReceipts: GoodsReceiptRecord[] = [];

  // Pagination
  public currentPage: number = 1;
  public pageSize: number = 50;
  public totalCount: number = 0;
  public totalPages: number = 1;
  public pageSizeOptions: number[] = [10, 25, 50, 100];
  private storeSub?: Subscription;
  private searchSubject = new Subject<string>();
  private searchSub?: Subscription;
  private receiptsSub?: Subscription;
  public referencedGrnId: string | null = null;

  constructor(
    private router: Router,
    private goodsReceiptService: GoodsReceiptService,
    private poService: PurchaseOrderService,
    private storeService: StoreService,
    private toasty: ToastyService,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.searchSub = this.searchSubject
      .pipe(
        debounceTime(350),
        distinctUntilChanged()
      )
      .subscribe(() => {
        this.loadGoodsReceipts(1);
      });

    this.storeSub = combineLatest([this.storeService.storeData$, this.route.queryParamMap]).subscribe(([store, params]) => {
      if (store && store.id) {
        this.storeId = Number(store.id);
        this.organizationId = (store as any).organization_id || this.organizationId;
        this.storeName = store.name || this.storeName;
      } else {
        this.initSessionData();
      }
      this.referencedGrnId = params.get('grnId') || null;
      this.activeTab = 'all';
      this.searchTerm = '';
      this.loadSuppliersAndStores();
      this.loadGoodsReceipts(1);
    });
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
    this.searchSub?.unsubscribe();
    this.receiptsSub?.unsubscribe();
  }

  private initSessionData(): void {
    try {
      const storedStoreId = localStorage.getItem('store_id');
      if (storedStoreId) {
        this.storeId = parseInt(storedStoreId, 10);
      }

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
      console.error('Error initializing session store in GoodsReceiptsListComponent', e);
    }
  }

  public loadSuppliersAndStores(): void {
    // 1. Stores
    this.poService.getStores(this.organizationId).subscribe({
      next: (stores) => {
        if (stores && stores.length > 0) {
          this.storesList = stores;
        }
      },
      error: (err) => console.error('Error fetching stores:', err)
    });

    // 2. Suppliers
    this.poService.getSuppliers(this.organizationId).subscribe({
      next: (suppliers) => {
        if (suppliers && suppliers.length > 0) {
          this.suppliersList = suppliers;
          suppliers.forEach(s => {
            const name = s.name || s.partner_name || s.company_name || s.business_name || `Supplier #${s.id}`;
            this.suppliersMap.set(Number(s.id), name);
          });
        }
      },
      error: (err) => console.error('Error fetching suppliers:', err)
    });

    // 3. Products Catalog
    this.poService.getProducts(this.organizationId).subscribe({
      next: (prods) => {
        if (prods && prods.length > 0) {
          prods.forEach(p => {
            const id = Number(p.id ?? p.product_id ?? p.productId);
            this.productsMap.set(id, p);
          });
        }
      },
      error: (err) => console.error('Error fetching products catalog:', err)
    });
  }

  public loadGoodsReceipts(page: number = this.currentPage): void {
    this.receiptsSub?.unsubscribe();
    this.isLoading = true;
    this.currentPage = page;
    if (this.referencedGrnId) {
      this.allReceipts = [];
      this.filteredReceipts = [];
      this.selectedGrn = null;
      this.totalCount = 0;
      this.currentPage = 1;
      this.totalPages = 1;
      this.receiptsSub = this.goodsReceiptService.getGoodsReceiptById(this.referencedGrnId).subscribe({
        next: (receipt) => {
          this.isLoading = false;
          if (!receipt) {
            this.toasty.error('Unable to load the referenced goods receipt.', 'Goods receipt');
            return;
          }
          const record = this.mapApiToRecord(receipt, 0);
          this.allReceipts = [record];
          this.totalCount = 1;
          this.applyFilters();
          this.selectGrn(record);
        },
        error: () => {
          this.isLoading = false;
          this.toasty.error('Unable to load the referenced goods receipt.', 'Goods receipt');
        },
      });
      return;
    }
    const storeFilterId = this.selectedStoreFilter !== 'all' ? Number(this.selectedStoreFilter) : undefined;
    const queryParams: any = {};
    const trimmed = (this.searchTerm || '').trim();
    if (trimmed) {
      queryParams.search = trimmed;
    }
    if (this.fromDate) {
      queryParams.from_date = this.fromDate;
    }
    if (this.toDate) {
      queryParams.to_date = this.toDate;
    }

    this.receiptsSub = this.goodsReceiptService
      .getGoodsReceipts(this.organizationId, storeFilterId, this.currentPage, this.pageSize, queryParams)
      .subscribe({
        next: (res: any) => {
          this.isLoading = false;
          let data: any[] = [];

          if (res && res.data && Array.isArray(res.data.data)) {
            data = res.data.data;
            this.totalCount = res.data.total_count ?? data.length;
            this.currentPage = res.data.page ?? page;
            this.pageSize = res.data.limit ?? this.pageSize;
            this.totalPages = res.data.total_pages ?? (Math.ceil(this.totalCount / (this.pageSize || 1)) || 1);
          } else if (res && Array.isArray(res.data)) {
            data = res.data;
            this.totalCount = res.total_count ?? res.total ?? data.length;
            this.currentPage = res.page ?? page;
            this.pageSize = res.limit ?? this.pageSize;
            this.totalPages = res.total_pages ?? (Math.ceil(this.totalCount / (this.pageSize || 1)) || 1);
          } else if (Array.isArray(res)) {
            data = res;
            this.totalCount = data.length;
            this.totalPages = Math.ceil(this.totalCount / (this.pageSize || 1)) || 1;
          }

          if (Array.isArray(data) && data.length > 0) {
            this.allReceipts = data.map((item, index) => this.mapApiToRecord(item, index));
          } else {
            this.allReceipts = [];
          }

          this.applyFilters();

          // Auto select first record
          if (this.filteredReceipts.length > 0) {
            if (!this.selectedGrn || !this.filteredReceipts.some(r => r.id === this.selectedGrn?.id)) {
              this.selectGrn(this.filteredReceipts[0]);
            } else {
              const current = this.filteredReceipts.find(r => r.id === this.selectedGrn?.id);
              if (current) this.selectGrn(current);
            }
          } else {
            this.selectedGrn = null;
          }
        },
        error: (err) => {
          this.isLoading = false;
          console.error('Error fetching GRNs from API:', err);
          this.allReceipts = [];
          this.applyFilters();
          this.selectedGrn = null;
        }
      });
  }

  public showAllGoodsReceipts(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { grnId: null }, queryParamsHandling: 'merge' });
  }

  private mapApiToRecord(apiItem: any, index: number): GoodsReceiptRecord {
    const rawItems = Array.isArray(apiItem.items) ? apiItem.items : (Array.isArray(apiItem.lines) ? apiItem.lines : []);
    
    const mappedItems: GrnDetailLine[] = rawItems.map((it: any, i: number) => {
      const prodId = Number(it.product_id || it.productId || 1);
      const prod = this.productsMap.get(prodId);

      const qtyRecv = Number(it.quantity_received ?? it.quantity ?? 0);
      const qtyRej = Number(it.quantity_rejected ?? 0);
      const totalPcs = qtyRecv + qtyRej || (it.unit_cost ? Math.round(Number(it.line_total || 0) / Number(it.unit_cost)) : 0) || qtyRecv;

      const qcStatus: 'passed' | 'issue' | 'pending' = qtyRej > 0 ? 'issue' : 'passed';
      const qcBadgeText = qtyRej > 0 ? 'QC ISSUE' : 'QC PASSED';

      const sku = it.product_sku || it.sku || it.metadata?.sku || prod?.sku || `SKU-${prodId}`;
      const name = it.product_name || it.name || it.metadata?.product_name || prod?.name || `Product #${prodId}`;

      return {
        id: it.id || (i + 1),
        grn_id: apiItem.id,
        product_id: prodId,
        sku: sku,
        name: name,
        variant_name: it.variant_name || null,
        qc_status: qcStatus,
        qc_badge_text: qcBadgeText,
        total_pcs: totalPcs,
        uom_name: it.uom_name || it.uom?.name || prod?.base_uom_code || 'Pcs',
        batch_number: it.batch_number?.trim() || null,
        storage_location_name: it.storage_location_name || it.storage_location?.name || null,
        accepted_qty: qtyRecv,
        rejected_qty: qtyRej,
        rejection_reason: it.rejection_reason || (qtyRej > 0 ? 'Quality issue' : undefined),
        expiry_date: this.formatDate(it.expiry_date),
        action_recommendation: qtyRej > 0 ? (it.action_recommendation || 'Return to Vendor (RTV)') : undefined,
        serial_tracked: Boolean(it.serial_tracked || prod?.is_serialized)
      };
    });

    const statusVal = (apiItem.status || (mappedItems.some(it => it.rejected_qty > 0) ? 'inspection' : 'posted')).toLowerCase();
    const statusLabel = this.formatStatusLabel(statusVal);

    const supplierId = apiItem.supplier_id ? Number(apiItem.supplier_id) : undefined;
    const supplierName = apiItem.supplier_name || apiItem.supplier?.name || apiItem.business_partner?.name || (supplierId ? (this.suppliersMap.get(supplierId) || `Supplier #${supplierId}`) : '—');
    const supplierCode = apiItem.supplier_code || apiItem.supplier?.code || (supplierId ? `SUP-${String(supplierId).padStart(4, '0')}` : '—');

    const totalAccepted = Number(apiItem.total_received_quantity ?? mappedItems.reduce((s, it) => s + it.accepted_qty, 0));
    const totalRejected = Number(mappedItems.reduce((s, it) => s + it.rejected_qty, 0));
    const orderedUnits = totalAccepted + totalRejected;

    const receiverName = apiItem.received_by_name || (apiItem.received_by ? `User #${apiItem.received_by}` : 'Unassigned');
    const initials = this.getInitials(receiverName);
    const skuCount = Number(apiItem.item_count ?? mappedItems.length);

    return {
      id: Number(apiItem.id || (index + 1)),
      grn_number: apiItem.grn_number || `GRN-${String(apiItem.id || (index + 1)).padStart(4, '0')}`,
      location_badge: apiItem.store_name ? `Bay - ${apiItem.store_name}` : (apiItem.metadata?.dock_stage || null),
      po_number: apiItem.po_number || (apiItem.purchase_order_id ? `PO-${String(apiItem.purchase_order_id)}` : null),
      is_direct: !apiItem.purchase_order_id && !apiItem.po_number,
      supplier_id: supplierId,
      supplier_name: supplierName,
      supplier_code: supplierCode,
      delivery_note_number: apiItem.delivery_note_number?.trim() || null,
      sku_count: skuCount,
      total_received_qty: totalAccepted,
      total_rejected_qty: totalRejected,
      receipt_date: apiItem.receipt_date || apiItem.created_at || '—',
      receipt_time: this.formatTime(apiItem.receipt_date || apiItem.created_at),
      received_by_name: receiverName,
      received_by_initials: initials,
      status: (statusVal === 'inspection' || statusVal === 'partial_qc_hold') ? 'inspection' : (statusVal === 'receiving' ? 'receiving' : (statusVal === 'draft' ? 'draft' : 'posted')),
      status_label: statusLabel,
      qc_badge_label: totalRejected > 0 ? 'QC Review Required' : 'QC Passed',
      ordered_units: orderedUnits,
      accepted_units: totalAccepted,
      rejected_units: totalRejected,
      staging_facility: apiItem.store_name || this.storeName,
      dock_receiver: receiverName,
      items: mappedItems
    };
  }

  public formatDate(dateStr?: string | null): string {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${monthNames[d.getMonth()]} ${String(d.getDate()).padStart(2, '0')}, ${d.getFullYear()}`;
    } catch {
      return '—';
    }
  }

  private formatTime(dateStr?: string | null): string {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '—';
      let hours = d.getHours();
      const minutes = String(d.getMinutes()).padStart(2, '0');
      const ampm = hours >= 12 ? 'PM' : 'AM';
      hours = hours % 12;
      hours = hours ? hours : 12;
      return `${String(hours).padStart(2, '0')}:${minutes} ${ampm}`;
    } catch {
      return '—';
    }
  }

  private formatStatusLabel(status: string): string {
    switch (status) {
      case 'inspection':
      case 'partial_qc_hold':
      case 'partial':
        return 'Partial QC Hold';
      case 'posted':
      case 'completed':
        return 'Posted';
      case 'receiving':
      case 'in_receiving':
        return 'In Receiving';
      case 'draft':
        return 'Draft';
      default:
        return status ? status.toUpperCase() : 'POSTED';
    }
  }

  private getInitials(name?: string | null): string {
    if (!name || name === 'Unassigned' || name.startsWith('User #')) return '';
    const parts = name.trim().split(' ');
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }

  // ═══════════════════════════════════════════════════════════════════
  // FILTERING & TAB NAVIGATION
  // ═══════════════════════════════════════════════════════════════════
  public setTab(tab: 'all' | 'posted' | 'receiving' | 'inspection' | 'draft'): void {
    this.activeTab = tab;
    this.currentPage = 1;
    this.applyFilters(true);
  }

  public applyFilters(resetPage: boolean = false): void {
    let list = [...this.allReceipts];

    // 1. Tab Filter
    if (this.activeTab === 'posted') {
      list = list.filter(r => r.status === 'posted');
    } else if (this.activeTab === 'receiving') {
      list = list.filter(r => r.status === 'receiving');
    } else if (this.activeTab === 'inspection') {
      list = list.filter(r => r.status === 'inspection');
    } else if (this.activeTab === 'draft') {
      list = list.filter(r => r.status === 'draft');
    }

    // 2. Search Query Filter
    if (this.searchTerm && this.searchTerm.trim()) {
      const q = this.searchTerm.toLowerCase().trim();
      list = list.filter(r =>
        (r.grn_number && r.grn_number.toLowerCase().includes(q)) ||
        (r.po_number && r.po_number.toLowerCase().includes(q)) ||
        (r.supplier_name && r.supplier_name.toLowerCase().includes(q)) ||
        (r.supplier_code && r.supplier_code.toLowerCase().includes(q)) ||
        (r.delivery_note_number && r.delivery_note_number.toLowerCase().includes(q)) ||
        (r.received_by_name && r.received_by_name.toLowerCase().includes(q)) ||
        (r.items && r.items.some(it =>
          (it.sku && it.sku.toLowerCase().includes(q)) ||
          (it.name && it.name.toLowerCase().includes(q)) ||
          (it.batch_number && it.batch_number.toLowerCase().includes(q))
        ))
      );
    }

    // 3. Supplier Filter
    if (this.selectedSupplierFilter !== 'all') {
      list = list.filter(r => String(r.supplier_id) === this.selectedSupplierFilter || (r.supplier_name && r.supplier_name.toLowerCase().includes(this.selectedSupplierFilter.toLowerCase())));
    }

    // 4. Date Range Filter
    if (this.fromDate || this.toDate) {
      list = list.filter(r => {
        if (!r.receipt_date || r.receipt_date === '—') return true;
        let d = r.receipt_date.substring(0, 10);
        if (isNaN(Date.parse(d))) {
          const parsed = new Date(r.receipt_date);
          if (!isNaN(parsed.getTime())) {
            d = parsed.toISOString().substring(0, 10);
          }
        }
        if (this.fromDate && d < this.fromDate) return false;
        if (this.toDate && d > this.toDate) return false;
        return true;
      });
    }

    this.filteredReceipts = list;
    if (resetPage) {
      this.currentPage = 1;
    }
  }

  public onSearchInput(): void {
    this.applyFilters(true);
    this.searchSubject.next(this.searchTerm);
  }

  public onSearchEnter(): void {
    this.loadGoodsReceipts(1);
  }

  public clearSearch(): void {
    this.searchTerm = '';
    this.searchSubject.next('');
    this.loadGoodsReceipts(1);
  }

  public onDateFilterChange(): void {
    this.applyFilters(true);
    this.loadGoodsReceipts(1);
  }

  public clearDateFilter(): void {
    this.fromDate = '';
    this.toDate = '';
    this.applyFilters(true);
    this.loadGoodsReceipts(1);
  }

  public resetFilters(): void {
    this.searchTerm = '';
    this.activeTab = 'all';
    this.selectedSupplierFilter = 'all';
    this.fromDate = '';
    this.toDate = '';
    this.searchSubject.next('');
    this.loadGoodsReceipts(1);
  }

  // ═══════════════════════════════════════════════════════════════════
  // SELECTION & DRAWER ACTIONS
  // ═══════════════════════════════════════════════════════════════════
  public selectGrn(grn: GoodsReceiptRecord): void {
    this.selectedGrn = grn;
    this.isDrawerOpen = true;

    // Fetch lines if needed from API
    if (grn && grn.id && (!grn.items || grn.items.length === 0)) {
      this.goodsReceiptService.getGoodsReceiptLines(grn.id).subscribe({
        next: (lines) => {
          if (Array.isArray(lines) && lines.length > 0) {
            grn.items = lines.map((it: any, i: number) => {
              const prodId = Number(it.product_id || 1);
              const prod = this.productsMap.get(prodId);
              const qtyRecv = Number(it.quantity_received ?? it.quantity ?? 0);
              const qtyRej = Number(it.quantity_rejected ?? 0);
              const totalPcs = (qtyRecv + qtyRej) || (qtyRecv || 1);

              return {
                id: it.id || (i + 1),
                grn_id: grn.id,
                product_id: prodId,
                sku: it.product_sku || it.sku || prod?.sku || `SKU-${prodId}`,
                name: it.product_name || it.name || prod?.name || `Product #${prodId}`,
                variant_name: it.variant_name || null,
                qc_status: qtyRej > 0 ? 'issue' : 'passed',
                qc_badge_text: qtyRej > 0 ? 'QC ISSUE' : 'QC PASSED',
                total_pcs: totalPcs,
                uom_name: it.uom_name || it.uom?.name || prod?.base_uom_code || 'Pcs',
                batch_number: it.batch_number?.trim() || null,
                storage_location_name: it.storage_location_name || it.storage_location?.name || null,
                accepted_qty: qtyRecv,
                rejected_qty: qtyRej,
                rejection_reason: it.rejection_reason || (qtyRej > 0 ? 'Quality issue' : undefined),
                expiry_date: this.formatDate(it.expiry_date),
                action_recommendation: qtyRej > 0 ? (it.action_recommendation || 'Return to Vendor (RTV)') : undefined,
                serial_tracked: Boolean(it.serial_tracked || prod?.is_serialized)
              };
            });

            const acc = grn.items.reduce((s, it) => s + it.accepted_qty, 0);
            const rej = grn.items.reduce((s, it) => s + it.rejected_qty, 0);
            grn.accepted_units = acc || grn.accepted_units;
            grn.rejected_units = rej;
            grn.ordered_units = (acc + rej) || grn.ordered_units;
            grn.sku_count = grn.items.length;
          }
        },
        error: (err) => console.error('Error fetching lines for GRN:', err)
      });
    }
  }

  public closeDrawer(): void {
    this.isDrawerOpen = false;
  }

  public toggleDrawerExpand(): void {
    this.isDrawerExpanded = !this.isDrawerExpanded;
  }

  public toggleDenseView(): void {
    this.isDenseView = !this.isDenseView;
  }

  // Row selection checkboxes
  public toggleSelectAll(event: any): void {
    if (event.target.checked) {
      this.paginatedReceipts.forEach(r => this.selectedIds.add(r.id));
    } else {
      this.selectedIds.clear();
    }
  }

  public toggleSelectRow(id: number, event: Event): void {
    event.stopPropagation();
    if (this.selectedIds.has(id)) {
      this.selectedIds.delete(id);
    } else {
      this.selectedIds.add(id);
    }
  }

  public isRowSelected(id: number): boolean {
    return this.selectedIds.has(id) || this.selectedGrn?.id === id;
  }

  // ═══════════════════════════════════════════════════════════════════
  // PAGINATION COMPUTED
  // ═══════════════════════════════════════════════════════════════════
  get totalItems(): number {
    return this.totalCount;
  }

  get paginatedReceipts(): GoodsReceiptRecord[] {
    return this.filteredReceipts;
  }

  get showingFrom(): number {
    if (this.totalCount === 0 || this.filteredReceipts.length === 0) return 0;
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  get showingTo(): number {
    if (this.totalCount === 0) return 0;
    return Math.min(this.currentPage * this.pageSize, this.totalCount);
  }

  get startIndex(): number {
    return this.showingFrom;
  }

  get endIndex(): number {
    return this.showingTo;
  }

  get pageTokens(): Array<number | '...'> {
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
    this.loadGoodsReceipts(page);
  }

  public onPageSizeChange(newSize?: any): void {
    if (newSize) {
      this.pageSize = Number(newSize);
    }
    this.currentPage = 1;
    this.loadGoodsReceipts(1);
  }

  // ═══════════════════════════════════════════════════════════════════
  // ACTION HANDLERS
  // ═══════════════════════════════════════════════════════════════════
  public navigateToCreate(): void {
    this.router.navigate(['/goods-receipts/new']);
  }

  public completeGoodsReceipt(grn: GoodsReceiptRecord | null): void {
    if (!grn || !grn.id) {
      this.toasty.warning('No goods receipt selected to complete.', 'Warning');
      return;
    }

    if (grn.status === 'posted') {
      this.toasty.info(`GRN ${grn.grn_number} is already posted and completed.`, 'Already Completed');
      return;
    }

    this.isPosting = true;
    this.goodsReceiptService.postGoodsReceipt(grn.id).subscribe({
      next: (res) => {
        this.isPosting = false;
        const msg = res?.message || `Goods Receipt Note ${grn.grn_number} has been completed and posted successfully!`;
        this.toasty.success(msg, 'GRN Completed');
        
        // Update local selected record status
        grn.status = 'posted';
        grn.status_label = 'Posted';
        grn.qc_badge_label = 'QC Passed';

        // Reload the full listing to synchronize with backend database
        this.loadGoodsReceipts();
      },
      error: (err) => {
        this.isPosting = false;
        console.error(`Error completing GRN #${grn.id}:`, err);
        const errMsg = err?.error?.message || err?.message || 'Failed to complete Goods Receipt Note';
        this.toasty.error(errMsg, 'Completion Failed');
      }
    });
  }

  public generatePutAwayList(grn: GoodsReceiptRecord | null): void {
    if (!grn) return;
    this.toasty.success(`Directed Put-away Task list generated for ${grn.grn_number}. Dispatched to warehouse handheld scanners.`, 'Put-away Dispatched');
  }

  public printPdf(grn: GoodsReceiptRecord | null): void {
    if (!grn) return;
    this.toasty.info(`Preparing official GRN certificate and inspection ledger for ${grn.grn_number}...`, 'Printing GRN');
    window.print();
  }

  public downloadCsv(grn: GoodsReceiptRecord | null): void {
    if (!grn || !grn.items || grn.items.length === 0) {
      this.toasty.warning('No line items to export.', 'Export Warning');
      return;
    }

    const headers = ['SKU', 'Product Name', 'QC Status', 'Total Pcs', 'UOM', 'Batch No', 'Storage Location', 'Accepted Qty', 'Rejected Qty', 'Rejection Reason'];
    const rows = grn.items.map(it => [
      `"${it.sku}"`,
      `"${it.name}"`,
      `"${it.qc_status}"`,
      it.total_pcs,
      `"${it.uom_name}"`,
      `"${it.batch_number}"`,
      `"${it.storage_location_name}"`,
      it.accepted_qty,
      it.rejected_qty,
      `"${it.rejection_reason || ''}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `${grn.grn_number}-SKU-Breakdown.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    this.toasty.success(`SKU Breakdown for ${grn.grn_number} downloaded successfully!`, 'CSV Exported');
  }

  public exportRecords(): void {
    const records = this.filteredReceipts.length > 0 ? this.filteredReceipts : this.allReceipts;
    if (records.length === 0) {
      this.toasty.warning('No goods receipts available to export.', 'Export Warning');
      return;
    }
    const headers = ['GRN Number', 'PO Number', 'Supplier', 'Supplier Code', 'Delivery Note', 'Receipt Date', 'Receipt Time', 'Received By', 'Status', 'SKU Count', 'Received Qty', 'Rejected Qty'];
    const rows = records.map(r => [
      r.grn_number, r.po_number || '', r.supplier_name || '', r.supplier_code || '', r.delivery_note_number || '',
      r.receipt_date || '', r.receipt_time || '', r.received_by_name || '', r.status_label || r.status || '',
      r.sku_count ?? '', r.total_received_qty ?? '', r.total_rejected_qty ?? ''
    ].map(v => this.csvCell(v)).join(','));
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `goods-receipts-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    this.toasty.success(`Exported ${records.length} goods receipt(s) to CSV.`, 'CSV Exported');
  }

  private csvCell(value: unknown): string {
    return `"${String(value ?? '').replace(/"/g, '""')}"`;
  }

  public barcodeIntake(): void {
    this.toasty.info('Opening handheld barcode scanner dock interface...', 'Barcode Intake');
  }

  // ═══════════════════════════════════════════════════════════════════
  // COUNTS & METRICS COMPUTED
  // ═══════════════════════════════════════════════════════════════════
  get allCount(): number {
    return this.totalCount || this.allReceipts.length;
  }

  get postedCount(): number {
    return this.allReceipts.filter(r => r.status === 'posted').length;
  }

  get inReceivingCount(): number {
    return this.allReceipts.filter(r => r.status === 'receiving').length;
  }

  get pendingInspectionCount(): number {
    return this.allReceipts.filter(r => r.status === 'inspection').length;
  }

  get draftCount(): number {
    return this.allReceipts.filter(r => r.status === 'draft').length;
  }

  get qcRejectedLinesCount(): number {
    return this.allReceipts.reduce((sum, r) => sum + (r.total_rejected_qty > 0 ? 1 : 0), 0);
  }

  get putAwayReadyCount(): number {
    return this.allReceipts.filter(r => r.status === 'posted').length;
  }
}
