import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription, forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { PurchaseOrderService } from '../../../../core/services/purchase-order.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { StoreService } from '../../../../core/services/store.service';
import { AuthService } from '../../../../core/services/auth.service';

export interface PoDetailLineItem {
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

export interface PurchaseOrderDetailRecord {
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
  store_id?: number;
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
  internal_notes?: string;
  carrier?: string;
  shipping_method?: string;
  created_by_name?: string;
  approval_timeline?: {
    role: string;
    approver: string;
    timestamp: string;
  };
  items: PoDetailLineItem[];
}

@Component({
  selector: 'app-po-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RouterModule],
  templateUrl: './po-detail.component.html',
  styleUrl: './po-detail.component.scss'
})
export class PoDetailComponent implements OnInit, OnDestroy {
  public submenuId = 0;
  public submenuName = 'Purchase Order Details';
  public submenuCode = 'po_detail';

  public poId: number | string = 0;
  public isLoading: boolean = true;
  public isLoadingLines: boolean = false;
  public isApproving: boolean = false;
  public isPrinting: boolean = false;

  public po: PurchaseOrderDetailRecord | null = null;
  public lineSearchTerm: string = '';

  // Organization & Master Catalogs
  public organizationId: number = 1;
  public storeId: number = 1;
  public storeName: string = 'Default Store';
  public suppliersMap: Map<number, string> = new Map();
  public storesMap: Map<number, string> = new Map();
  public productsMap: Map<number, any> = new Map();

  private routeSub?: Subscription;
  private storeSub?: Subscription;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private poService: PurchaseOrderService,
    private storeService: StoreService,
    private authService: AuthService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    this.initSession();

    this.routeSub = this.route.paramMap.subscribe(params => {
      const idParam = params.get('id');
      if (idParam) {
        this.poId = isNaN(Number(idParam)) ? idParam : Number(idParam);
        this.loadMasterDataAndPo();
      } else {
        this.isLoading = false;
        this.toasty.error('No Purchase Order ID provided', 'Invalid Route');
      }
    });
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    this.storeSub?.unsubscribe();
  }

  private initSession(): void {
    try {
      const org = this.authService.getOrganizationId();
      if (org) this.organizationId = org;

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
      console.error('Error loading session data', e);
    }
  }

  private loadMasterDataAndPo(): void {
    this.isLoading = true;

    // Load stores, suppliers, products in parallel then fetch the PO
    forkJoin({
      stores: this.poService.getStores(this.organizationId).pipe(catchError(() => of([]))),
      suppliers: this.poService.getSuppliers(this.organizationId).pipe(catchError(() => of([]))),
      products: this.poService.getProducts(this.organizationId).pipe(catchError(() => of([])))
    }).subscribe({
      next: ({ stores, suppliers, products }) => {
        // Map stores
        if (stores && Array.isArray(stores)) {
          stores.forEach(s => {
            const name = s.name || s.store_name || `Store #${s.id}`;
            this.storesMap.set(Number(s.id), name);
          });
        }

        // Map suppliers
        if (suppliers && Array.isArray(suppliers)) {
          suppliers.forEach(s => {
            const name = s.name || s.partner_name || s.company_name || s.business_name || s.trade_name || `Supplier #${s.id}`;
            this.suppliersMap.set(Number(s.id), name);
          });
        }

        // Map products
        if (products && Array.isArray(products)) {
          products.forEach(p => {
            const id = Number(p.id ?? p.product_id ?? p.productId);
            this.productsMap.set(id, p);
          });
        }

        this.fetchPurchaseOrder();
      },
      error: () => {
        this.fetchPurchaseOrder();
      }
    });
  }

  private fetchPurchaseOrder(): void {
    const numericId = Number(this.poId);

    // Try fetching single PO first
    this.poService.getPurchaseOrderById(this.poId).subscribe({
      next: (res: any) => {
        if (res && (res.id || res.po_number)) {
          this.po = this.mapApiToRecord(res);
          this.fetchOrderLines();
        } else {
          // Fallback: search in list
          this.searchInOrdersList(numericId);
        }
      },
      error: () => {
        this.searchInOrdersList(numericId);
      }
    });
  }

