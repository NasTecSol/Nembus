import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink, RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { GoodsReceiptService, CreateGoodsReceiptPayload, GoodsReceiptItemPayload } from '../../../../core/services/goods-receipt.service';
import { PurchaseOrderService } from '../../../../core/services/purchase-order.service';
import { ToastyService } from '../../../../core/services/toasty.service';

export interface GrnLineItem {
  line_number: number;
  purchase_order_line_id: number | null;
  product_id: number;
  product_name: string;
  product_sku: string;
  product_variant_id: number | null;
  variant_name?: string | null;
  variant_sku?: string | null;
  uom_id: number;
  uom_name: string;
  unit_cost: number;
  po_quantity: number;
  quantity_received: number;
  quantity_rejected: number;
  rejection_reason: string;
  storage_location_id: number;
  batch_number: string;
  expiry_date: string | null;
  notes: string;
  line_total: number;
}

@Component({
  selector: 'app-add-goods-receipt',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RouterLink, RouterModule],
  templateUrl: './add-goods-receipt.component.html',
  styleUrl: './add-goods-receipt.component.scss'
})
export class AddGoodsReceiptComponent implements OnInit {
  // Primary Identifiers & Header Data
  public grnNumber: string = '';
  public deliveryNoteNumber: string = '';
  public receiptDate: string = '';
  public receiptTime: string = '09:30:00';
  public workflowStatus: string = 'draft';
  public notes: string = '';
  public inwardReceiptMode: 'po' | 'direct' = 'po';

  // Session & User Context
  public storeId: number = 1;
  public storeName: string = 'Central Distribution Store (STR-01)';
  public organizationId: number = 1;
  public receivedById: number = 1;
  public receivedByName: string = 'Marcus Vance (USR-1)';

  // Order & Supplier Context
  public purchaseOrderId: number | null = null;
  public supplierId: number = 1;
  public supplierName: string = 'Apex Global Logistics & Raw Materials Ltd';
  public supplierTaxId: string = 'Tax ID: US-EIN-992140';
  public selectedPo: any = null;

  // Transit & Telematics Metadata
  public carrier: string = 'Freightliner Truck #42 / Swift Overland';
  public containerNumber: string = 'MSCU-9028114';
  public sealNumber: string = 'SL-884210';
  public driverName: string = 'J. Callahan';
  public temperature: string = '+4.2°C';
  public dockStage: string = 'GATE-04 PHYSICAL INWARD OK';

  // State flags
  public isSaving: boolean = false;
  public isLoadingData: boolean = false;
  public isLoadingPoLines: boolean = false;
  public isMetadataExpanded: boolean = false;
  public lineSearchTerm: string = '';

  // Dropdown & Catalog Collections
  public purchaseOrders: any[] = [];
  public storesList: any[] = [];
  public suppliersList: any[] = [];
  public storageLocations: any[] = [];
  public uomList: any[] = [];
  public productsMap: Map<number, any> = new Map();
  public suppliersMap: Map<number, any> = new Map();

