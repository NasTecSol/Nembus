import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { PurchaseOrderService } from '../../../../core/services/purchase-order.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

export interface ApprovalLineItem {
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

export interface ApprovalPORecord {
  id: number;
  po_number: string;
  doc_ref: string;
  linked_rfq: string;
  date_issued: string;
  expected_delivery_date: string;
  status: string;
  status_label: string;
  supplier_id?: number;
  supplier_name: string;
  supplier_legal_entity: string;
  supplier_cr: string;
  tax_id: string;
  destination_branch: string;
  payment_terms: string;
  zatca_status: string;
  subtotal: number;
  vat_amount: number;
  freight_amount: number;
  grand_total: number;
  created_by_name?: string;
  internal_notes?: string;
  is_urgent?: boolean;
  items: ApprovalLineItem[];
}

@Component({
  selector: 'app-approve-po',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: './approve-po.component.html',
  styleUrl: './approve-po.component.scss'
})
export class ApprovePoComponent implements OnInit {
  public submenuId = 0;
  public submenuName = 'Approve Purchase Order';
  public submenuCode = 'approve_po';

  // State
  public isLoading: boolean = false;
  public isLoadingLines: boolean = false;
  public isApproving: boolean = false;
  public selectedOrder: ApprovalPORecord | null = null;
  public activeFilter: 'pending' | 'approved' | 'all' = 'pending';
  public searchTerm: string = '';
  public approvalNotes: string = '';

  // Store & Organization info
  public storeId: number = 1;
  public organizationId: number = 1;
  public storeName: string = 'Default Store';
  public storesList: any[] = [];
  public suppliersMap: Map<number, string> = new Map();
  public storesMap: Map<number, string> = new Map();
  public productsMap: Map<number, any> = new Map();

  // Data collections
  public allOrders: ApprovalPORecord[] = [];
  public filteredOrders: ApprovalPORecord[] = [];
  public approvedSessionCount: number = 0;

  // Pagination
  public currentPage: number = 1;
  public pageSize: number = 20;
  public totalCount: number = 0;
  public totalPages: number = 1;
  public readonly pageSizeOptions: number[] = [10, 20, 25, 50, 100];

  constructor(
    private router: Router,
    private poService: PurchaseOrderService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    this.initSessionData();
    this.loadSuppliersAndStores();
    this.loadPurchaseOrders(1);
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
      console.error('Error parsing session store info', e);
    }
  }

  /**
   * Get user ID from decoded token
   */
  getApprovedByUserId(): number {
    try {
      const decodedStr = localStorage.getItem('decoded');
      if (decodedStr) {
        const decoded = JSON.parse(decodedStr);
        if (decoded && (decoded.user_id !== undefined || decoded.id !== undefined)) {
          const id = Number(decoded.user_id || decoded.id);
          if (!isNaN(id) && id > 0) return id;
        }
      }
    } catch (e) {
      console.error('Error reading user_id from decoded token', e);
    }
    return 1;
  }