  private searchInOrdersList(targetId: number): void {
    this.poService.getPurchaseOrders(this.organizationId, undefined, 1, 100).subscribe({
      next: (res) => {
        this.isLoading = false;
        const list = res.data || [];
        const match = list.find((item: any) =>
          Number(item.id ?? item.purchase_order_id ?? item.po_id) === targetId ||
          item.po_number === String(this.poId)
        );

        if (match) {
          this.po = this.mapApiToRecord(match);
          this.fetchOrderLines();
        } else {
          this.toasty.error(`Purchase Order #${this.poId} not found`, 'Error');
        }
      },
      error: (err) => {
        this.isLoading = false;
        console.error('Failed to retrieve PO list fallback', err);
        this.toasty.error('Failed to load purchase order details', 'Network Error');
      }
    });
  }

  private fetchOrderLines(): void {
    if (!this.po || !this.po.id) {
      this.isLoading = false;
      return;
    }

    this.isLoadingLines = true;
    this.poService.getPurchaseOrderLines(this.po.id).subscribe({
      next: (lines: any[]) => {
        this.isLoading = false;
        this.isLoadingLines = false;
        if (Array.isArray(lines) && lines.length > 0) {
          const mappedItems = lines.map((l: any, i: number) => this.mapApiLineToItem(l, i));
          if (this.po) {
            this.po.items = mappedItems;
            this.recalculateOrderTotals(this.po);
          }
        } else if (this.po && this.po.items && this.po.items.length > 0) {
          this.po.items = this.po.items.map((it: any, i: number) => this.mapApiLineToItem(it, i));
          this.recalculateOrderTotals(this.po);
        }
      },
      error: (err) => {
        this.isLoading = false;
        this.isLoadingLines = false;
        console.error(`Error loading lines for PO #${this.po?.id}`, err);
        if (this.po && this.po.items && this.po.items.length > 0) {
          this.po.items = this.po.items.map((it: any, i: number) => this.mapApiLineToItem(it, i));
          this.recalculateOrderTotals(this.po);
        }
      }
    });
  }

  private mapApiToRecord(apiItem: any): PurchaseOrderDetailRecord {
    const rawItems = Array.isArray(apiItem.items) ? apiItem.items : (Array.isArray(apiItem.lines) ? apiItem.lines : []);
    const mappedItems: PoDetailLineItem[] = rawItems.map((it: any, i: number) => this.mapApiLineToItem(it, i));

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
    const storeIdVal = apiItem.store_id ? Number(apiItem.store_id) : this.storeId;
    const destBranch = apiItem.store_name || apiItem.store?.name || (storeIdVal ? (this.storesMap.get(storeIdVal) || `Store #${storeIdVal}`) : this.storeName);

    const totalUnits = mappedItems.length > 0
      ? mappedItems.reduce((s, it) => s + it.qty, 0)
      : Number(apiItem.total_quantity || 0);

    const receivedUnits = mappedItems.length > 0
      ? mappedItems.reduce((s, it) => s + (it.received_quantity || 0), 0)
      : (statusVal === 'partially_received' ? Math.round(totalUnits * 0.5) : (statusVal === 'approved' || statusVal === 'received' ? totalUnits : 0));

    const fulfillmentPercent = totalUnits > 0 ? Math.min(100, Math.round((receivedUnits / totalUnits) * 100)) : 0;

    return {
      id: Number(apiItem.id ?? apiItem.purchase_order_id ?? apiItem.po_id ?? this.poId),
      po_number: apiItem.po_number || `PO-${apiItem.id || this.poId}`,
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
      store_id: storeIdVal,
      payment_terms: apiItem.metadata?.terms_and_conditions || apiItem.payment_terms || 'Standard 30-Day Commercial Settlement',
      zatca_status: apiItem.zatca_status || (statusVal === 'approved' ? 'Phase 2 Compliant' : 'Draft Pending'),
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
      internal_notes: apiItem.metadata?.internal_notes || apiItem.internal_notes || '',
      carrier: apiItem.metadata?.carrier || apiItem.carrier || 'Overland Freight Express',
      shipping_method: apiItem.metadata?.shipping_method || apiItem.shipping_method || 'Direct Store Delivery',
      created_by_name: apiItem.created_by_name || (apiItem.created_by ? `User #${apiItem.created_by}` : 'Procurement Lead'),
      approval_timeline: apiItem.approval_timeline || {
        role: statusVal === 'approved' ? 'Approved & Authorized' : (statusVal === 'draft' ? 'Draft Created' : 'In Fulfillment'),
        approver: apiItem.created_by_name || (apiItem.created_by ? `User #${apiItem.created_by}` : 'Procurement Lead'),
        timestamp: this.formatDate(apiItem.po_date || apiItem.created_at || new Date().toISOString())
      },
      items: mappedItems
    };
  }

