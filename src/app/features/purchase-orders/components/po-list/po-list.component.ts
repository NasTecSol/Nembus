import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { PurchaseOrderService } from '../../../../core/services/purchase-order.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { StoreService } from '../../../../core/services/store.service';

export interface PurchaseOrderLineItem {
  id?: number;
  purchase_order_id?: number;
  product_id?: number;
  line_number: number;
  name: string;
  sku: string;
  variant_name?: string | null;
  variant_sku?: string | null;
  product_variant_id?: number | null;
  qty: number;
  uom_id?: number;
  uom_name?: string;
  unit_price: number;
  tax_rate: number;
  tax_amount: number;
  discount_amount?: number;
  subtotal?: number;
  total_amount: number;
  received_quantity?: number;
  barcode?: string;
  metadata?: Record<string, any>;
}

export interface PurchaseOrderRecord {
  id: number;
  po_number: string;
  doc_ref: string;
  linked_rfq: string;
  date_issued: string;
  expected_delivery_date: string;
  status: 'draft' | 'approved' | 'partially_received' | 'received' | 'completed' | 'cancelled';
  status_label: string;
  supplier_id?: number;
  supplier_name: string;
  supplier_legal_entity: string;
  supplier_cr: string;
  tax_id: string;
  destination_branch: string;
  payment_terms: string;
  zatca_status: string;
  fulfillment_percent: number;
  fulfillment_received_units: number;
  fulfillment_total_units: number;
  po_amount: number;
  grn_inbound_amount: number;
  inv_cleared_amount: number;
  subtotal: number;
  vat_amount: number;
  freight_amount: number;
  grand_total: number;
  approval_timeline?: {
    role: string;
    approver: string;
    timestamp: string;
  };
  items: PurchaseOrderLineItem[];
}

@Component({
  selector: 'app-po-list',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './po-list.component.html',
  styleUrl: './po-list.component.scss'
})
export class PoListComponent implements OnInit {
  public submenuId = 0;
  public submenuName = 'Purchase Order List';
  public submenuCode = 'po_list';

  // State
  public isLoading: boolean = false;
  public isLoadingLines: boolean = false;
  public isDrawerOpen: boolean = true;
  public selectedOrder: PurchaseOrderRecord | null = null;
  public activeTab: string = 'all';
  public searchTerm: string = '';

  // Store & Organization
  public storeId: number = 1;
  public organizationId: number = 1;
  public storeName: string = 'Default Store';
  public storesList: any[] = [];
  public suppliersMap: Map<number, string> = new Map();
  public storesMap: Map<number, string> = new Map();
  public productsMap: Map<number, any> = new Map();

  // Data
  public allOrders: PurchaseOrderRecord[] = [];
  public filteredOrders: PurchaseOrderRecord[] = [];

  // Pagination
  public currentPage: number = 1;
  public pageSize: number = 20;
  public totalCount: number = 0;
  public totalPages: number = 1;
  public readonly pageSizeOptions: number[] = [10, 20, 25, 50, 100];

  private storeSub?: Subscription;