  // Active Goods Receipt Items
  public items: GrnLineItem[] = [];

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private goodsReceiptService: GoodsReceiptService,
    private poService: PurchaseOrderService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    this.initSessionAndDefaults();
    this.loadAllReferenceData();
  }

  /**
   * Initialize Session Defaults, GRN Number, User info and Current Date
   */
  private initSessionAndDefaults(): void {
    // 1. Session & Store Data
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

      // 2. User Info from token
      const decodedStr = localStorage.getItem('decoded');
      if (decodedStr) {
        const decoded = JSON.parse(decodedStr);
        if (decoded) {
          const uId = Number(decoded.user_id || decoded.id || 1);
          this.receivedById = !isNaN(uId) && uId > 0 ? uId : 1;
          const loginName = decoded.user_login || decoded.username || decoded.name || 'User';
          this.receivedByName = `${loginName} (USR-${this.receivedById})`;
        }
      }
    } catch (e) {
      console.error('Error initializing session data in AddGoodsReceiptComponent', e);
    }

    // 3. Default Dates & GRN Number
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    this.receiptDate = `${yyyy}-${mm}-${dd}`;
    this.grnNumber = this.generateGrnNumber();
    this.deliveryNoteNumber = `DN-${Math.floor(1000 + Math.random() * 9000)}`;
  }

  public generateGrnNumber(): string {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const randomSuffix = String(Math.floor(1000 + Math.random() * 9000));
    return `GRN-${yyyy}${mm}${dd}-${randomSuffix}`;
  }

  /**
   * Load Reference data (Stores, Suppliers, Storage Locations, UOMs, Master Products, POs)
   */
  public loadAllReferenceData(): void {
    this.isLoadingData = true;

    // 1. Stores
    this.poService.getStores(this.organizationId).subscribe({
      next: (stores) => {
        if (stores && stores.length > 0) {
          this.storesList = stores;
          const currentStore = stores.find(s => Number(s.id) === Number(this.storeId));
          if (currentStore) {
            this.storeName = currentStore.name || currentStore.store_name || this.storeName;
          }
        }
      },
      error: (err) => console.error('Error loading stores:', err)
    });

    // 2. Storage Locations for current store
    this.loadStorageLocations();

    // 3. Suppliers
    this.poService.getSuppliers(this.organizationId).subscribe({
      next: (suppliers) => {
        if (suppliers && suppliers.length > 0) {
          this.suppliersList = suppliers;
          suppliers.forEach(s => {
            this.suppliersMap.set(Number(s.id), s);
          });
          if (this.supplierId && this.suppliersMap.has(this.supplierId)) {
            const supp = this.suppliersMap.get(this.supplierId);
            this.supplierName = supp.name || supp.partner_name || supp.company_name || this.supplierName;
            this.supplierTaxId = supp.tax_id ? `Tax ID: ${supp.tax_id}` : (supp.cr_number ? `CR: ${supp.cr_number}` : this.supplierTaxId);
          }
        }
      },
      error: (err) => console.error('Error loading suppliers:', err)
    });

    // 4. Products Master Catalog
    this.poService.getProducts(this.organizationId).subscribe({
      next: (prods) => {
        if (prods && prods.length > 0) {
          prods.forEach(p => {
            const id = Number(p.id ?? p.product_id ?? p.productId);
            this.productsMap.set(id, p);
          });
        }
      },
      error: (err) => console.error('Error loading products catalog:', err)
    });

    // 5. UOMs
    this.poService.getUoms().subscribe({
      next: (uoms) => {
        if (uoms && uoms.length > 0) {
          this.uomList = uoms;
        }
      },
      error: (err) => console.error('Error loading UOMs:', err)
    });

    // 6. Purchase Orders List
    this.poService.getPurchaseOrders(this.organizationId, undefined, 1, 100).subscribe({
      next: (res: any) => {
        this.isLoadingData = false;
        const pos = Array.isArray(res) ? res : (res?.data || []);
        if (Array.isArray(pos) && pos.length > 0) {
          this.purchaseOrders = pos;
        } else {
          this.purchaseOrders = [];
        }

        // Check if queryParam poId, purchase_order_id or po_id was passed to auto-select
        this.route.queryParams.subscribe(params => {
          const poParam = params['poId'] || params['purchase_order_id'] || params['po_id'] || params['id'];
          if (poParam) {
            const poIdNum = Number(poParam);
            if (poIdNum) {
              this.purchaseOrderId = poIdNum;
              this.onPurchaseOrderChange();
            }
          } else if (!this.purchaseOrderId && this.purchaseOrders.length > 0) {
            // Auto-select first available PO
            this.purchaseOrderId = Number(this.purchaseOrders[0].id);
            this.onPurchaseOrderChange();
          }
        });
      },
      error: (err) => {
        this.isLoadingData = false;
        console.error('Error loading purchase orders:', err);
      }
    });
  }

  /**
   * Load Storage Locations for currently selected store
   */
  public loadStorageLocations(): void {
    this.goodsReceiptService.getStorageLocations(this.storeId, this.organizationId).subscribe({
      next: (locs) => {
        if (locs && locs.length > 0) {
          this.storageLocations = locs;
        } else {
          // Fallback mock storage locations
          this.storageLocations = [
            { id: 1, name: 'Zone A - Bay 01 (LOC-A01)', code: 'LOC-A01' },
            { id: 2, name: 'Zone B - Shelf 02 (LOC-B02)', code: 'LOC-B02' },
            { id: 3, name: 'Zone C - Bin 03 (LOC-C03)', code: 'LOC-C03' },
            { id: 4, name: 'Inspection Hold Bay-01', code: 'HOLD-01' }
          ];
        }

        // Update items default storage location if not yet set
        if (this.items && this.items.length > 0 && this.storageLocations.length > 0) {
          const defaultLocId = Number(this.storageLocations[0].id);
          this.items.forEach(it => {
            if (!it.storage_location_id) {
              it.storage_location_id = defaultLocId;
            }
          });
        }
      },
      error: (err) => {
        console.error('Error loading storage locations:', err);
        this.storageLocations = [
          { id: 1, name: 'Central Receiving Dock Bay 1', code: 'CRD-01' },
          { id: 2, name: 'Inspection Hold Bay-01', code: 'HOLD-01' }
        ];
      }
    });
  }

  /**
   * Handle Store selection change
   */
  public onStoreChange(): void {
    const currentStore = this.storesList.find(s => Number(s.id) === Number(this.storeId));
    if (currentStore) {
      this.storeName = currentStore.name || currentStore.store_name || this.storeName;
    }
    this.loadStorageLocations();
  }

  /**
   * Triggered when Purchase Order dropdown changes
   */
  public onPurchaseOrderChange(): void {
    if (!this.purchaseOrderId) {
      this.selectedPo = null;
      this.items = [];
      return;
    }

    const poIdNum = Number(this.purchaseOrderId);
    this.selectedPo = this.purchaseOrders.find(p => Number(p.id ?? p.purchase_order_id ?? p.po_id) === poIdNum);

    if (this.selectedPo) {
      // 1. Supplier data from PO
      if (this.selectedPo.supplier_id) {
        this.supplierId = Number(this.selectedPo.supplier_id);
        const supp = this.suppliersMap.get(this.supplierId);
        if (supp) {
          this.supplierName = supp.name || supp.partner_name || supp.company_name || this.selectedPo.supplier_name || this.supplierName;
          this.supplierTaxId = supp.tax_id ? `Tax ID: ${supp.tax_id}` : (supp.cr_number ? `ID: ${supp.cr_number}` : this.supplierTaxId);
        } else {
          this.supplierName = this.selectedPo.supplier_name || this.selectedPo.supplier_legal_entity || `Supplier #${this.supplierId}`;
          this.supplierTaxId = this.selectedPo.tax_id ? `Tax ID: ${this.selectedPo.tax_id}` : (this.selectedPo.supplier_cr || '-');
        }
      }

      // 2. Destination Store from PO
      if (this.selectedPo.store_id) {
        this.storeId = Number(this.selectedPo.store_id);
        this.onStoreChange();
      }

      // 3. Fetch lines from API
      this.loadPoLines(poIdNum);
    }
  }

  /**
   * Fetch line items from /api/purchase-orders/{id}/lines
   */
  public loadPoLines(poId: number): void {
    this.isLoadingPoLines = true;
    this.poService.getPurchaseOrderLines(poId).subscribe({
      next: (lines) => {
        this.isLoadingPoLines = false;
        if (Array.isArray(lines) && lines.length > 0) {
          this.items = lines.map((l: any, i: number) => this.mapLineToGrnItem(l, i));
        } else if (this.selectedPo && this.selectedPo.items && this.selectedPo.items.length > 0) {
          // Fallback to embedded items in PO object
          this.items = this.selectedPo.items.map((l: any, i: number) => this.mapLineToGrnItem(l, i));
        } else {
          this.items = [];
        }
      },
      error: (err) => {
        this.isLoadingPoLines = false;
        console.error(`Error loading lines for PO #${poId}:`, err);
        if (this.selectedPo && this.selectedPo.items && this.selectedPo.items.length > 0) {
          this.items = this.selectedPo.items.map((l: any, i: number) => this.mapLineToGrnItem(l, i));
        } else {
          this.items = [];
        }
      }
    });
  }

  /**
   * Map a PO Line object into a GrnLineItem
   */
  private mapLineToGrnItem(l: any, i: number): GrnLineItem {
    const prodId = Number(l.product_id || l.productId || 1);
    const prod = this.productsMap.get(prodId);

    const orderedQty = Number(l.quantity ?? l.qty ?? 0);
    const receivedSoFar = Number(l.received_quantity || 0);
    const pendingQty = Math.max(0, orderedQty - receivedSoFar) || orderedQty;
    const unitCost = Number(l.unit_price ?? l.unitPrice ?? l.unit_cost ?? (prod?.cost_price || 0));

    const defaultLocId = this.storageLocations.length > 0 ? Number(this.storageLocations[0].id) : 1;
    const batchNo = l.batch_number || `BATCH-${new Date().getFullYear()}-${String(i + 1).padStart(2, '0')}`;

    const prodName = l.product_name || l.name || l.metadata?.product_name || prod?.name || prod?.product_name || `Product #${prodId}`;
    const prodSku = l.variant_sku || l.product_sku || l.sku || l.metadata?.sku || prod?.sku || '-';

    return {
      line_number: Number(l.line_number) || (i + 1),
      purchase_order_line_id: Number(l.id ?? l.purchase_order_line_id ?? (i + 1)),
      product_id: prodId,
      product_name: prodName,
      product_sku: prodSku,
      product_variant_id: l.product_variant_id ? Number(l.product_variant_id) : null,
      variant_name: l.variant_name || l.metadata?.variant_name || null,
      variant_sku: l.variant_sku || l.metadata?.variant_sku || null,
      uom_id: Number(l.uom_id || prod?.base_uom_id || 1),
      uom_name: l.uom_name || l.uom?.name || (prod?.base_uom_code || 'PCS'),
      unit_cost: unitCost,
      po_quantity: orderedQty,
      quantity_received: pendingQty,
      quantity_rejected: 0,
      rejection_reason: '',
      storage_location_id: defaultLocId,
      batch_number: batchNo,
      expiry_date: l.expiry_date || null,
      notes: '',
      line_total: pendingQty * unitCost
    };
  }

  /**
   * Recalculate line totals and QA deviations when inputs change
   */
  public onQuantityReceivedChange(item: GrnLineItem): void {
    const qtyRecv = Number(item.quantity_received) || 0;
    const unitCost = Number(item.unit_cost) || 0;
    item.line_total = Number((qtyRecv * unitCost).toFixed(2));
  }

  public onQuantityRejectedChange(item: GrnLineItem): void {
    const qtyRej = Number(item.quantity_rejected) || 0;
    if (qtyRej > 0 && !item.rejection_reason) {
      item.rejection_reason = 'Damaged / QA Spec Mismatch';
    } else if (qtyRej === 0) {
      item.rejection_reason = '';
    }
  }

  /**
   * Add a new custom product line
   */
  public addProductLine(): void {
    const nextLineNo = this.items.length + 1;
    const defaultLocId = this.storageLocations.length > 0 ? Number(this.storageLocations[0].id) : 1;

    this.items.push({
      line_number: nextLineNo,
      purchase_order_line_id: null,
      product_id: 1,
      product_name: 'Custom Inward Item',
      product_sku: `SKU-INW-${nextLineNo}`,
      product_variant_id: null,
      variant_name: null,
      variant_sku: null,
      uom_id: 1,
      uom_name: 'PCS',
      unit_cost: 0,
      po_quantity: 0,
      quantity_received: 1,
      quantity_rejected: 0,
      rejection_reason: '',
      storage_location_id: defaultLocId,
      batch_number: `BATCH-${new Date().getFullYear()}-${String(nextLineNo).padStart(2, '0')}`,
      expiry_date: null,
      notes: '',
      line_total: 0
    });
  }

  /**
   * Remove a line item
   */
  public removeLine(index: number): void {
    this.items.splice(index, 1);
    this.items.forEach((it, idx) => it.line_number = idx + 1);
  }

  /**
   * Auto fill received quantities from PO line quantities
   */
  public autoFillFromPo(): void {
    if (!this.items || this.items.length === 0) {
      this.toasty.warning('No line items to fill.', 'Warning');
      return;
    }

    this.items.forEach(item => {
      item.quantity_received = item.po_quantity || 1;
      item.quantity_rejected = 0;
      item.rejection_reason = '';
      this.onQuantityReceivedChange(item);
    });

    this.toasty.success('All line quantities filled from Purchase Order schedule.', 'Auto-filled');
  }

  /**
   * Toggle Metadata Accordion
   */
  public toggleMetadata(): void {
    this.isMetadataExpanded = !this.isMetadataExpanded;
  }

  /**
   * Clear all lines
   */
  public clearAllLines(): void {
    if (confirm('Are you sure you want to clear all receipt lines?')) {
      this.items = [];
    }
  }

  /**
   * Filtered line items for search
   */
  get filteredItems(): GrnLineItem[] {
    if (!this.lineSearchTerm.trim()) {
      return this.items;
    }
    const term = this.lineSearchTerm.toLowerCase().trim();
    return this.items.filter(it =>
      it.product_name.toLowerCase().includes(term) ||
      it.product_sku.toLowerCase().includes(term) ||
      (it.batch_number && it.batch_number.toLowerCase().includes(term))
    );
  }

  // Summary Metrics
  get totalSkuCount(): number {
    return this.items.length;
  }

  get totalOrderedQty(): number {
    return this.items.reduce((sum, it) => sum + (Number(it.po_quantity) || 0), 0);
  }

  get totalAcceptedQty(): number {
    return this.items.reduce((sum, it) => sum + (Number(it.quantity_received) || 0), 0);
  }

  get totalRejectedQty(): number {
    return this.items.reduce((sum, it) => sum + (Number(it.quantity_rejected) || 0), 0);
  }

  get totalNetValue(): number {
    return this.items.reduce((sum, it) => sum + (it.line_total || 0), 0);
  }

  get hasRejectedItems(): boolean {
    return this.totalRejectedQty > 0;
  }

  get allLocationsAssigned(): boolean {
    return this.items.length > 0 && this.items.every(it => it.storage_location_id > 0);
  }

  get isPoMatch(): boolean {
    return this.totalOrderedQty > 0 && this.totalAcceptedQty === this.totalOrderedQty;
  }

  /**
   * Helper to format date strings to ISO 8601 strings expected by Go backend (e.g. 2026-09-09T00:00:00Z)
   */
  private toIsoString(dateValue: string | Date | null | undefined): string | null {
    if (!dateValue || String(dateValue).trim() === '') return null;
    const str = String(dateValue).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      return `${str}T00:00:00Z`;
    }
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }

  /**
   * Validate and Submit Goods Receipt Note
   * POST /api/goods-receipt-notes
   */
  public createGoodsReceipt(status: 'draft' | 'confirmed' = 'confirmed'): void {
    // 1. Validations
    if (!this.grnNumber.trim()) {
      this.toasty.error('Please specify a valid GRN Number.', 'Validation Error');
      return;
    }

    if (!this.deliveryNoteNumber.trim()) {
      this.toasty.error('Please enter the Delivery Note / Waybill Number (DN #).', 'Validation Error');
      return;
    }

    if (!this.storeId) {
      this.toasty.error('Please select a destination store.', 'Validation Error');
      return;
    }

    if (this.items.length === 0) {
      this.toasty.error('Please add at least one line item to create the Goods Receipt Note.', 'Validation Error');
      return;
    }

    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      const recv = Number(item.quantity_received) || 0;
      const rej = Number(item.quantity_rejected) || 0;

      if (recv === 0 && rej === 0) {
        this.toasty.error(`Line #${item.line_number} (${item.product_name}) must have either received or rejected quantity greater than 0.`, 'Validation Error');
        return;
      }

      if (!item.storage_location_id) {
        this.toasty.error(`Please assign a Storage Location for line #${item.line_number} (${item.product_name}).`, 'Validation Error');
        return;
      }
    }

    this.isSaving = true;

    // 2. Build Payload with ISO 8601 Timestamps
    const formattedReceiptDate = this.toIsoString(this.receiptDate) || new Date().toISOString();

    const itemsPayload: GoodsReceiptItemPayload[] = this.items.map(item => ({
      batch_number: item.batch_number || '',
      expiry_date: this.toIsoString(item.expiry_date),
      notes: item.notes || item.rejection_reason || '',
      product_id: Number(item.product_id),
      product_variant_id: item.product_variant_id ? Number(item.product_variant_id) : null,
      purchase_order_line_id: item.purchase_order_line_id ? Number(item.purchase_order_line_id) : null,
      quantity_received: Number(item.quantity_received) || 0,
      quantity_rejected: Number(item.quantity_rejected) || 0,
      rejection_reason: item.rejection_reason || '',
      storage_location_id: Number(item.storage_location_id) || 1,
      unit_cost: Number(item.unit_cost) || 0,
      uom_id: Number(item.uom_id) || 1
    }));

    const payload: CreateGoodsReceiptPayload = {
      delivery_note_number: this.deliveryNoteNumber,
      grn_number: this.grnNumber,
      items: itemsPayload,
      metadata: {
        carrier: this.carrier || '',
        container_number: this.containerNumber || '',
        seal_number: this.sealNumber || '',
        driver_name: this.driverName || '',
        temperature: this.temperature || '',
        dock_stage: this.dockStage || '',
        workflow_status: status
      },
      notes: this.notes || 'Inward physical clearance verified at receiving dock.',
      organization_id: Number(this.organizationId) || 1,
      purchase_order_id: this.purchaseOrderId ? Number(this.purchaseOrderId) : null,
      receipt_date: formattedReceiptDate,
      received_by: Number(this.receivedById) || 1,
      store_id: Number(this.storeId) || 1,
      supplier_id: Number(this.supplierId) || 1
    };

    console.log('Submitting Goods Receipt Note with payload:', payload);

    this.goodsReceiptService.createGoodsReceipt(payload).subscribe({
      next: (res) => {
        this.isSaving = false;
        this.toasty.success(`Goods Receipt Note ${this.grnNumber} created successfully!`, 'GRN Confirmed');
        this.router.navigate(['/goods-receipts/list']);
      },
      error: (err) => {
        this.isSaving = false;
        console.error('Error creating goods receipt note:', err);
        const errMsg = err?.error?.message || err?.message || 'Failed to create Goods Receipt Note. Please verify fields and try again.';
        this.toasty.error(errMsg, 'Creation Failed');
      }
    });
  }

  public cancel(): void {
    this.router.navigate(['/goods-receipts/list']);
  }
}