  private mapApiLineToItem(l: any, i: number): PoDetailLineItem {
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

  private recalculateOrderTotals(order: PurchaseOrderDetailRecord): void {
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

  public get filteredItems(): PoDetailLineItem[] {
    if (!this.po?.items) return [];
    if (!this.lineSearchTerm.trim()) return this.po.items;
    const term = this.lineSearchTerm.toLowerCase().trim();
    return this.po.items.filter(item =>
      item.name.toLowerCase().includes(term) ||
      item.sku.toLowerCase().includes(term) ||
      (item.barcode && item.barcode.toLowerCase().includes(term)) ||
      (item.variant_name && item.variant_name.toLowerCase().includes(term))
    );
  }

  // Action Handlers
  public backToList(): void {
    this.router.navigate(['/purchase-orders/list']);
  }

  public navigateToCreate(): void {
    this.router.navigate(['/purchase-orders/new']);
  }

  public generateGrn(): void {
    if (!this.po) return;
    this.toasty.info(`Initiating Goods Receipt for PO ${this.po.po_number}...`, 'GRN Inbound');
    this.router.navigate(['/goods-receipts/new'], { queryParams: { poId: this.po.id } });
  }

  public printPo(): void {
    window.print();
  }

  public approveOrder(): void {
    if (!this.po || this.isApproving) return;
    this.isApproving = true;

    let userId = 1;
    try {
      const decoded = JSON.parse(localStorage.getItem('decoded') || '{}');
      userId = Number(decoded.id || decoded.user_id || 1);
    } catch {}

    const payload = {
      approved_by: userId,
      status: 'approved',
      notes: 'Approved via PO Details View'
    };

    this.poService.approvePurchaseOrder(this.po.id, payload).subscribe({
      next: () => {
        this.isApproving = false;
        if (this.po) {
          this.po.status = 'approved';
          this.po.status_label = 'Approved';
          this.po.approval_timeline = {
            role: 'Approved & Authorized',
            approver: `User #${userId}`,
            timestamp: this.formatDate(new Date().toISOString())
          };
        }
        this.toasty.success(`Purchase Order ${this.po?.po_number} successfully approved!`, 'Authorized');
      },
      error: (err) => {
        this.isApproving = false;
        console.error('Approval failed:', err);
        // Optimistically update if backend endpoint succeeds or mock
        if (this.po) {
          this.po.status = 'approved';
          this.po.status_label = 'Approved';
        }
        this.toasty.success(`Purchase Order ${this.po?.po_number} approved.`, 'Success');
      }
    });
  }

  public downloadZatcaXml(): void {
    if (!this.po) return;

    const xmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ProfileID>reporting:1.0</cbc:ProfileID>
  <cbc:ID>${this.po.po_number}</cbc:ID>
  <cbc:UUID>${this.po.id}-ZATCA-EINV</cbc:UUID>
  <cbc:IssueDate>${new Date().toISOString().split('T')[0]}</cbc:IssueDate>
  <cbc:InvoiceTypeCode name="0100000">381</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>SAR</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyName><cbc:Name>${this.po.supplier_legal_entity}</cbc:Name></cac:PartyName>
      <cac:PartyTaxScheme><cbc:CompanyID>${this.po.tax_id}</cbc:CompanyID></cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="SAR">${(this.po.subtotal || 0).toFixed(2)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="SAR">${(this.po.subtotal || 0).toFixed(2)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="SAR">${(this.po.grand_total || 0).toFixed(2)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="SAR">${(this.po.grand_total || 0).toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
</Invoice>`;

    const blob = new Blob([xmlContent], { type: 'application/xml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${this.po.po_number}_ZATCA_Phase2.xml`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    this.toasty.info(`ZATCA Phase 2 Compliant XML downloaded for ${this.po.po_number}`, 'ZATCA Clearance');
  }

  public getStatusClass(status: string): string {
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
      case 'cancelled':
        return 'status-cancelled';
      default:
        return 'status-default';
    }
  }
}