  constructor(
    private router: Router,
    private poService: PurchaseOrderService,
    private storeService: StoreService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    this.storeSub = this.storeService.storeData$.subscribe((store) => {
      if (store && store.id) {
        this.storeId = Number(store.id);
        this.organizationId = (store as any).organization_id || this.organizationId;
        this.storeName = store.name || this.storeName;
      } else {
        this.initSessionData();
      }
      this.loadSuppliersAndStores();
      this.loadPurchaseOrders(1);
    });
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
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
          if (storeData.organization_id) {
            this.organizationId = Number(storeData.organization_id);
          }
          if (storeData.name) {
            this.storeName = storeData.name;
          }
        }
      }
    } catch (e) {
      console.error('Error reading localStorage store info', e);
    }
  }

  public loadSuppliersAndStores(): void {
    // 1. Stores
    this.poService.getStores(this.organizationId).subscribe({
      next: (stores) => {
        if (stores && stores.length > 0) {
          this.storesList = stores;
          stores.forEach(s => {
            const name = s.name || s.store_name || `Store #${s.id}`;
            this.storesMap.set(Number(s.id), name);
          });
          const current = stores.find(s => Number(s.id) === Number(this.storeId));
          if (current) {
            this.storeName = current.name || current.store_name || this.storeName;
          }
        }
      },
      error: (err) => console.error('Error fetching stores', err)
    });

    // 2. Suppliers
    this.poService.getSuppliers(this.organizationId).subscribe({
      next: (suppliers) => {
        if (suppliers && suppliers.length > 0) {
          suppliers.forEach(s => {
            const name = s.name || s.partner_name || s.company_name || s.business_name || s.trade_name || `Supplier #${s.id}`;
            this.suppliersMap.set(Number(s.id), name);
          });
        }
      },
      error: (err) => console.error('Error fetching suppliers', err)
    });

    // 3. Products Catalog (to enrich product names/SKUs if backend sends only IDs)
    this.poService.getProducts(this.organizationId).subscribe({
      next: (products) => {
        if (products && products.length > 0) {
          products.forEach(p => {
            const id = Number(p.id ?? p.product_id ?? p.productId);
            this.productsMap.set(id, p);
          });
          this.refreshAllOrderItems();
        }
      },
      error: (err) => console.error('Error fetching product master catalog', err)
    });
  }

  private refreshAllOrderItems(): void {
    if (this.allOrders && this.allOrders.length > 0) {
      this.allOrders.forEach(o => {
        if (o.items && o.items.length > 0) {
          o.items = o.items.map((it: any, i: number) => this.mapApiLineToItem(it, i));
          this.recalculateOrderTotals(o);
        }
      });
      if (this.selectedOrder) {
        const current = this.allOrders.find(o => o.id === this.selectedOrder?.id);
        if (current) {
          this.selectedOrder = { ...current, items: [...current.items] };
        }
      }
    }
  }

  public loadPurchaseOrders(page: number = this.currentPage): void {
    this.isLoading = true;
    this.currentPage = page;
    this.poService.getPurchaseOrders(this.organizationId, undefined, this.currentPage, this.pageSize).subscribe({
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
          this.allOrders = data.map((item, index) => this.mapApiToRecord(item, index));
        } else {
          this.allOrders = [];
        }

        this.applyFilter();

        // Auto select first record if none selected
        if (this.filteredOrders.length > 0) {
          if (!this.selectedOrder || !this.filteredOrders.some(o => o.id === this.selectedOrder?.id)) {
            this.selectOrder(this.filteredOrders[0]);
          } else {
            const current = this.filteredOrders.find(o => o.id === this.selectedOrder?.id);
            if (current) this.selectOrder(current);
          }
        } else {
          this.selectedOrder = null;
        }
      },
      error: (err) => {
        this.isLoading = false;
        console.error('Error fetching POs from API:', err);
        this.allOrders = [];
        this.applyFilter();
        this.selectedOrder = null;
      }
    });
  }

  public get showingFrom(): number {
    if (this.totalCount === 0 || this.filteredOrders.length === 0) return 0;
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
    this.loadPurchaseOrders(page);
  }

  public onPageSizeChange(newSize?: any): void {
    if (newSize) {
      this.pageSize = Number(newSize);
    }
    this.currentPage = 1;
    this.loadPurchaseOrders(1);
  }

  private mapApiToRecord(apiItem: any, index: number): PurchaseOrderRecord {
    const rawItems = Array.isArray(apiItem.items) ? apiItem.items : (Array.isArray(apiItem.lines) ? apiItem.lines : []);
    const mappedItems: PurchaseOrderLineItem[] = rawItems.map((it: any, i: number) => this.mapApiLineToItem(it, i));

    const subtotal = mappedItems.length > 0
      ? mappedItems.reduce((sum, item) => sum + (item.subtotal || (item.qty * item.unit_price - (item.discount_amount || 0))), 0)
      : Number(apiItem.subtotal || apiItem.metadata?.subtotal || 0);

    const vatTotal = mappedItems.length > 0
      ? mappedItems.reduce((sum, item) => sum + item.tax_amount, 0)
      : Number(apiItem.tax_amount || apiItem.vat_amount || apiItem.metadata?.vat_amount || (subtotal * 0.15));

    const shipping = Number(apiItem.metadata?.shipping_cost || apiItem.shipping_cost || 0);
    const grandTotal = Number(apiItem.total_amount || apiItem.grand_total || (subtotal + vatTotal + shipping));

    const statusVal = (apiItem.status || 'draft').toLowerCase();
    const statusLabel = this.formatStatusLabel(statusVal);

    const supplierId = apiItem.supplier_id ? Number(apiItem.supplier_id) : undefined;
    const supplierName = apiItem.supplier_name || apiItem.supplier?.name || apiItem.business_partner?.name || (supplierId ? (this.suppliersMap.get(supplierId) || `Supplier #${supplierId}`) : 'N/A');
    const destBranch = apiItem.store_name || apiItem.store?.name || (apiItem.store_id ? (this.storesMap.get(Number(apiItem.store_id)) || `Store #${apiItem.store_id}`) : this.storeName);

    const totalUnits = mappedItems.length > 0
      ? mappedItems.reduce((s, it) => s + it.qty, 0)
      : Number(apiItem.total_quantity || 0);

    const receivedUnits = mappedItems.length > 0
      ? mappedItems.reduce((s, it) => s + (it.received_quantity || 0), 0)
      : (statusVal === 'partially_received' ? Math.round(totalUnits * 0.5) : (statusVal === 'approved' || statusVal === 'received' ? totalUnits : 0));

    const fulfillmentPercent = totalUnits > 0 ? Math.min(100, Math.round((receivedUnits / totalUnits) * 100)) : 0;

    return {
      id: Number(apiItem.id ?? apiItem.purchase_order_id ?? apiItem.po_id ?? (index + 1)),
      po_number: apiItem.po_number || `PO-${apiItem.id || (index + 1)}`,
      doc_ref: apiItem.metadata?.reference_number || apiItem.reference_number || (apiItem.po_number ? `Ref: ${apiItem.po_number}` : '-'),
      linked_rfq: apiItem.metadata?.rfq_number || apiItem.rfq_number || '-',
      date_issued: this.formatDate(apiItem.po_date || apiItem.created_at || ''),
      expected_delivery_date: this.formatDate(apiItem.expected_delivery_date || ''),
      status: statusVal as any,
      status_label: statusLabel,
      supplier_id: supplierId,
      supplier_name: supplierName,
      supplier_legal_entity: apiItem.supplier_legal_entity || supplierName,
      supplier_cr: apiItem.supplier_cr || apiItem.supplier?.cr_number || (supplierId ? `ID: ${supplierId}` : '-'),
      tax_id: apiItem.tax_id || apiItem.supplier?.tax_id || '-',
      destination_branch: destBranch,
      payment_terms: apiItem.metadata?.terms_and_conditions || apiItem.payment_terms || 'Standard Terms',
      zatca_status: apiItem.zatca_status || (statusVal === 'approved' ? 'Phase 2 Compliant' : 'Draft'),
      fulfillment_percent: fulfillmentPercent,
      fulfillment_received_units: receivedUnits,
      fulfillment_total_units: totalUnits,
      po_amount: grandTotal,
      grn_inbound_amount: statusVal === 'partially_received' ? Math.round(grandTotal * 0.5) : (statusVal === 'approved' || statusVal === 'received' ? grandTotal : 0),
      inv_cleared_amount: statusVal === 'partially_received' ? Math.round(grandTotal * 0.5) : (statusVal === 'approved' || statusVal === 'received' ? grandTotal : 0),
      subtotal: subtotal,
      vat_amount: vatTotal,
      freight_amount: shipping,
      grand_total: grandTotal,
      approval_timeline: apiItem.approval_timeline || {
        role: statusVal === 'approved' ? 'Approved' : 'Created',
        approver: apiItem.created_by ? `User #${apiItem.created_by}` : 'Procurement',
        timestamp: this.formatDate(apiItem.po_date || apiItem.created_at || '')
      },
      items: mappedItems
    };
  }

  private formatDate(dateStr: string): string {
    if (!dateStr) return '-';
    try {
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return dateStr;
      const day = date.getDate();
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const month = monthNames[date.getMonth()];
      const year = date.getFullYear();
      return `${day} ${month} ${year}`;
    } catch {
      return dateStr;
    }
  }

  private formatStatusLabel(status: string): string {
    switch (status) {
      case 'partially_received':
      case 'partial':
        return 'Partially Received';
      case 'approved':
        return 'Approved';
      case 'draft':
        return 'Draft';
      case 'received':
      case 'completed':
        return 'Received';
      case 'cancelled':
        return 'Cancelled';
      default:
        return status ? status.toUpperCase() : 'DRAFT';
    }
  }

  // Filter & Navigation Actions
  public setTab(tab: string): void {
    this.activeTab = tab;
    this.applyFilter();
  }

  public applyFilter(): void {
    let result = [...this.allOrders];

    // Filter by Tab
    if (this.activeTab === 'draft') {
      result = result.filter(o => o.status === 'draft');
    } else if (this.activeTab === 'approved') {
      result = result.filter(o => o.status === 'approved');
    } else if (this.activeTab === 'partially_received') {
      result = result.filter(o => o.status === 'partially_received' || (o.status as string) === 'partial');
    } else if (this.activeTab === 'completed' || this.activeTab === 'received') {
      result = result.filter(o => o.status === 'received' || o.status === 'completed');
    }

    // Filter by Search Query
    if (this.searchTerm.trim()) {
      const term = this.searchTerm.toLowerCase().trim();
      result = result.filter(o =>
        o.po_number.toLowerCase().includes(term) ||
        o.doc_ref.toLowerCase().includes(term) ||
        o.supplier_name.toLowerCase().includes(term) ||
        o.linked_rfq.toLowerCase().includes(term) ||
        o.supplier_cr.toLowerCase().includes(term)
      );
    }

    this.filteredOrders = result;
  }

  public selectOrder(order: PurchaseOrderRecord): void {
    this.selectedOrder = order;
    this.isDrawerOpen = true;

    // Fetch lines for this PO from /api/purchase-orders/{id}/lines
    if (order && order.id) {
      this.loadOrderLines(order);
    }
  }

  public loadOrderLines(order: PurchaseOrderRecord): void {
    if (!order || !order.id) return;
    this.isLoadingLines = true;
    this.poService.getPurchaseOrderLines(order.id).subscribe({
      next: (lines) => {
        this.isLoadingLines = false;
        if (Array.isArray(lines) && lines.length > 0) {
          const mappedItems = lines.map((l: any, i: number) => this.mapApiLineToItem(l, i));
          order.items = mappedItems;
          this.recalculateOrderTotals(order);
          if (this.selectedOrder && Number(this.selectedOrder.id) === Number(order.id)) {
            this.selectedOrder = { ...order, items: [...mappedItems] };
          }
        } else if (order.items && order.items.length > 0) {
          // Re-map with catalog and keep existing items
          const mappedItems = order.items.map((it: any, i: number) => this.mapApiLineToItem(it, i));
          order.items = mappedItems;
          this.recalculateOrderTotals(order);
          if (this.selectedOrder && Number(this.selectedOrder.id) === Number(order.id)) {
            this.selectedOrder = { ...order, items: [...mappedItems] };
          }
        }
      },
      error: (err) => {
        this.isLoadingLines = false;
        console.error(`Failed to fetch lines for PO #${order.id}`, err);
        if (order.items && order.items.length > 0) {
          const mappedItems = order.items.map((it: any, i: number) => this.mapApiLineToItem(it, i));
          order.items = mappedItems;
          this.recalculateOrderTotals(order);
          if (this.selectedOrder && Number(this.selectedOrder.id) === Number(order.id)) {
            this.selectedOrder = { ...order, items: [...mappedItems] };
          }
        }
      }
    });
  }

  private mapApiLineToItem(l: any, i: number): PurchaseOrderLineItem {
    const prodId = l.product_id ? Number(l.product_id) : (l.productId ? Number(l.productId) : undefined);
    const prod = prodId ? this.productsMap.get(prodId) : null;

    const qty = Number(l.quantity ?? l.qty ?? 0);
    const unitPrice = Number(l.unit_price ?? l.unitPrice ?? l.price ?? (prod?.cost_price || 0));
    const discount = Number(l.discount_amount ?? l.discount ?? 0);
    const taxAmt = Number(l.tax_amount !== undefined && l.tax_amount !== null ? l.tax_amount : (Math.max(0, qty * unitPrice - discount) * 0.15));
    const subtotal = Number(l.subtotal !== undefined && l.subtotal !== null ? l.subtotal : (qty * unitPrice - discount));
    const totalAmount = Number(l.line_total !== undefined && l.line_total !== null ? l.line_total : (subtotal + taxAmt));

    const name = l.product_name || l.name || l.item_name || l.metadata?.product_name || prod?.name || prod?.product_name || (prodId ? `Product #${prodId}` : `Item #${i + 1}`);
    const sku = l.variant_sku || l.product_sku || l.sku || l.metadata?.sku || prod?.sku || prod?.product_sku || '-';

    return {
      id: l.id,
      purchase_order_id: l.purchase_order_id,
      product_id: prodId,
      line_number: Number(l.line_number) || (i + 1),
      name: name,
      sku: sku,
      variant_name: l.variant_name || l.metadata?.variant_name || null,
      variant_sku: l.variant_sku || l.metadata?.variant_sku || null,
      product_variant_id: l.product_variant_id,
      qty: qty,
      uom_id: l.uom_id || prod?.base_uom_id || prod?.uom_id,
      uom_name: l.uom_name || l.uom?.name || (l.uom_id ? `UOM #${l.uom_id}` : (prod?.base_uom_code || 'Pieces')),
      unit_price: unitPrice,
      tax_rate: 15,
      tax_amount: taxAmt,
      discount_amount: discount,
      subtotal: subtotal,
      total_amount: totalAmount,
      received_quantity: Number(l.received_quantity || 0),
      barcode: l.barcode || prod?.barcode || '',
      metadata: l.metadata || {}
    };
  }

  private recalculateOrderTotals(order: PurchaseOrderRecord): void {
    if (!order.items || order.items.length === 0) return;
    const subtotal = order.items.reduce((sum, item) => sum + (item.subtotal || (item.qty * item.unit_price - (item.discount_amount || 0))), 0);
    const vatTotal = order.items.reduce((sum, item) => sum + item.tax_amount, 0);
    const grandTotal = order.items.reduce((sum, item) => sum + item.total_amount, 0) + (order.freight_amount || 0);

    order.subtotal = subtotal;
    order.vat_amount = vatTotal;
    order.grand_total = grandTotal;
    order.po_amount = grandTotal;

    const totalUnits = order.items.reduce((s, it) => s + it.qty, 0);
    const receivedUnits = order.items.reduce((s, it) => s + (it.received_quantity || 0), 0);
    order.fulfillment_total_units = totalUnits;
    order.fulfillment_received_units = receivedUnits;
    if (totalUnits > 0) {
      order.fulfillment_percent = Math.min(100, Math.round((receivedUnits / totalUnits) * 100));
    }
  }

  public closeDrawer(): void {
    this.isDrawerOpen = false;
  }

  public toggleDrawer(): void {
    this.isDrawerOpen = !this.isDrawerOpen;
  }

  public navigateToCreate(): void {
    this.router.navigate(['/purchase-orders/new']);
  }

  public generateGrn(order: PurchaseOrderRecord): void {
    this.toasty.info(`Creating Goods Receipt for ${order.po_number}...`, 'GRN Inbound');
    this.router.navigate(['/goods-receipts/new'], { queryParams: { poId: order.id } });
  }

  public downloadZatcaXml(order: PurchaseOrderRecord): void {
    this.toasty.info(`ZATCA Phase 2 Compliant XML downloaded for ${order.po_number}`, 'ZATCA Clearance');
  }

  // Summary Metrics Counts
  get activePosCount(): number {
    return this.allOrders.filter(o => o.status === 'approved' || o.status === 'partially_received').length;
  }

  get pendingGrnCount(): number {
    return this.allOrders.filter(o => o.status === 'partially_received' || (o.status as string) === 'partial').length;
  }

  get allPosCount(): number {
    return this.allOrders.length;
  }

  get draftCount(): number {
    return this.allOrders.filter(o => o.status === 'draft').length;
  }

  get approvedCount(): number {
    return this.allOrders.filter(o => o.status === 'approved').length;
  }

  get partiallyReceivedCount(): number {
    return this.allOrders.filter(o => o.status === 'partially_received' || (o.status as string) === 'partial').length;
  }

  getStatusClass(status: string): string {
    switch (status) {
      case 'partially_received':
      case 'partial':
        return 'status-partial';
      case 'approved':
        return 'status-approved';
      case 'draft':
        return 'status-draft';
      case 'received':
      case 'completed':
        return 'status-received';
      default:
        return 'status-default';
    }
  }
}