  public loadPurchaseOrders(page: number = this.currentPage): void {
    this.initSessionData();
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

        if (this.filteredOrders.length > 0) {
          this.selectOrder(this.filteredOrders[0]);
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

    // 3. Products Catalog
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
      error: (err) => console.error('Error fetching products catalog', err)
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

  private mapApiToRecord(apiItem: any, index: number): ApprovalPORecord {
    const rawItems = Array.isArray(apiItem.items) ? apiItem.items : (Array.isArray(apiItem.lines) ? apiItem.lines : []);
    const mappedItems: ApprovalLineItem[] = rawItems.map((it: any, i: number) => this.mapApiLineToItem(it, i));

    const subtotal = mappedItems.length > 0
      ? mappedItems.reduce((sum, item) => sum + (item.subtotal || (item.qty * item.unit_price - (item.discount_amount || 0))), 0)
      : Number(apiItem.subtotal || apiItem.metadata?.subtotal || 0);

    const vatTotal = mappedItems.length > 0
      ? mappedItems.reduce((sum, item) => sum + item.tax_amount, 0)
      : Number(apiItem.tax_amount || apiItem.vat_amount || apiItem.metadata?.vat_amount || (subtotal * 0.15));

    const shipping = Number(apiItem.metadata?.shipping_cost || apiItem.shipping_cost || 0);
    const grandTotal = Number(apiItem.total_amount || apiItem.grand_total || (subtotal + vatTotal + shipping));
    const statusVal = (apiItem.status || 'draft').toLowerCase();

    const supplierId = apiItem.supplier_id ? Number(apiItem.supplier_id) : undefined;
    const supplierName = apiItem.supplier_name || apiItem.supplier?.name || apiItem.business_partner?.name || (supplierId ? (this.suppliersMap.get(supplierId) || `Supplier #${supplierId}`) : 'N/A');
    const destBranch = apiItem.store_name || apiItem.store?.name || (apiItem.store_id ? (this.storesMap.get(Number(apiItem.store_id)) || `Store #${apiItem.store_id}`) : this.storeName);

    return {
      id: Number(apiItem.id ?? apiItem.purchase_order_id ?? apiItem.po_id ?? (index + 1)),
      po_number: apiItem.po_number || `PO-${apiItem.id || (index + 1)}`,
      doc_ref: apiItem.metadata?.reference_number || apiItem.reference_number || (apiItem.po_number ? `Ref: ${apiItem.po_number}` : '-'),
      linked_rfq: apiItem.metadata?.rfq_number || apiItem.rfq_number || '-',
      date_issued: this.formatDate(apiItem.po_date || apiItem.created_at || ''),
      expected_delivery_date: this.formatDate(apiItem.expected_delivery_date || ''),
      status: statusVal,
      status_label: statusVal === 'draft' ? 'Draft (Pending Approval)' : statusVal.toUpperCase(),
      supplier_id: supplierId,
      supplier_name: supplierName,
      supplier_legal_entity: apiItem.supplier_legal_entity || supplierName,
      supplier_cr: apiItem.supplier_cr || apiItem.supplier?.cr_number || (supplierId ? `ID: ${supplierId}` : '-'),
      tax_id: apiItem.tax_id || apiItem.supplier?.tax_id || '-',
      destination_branch: destBranch,
      payment_terms: apiItem.metadata?.terms_and_conditions || apiItem.payment_terms || 'Standard Terms',
      zatca_status: apiItem.zatca_status || (statusVal === 'approved' ? 'Phase 2 Ready' : 'Draft'),
      subtotal: subtotal,
      vat_amount: vatTotal,
      freight_amount: shipping,
      grand_total: grandTotal,
      created_by_name: apiItem.created_by ? `User #${apiItem.created_by}` : 'Procurement Specialist',
      internal_notes: apiItem.metadata?.internal_notes || apiItem.internal_notes || '',
      is_urgent: statusVal === 'draft' && !!apiItem.metadata?.is_urgent,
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

  // Filter & Navigation
  public setFilter(tab: 'pending' | 'approved' | 'all'): void {
    this.activeFilter = tab;
    this.applyFilter();
  }

  public applyFilter(): void {
    let result = [...this.allOrders];

    if (this.activeFilter === 'pending') {
      result = result.filter(o => o.status === 'draft');
    } else if (this.activeFilter === 'approved') {
      result = result.filter(o => o.status === 'approved');
    }

    if (this.searchTerm.trim()) {
      const term = this.searchTerm.toLowerCase().trim();
      result = result.filter(o =>
        o.po_number.toLowerCase().includes(term) ||
        o.doc_ref.toLowerCase().includes(term) ||
        o.supplier_name.toLowerCase().includes(term) ||
        o.linked_rfq.toLowerCase().includes(term)
      );
    }

    this.filteredOrders = result;
  }

  public selectOrder(order: ApprovalPORecord): void {
    this.selectedOrder = order;
    this.approvalNotes = '';

    if (order && order.id) {
      this.loadOrderLines(order);
    }
  }

  public loadOrderLines(order: ApprovalPORecord): void {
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

  private mapApiLineToItem(l: any, i: number): ApprovalLineItem {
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

  private recalculateOrderTotals(order: ApprovalPORecord): void {
    if (!order.items || order.items.length === 0) return;
    const subtotal = order.items.reduce((sum, item) => sum + (item.subtotal || (item.qty * item.unit_price - (item.discount_amount || 0))), 0);
    const vatTotal = order.items.reduce((sum, item) => sum + item.tax_amount, 0);
    const grandTotal = order.items.reduce((sum, item) => sum + item.total_amount, 0) + (order.freight_amount || 0);

    order.subtotal = subtotal;
    order.vat_amount = vatTotal;
    order.grand_total = grandTotal;
  }

  public navigateToPoList(): void {
    this.router.navigate(['/purchase-orders/list']);
  }

  public navigateToCreate(): void {
    this.router.navigate(['/purchase-orders/new']);
  }

  /**
   * Approve Purchase Order
   * Endpoint: POST /api/purchase-orders/{purchase_order_id}/approve
   * Payload: { approved_by: 1, status: "approved" }
   */
  public approveOrder(order: ApprovalPORecord): void {
    if (!order) return;

    this.isApproving = true;
    const userId = this.getApprovedByUserId();
    const payload = {
      approved_by: userId,
      status: 'approved',
      notes: this.approvalNotes || 'Approved via Procurement Dashboard'
    };

    console.log(`Approving PO #${order.id} with payload:`, payload);

    this.poService.approvePurchaseOrder(order.id, payload).subscribe({
      next: (res) => {
        this.isApproving = false;
        this.toasty.success(`Purchase Order ${order.po_number} has been approved successfully!`, 'PO Approved');
        this.approvedSessionCount++;

        // Navigate to PO list screen
        this.router.navigate(['/purchase-orders/list']);
      },
      error: (err) => {
        this.isApproving = false;
        console.error('Error approving PO via API:', err);
        const msg = err?.error?.message || err?.message || 'Failed to approve purchase order';
        this.toasty.error(msg, 'Approval Error');
      }
    });
  }

  public rejectOrder(order: ApprovalPORecord): void {
    if (!order) return;
    const reason = prompt(`Enter rejection reason for ${order.po_number}:`, 'Pricing or budget review required');
    if (reason === null) return;

    order.status = 'rejected';
    order.status_label = 'Rejected';
    this.toasty.warning(`Purchase Order ${order.po_number} marked as Rejected.`, 'PO Rejected');
    this.applyFilter();

    if (this.filteredOrders.length > 0) {
      this.selectOrder(this.filteredOrders[0]);
    } else {
      this.selectedOrder = null;
    }
  }

  // Summary Metrics calculations
  get pendingCount(): number {
    return this.allOrders.filter(o => o.status === 'draft').length;
  }

  get totalPendingValue(): number {
    return this.allOrders
      .filter(o => o.status === 'draft')
      .reduce((sum, o) => sum + o.grand_total, 0);
  }

  get urgentCount(): number {
    return this.allOrders.filter(o => o.status === 'draft' && o.is_urgent).length;
  }

  get approvedCount(): number {
    return this.allOrders.filter(o => o.status === 'approved').length;
  }
}
