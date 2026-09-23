import { Component, OnInit, OnDestroy, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { PurchaseOrderService, CreatePurchaseOrderPayload } from '../../../../core/services/purchase-order.service';
import { ToastyService } from '../../../../core/services/toasty.service';

export interface OptionItem {
  id: number | string;
  name: string;
  code?: string;
}

export interface PurchaseOrderLine {
  productId: number | null;
  productVariantId: number | null;
  sku: string;
  productName: string;
  qty: number;
  uomId: number;
  uomCode: string;
  unitPrice: number;
  discountPercent?: number;
  discountAmount: number;
  taxPercent: number;
  taxAmount: number;
  variants?: any[];
  contract?: any;

  // Search UI state for this line
  searchTerm?: string;
  isSearching?: boolean;
  isDropdownOpen?: boolean;
  searchResults?: any[];
  selectedProduct?: any;
}

@Component({
  selector: 'app-create-po',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './create-po.component.html',
  styleUrl: './create-po.component.scss'
})
export class CreatePoComponent implements OnInit, OnDestroy {
  submenuId = 0;
  submenuName = 'Create Purchase Order';
  submenuCode = 'create_po';

  public isSaving = false;
  public isLoadingData = false;

  public supplierOptions: OptionItem[] = [];
  public warehouseOptions: OptionItem[] = [];
  public priceListOptions: OptionItem[] = [];
  public uomList: any[] = [];
  public productList: any[] = [];
  public priceContracts: any[] = [];
  public priceContractsMap: Map<number, any> = new Map();

  private searchSubject = new Subject<{ line: PurchaseOrderLine; query: string }>();
  private searchSub?: Subscription;

  public todayStr = new Date().toISOString().split('T')[0];
  public nextWeekStr = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  public po = {
    supplierId: null as number | null,
    storeId: 1,
    priceListId: 1,
    poDate: this.todayStr,
    expectedDate: this.nextWeekStr,
    poNumber: this.generatePoNumber(),
    status: 'draft',
    referenceNumber: '',
    internalNotes: '',
    shippingCost: 0,
    carrier: '',
    shippingMethod: '',
    termsAndConditions: '',
  };

  public lines: PurchaseOrderLine[] = [
    {
      productId: null,
      productVariantId: null,
      sku: '',
      productName: '',
      searchTerm: '',
      qty: 1,
      uomId: 1,
      uomCode: 'PCS',
      unitPrice: 0,
      discountPercent: 0,
      discountAmount: 0,
      taxPercent: 15,
      taxAmount: 0,
      variants: [],
      searchResults: [],
      isDropdownOpen: false,
      isSearching: false
    }
  ];

  constructor(
    private router: Router,
    private purchaseOrderService: PurchaseOrderService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    this.po.storeId = this.getStoreId();
    this.searchSub = this.searchSubject
      .pipe(debounceTime(250))
      .subscribe(({ line, query }) => {
        this.executeProductSearch(line, query);
      });
    this.loadDropdownData();
  }

  ngOnDestroy(): void {
    if (this.searchSub) {
      this.searchSub.unsubscribe();
    }
  }

  /**
   * Extract user_id from decoded token stored in localStorage
   */
  getCreatedByUserId(): number {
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

  /**
   * Extract organization_id from store_data in localStorage
   */
  getOrganizationId(): number {
    try {
      const storeDataStr = localStorage.getItem('store_data');
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        if (storeData && storeData.organization_id) {
          return Number(storeData.organization_id);
        }
      }
    } catch (e) {
      console.error('Error reading organization_id from store_data', e);
    }
    return 1;
  }

  /**
   * Extract store_id from localStorage
   */
  getStoreId(): number {
    const storeId = localStorage.getItem('store_id');
    return storeId ? Number(storeId) : 1;
  }

  /**
   * Generate auto formatted PO Number: PO-YYYYMMDD-XXXX
   */
  generatePoNumber(): string {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const randomSuffix = String(Math.floor(1000 + Math.random() * 9000));
    return `PO-${yyyy}${mm}${dd}-${randomSuffix}`;
  }

  /**
   * Load all dropdown data from backend services
   */
  loadDropdownData(): void {
    this.isLoadingData = true;
    const orgId = this.getOrganizationId();

    // 1. Fetch Suppliers
    this.purchaseOrderService.getSuppliers(orgId).subscribe({
      next: (suppliers) => {
        if (suppliers && suppliers.length > 0) {
          this.supplierOptions = suppliers.map(s => {
            const partnerName = s.name || s.partner_name || s.company_name || s.business_name || s.trade_name || s.contact_name || `Supplier #${s.id}`;
            const label = s.code ? `${s.code} - ${partnerName}` : partnerName;
            return {
              id: Number(s.id),
              name: label,
              code: s.code
            };
          });
          if (!this.po.supplierId && this.supplierOptions.length > 0) {
            this.po.supplierId = Number(this.supplierOptions[0].id);
          }
          if (this.po.supplierId) {
            this.onSupplierChange();
          }
        } else {
          this.supplierOptions = [
            { id: 1, name: 'Global Tech Solutions Inc.' },
            { id: 2, name: 'Prime Logistics Group' },
            { id: 3, name: 'Office Depot Wholesale' },
            { id: 5, name: 'MechSystems Inc.' }
          ];
          if (!this.po.supplierId) {
            this.po.supplierId = 1;
            this.onSupplierChange();
          }
        }
      },
      error: (err) => {
        console.error('Error loading suppliers', err);
      }
    });

    // 2. Fetch Stores / Warehouses
    this.purchaseOrderService.getStores(orgId).subscribe({
      next: (stores) => {
        if (stores && stores.length > 0) {
          this.warehouseOptions = stores.map(st => ({
            id: Number(st.id),
            name: st.name || st.store_name || `Store #${st.id}`
          }));
        } else {
          this.warehouseOptions = [
            { id: 1, name: 'Main Distribution Center (East)' },
            { id: 2, name: 'West Coast Hub' },
            { id: 8, name: 'NasaR Cafe & Restaurant' }
          ];
        }
      },
      error: (err) => {
        console.error('Error loading stores', err);
      }
    });

    // 3. Fetch Price Lists
    this.purchaseOrderService.getPriceLists(orgId).subscribe({
      next: (priceLists) => {
        if (priceLists && priceLists.length > 0) {
          this.priceListOptions = priceLists.map(pl => ({
            id: Number(pl.id),
            name: pl.name || pl.price_list_name || `Price List #${pl.id}`
          }));
          if (this.priceListOptions.length > 0) {
            this.po.priceListId = Number(this.priceListOptions[0].id);
          }
        } else {
          this.priceListOptions = [
            { id: 1, name: 'Standard Purchasing Price List' },
            { id: 2, name: 'Wholesale Purchase List' }
          ];
        }
      },
      error: (err) => {
        console.error('Error loading price lists', err);
      }
    });

    // 4. Fetch UOMs
    this.purchaseOrderService.getUoms().subscribe({
      next: (uoms) => {
        if (uoms && uoms.length > 0) {
          this.uomList = uoms.map(u => ({
            id: Number(u.id),
            name: u.name || u.uom_name || u.code,
            code: u.code || u.uom_code || u.name
          }));
        } else {
          this.uomList = [
            { id: 1, name: 'Piece', code: 'PCS' },
            { id: 2, name: 'Box', code: 'BOX' },
            { id: 3, name: 'Kilogram', code: 'KG' },
            { id: 4, name: 'Carton', code: 'CTN' }
          ];
        }
      },
      error: (err) => {
        console.error('Error loading UOMs', err);
      }
    });

    // 5. Fetch Initial Products Catalog (Search endpoint /api/products/master-catalog/search)
    this.purchaseOrderService.searchProducts('', orgId).subscribe({
      next: (products) => {
        this.isLoadingData = false;
        if (products && products.length > 0) {
          this.productList = products.map((p: any) => this.normalizeProduct(p));
        } else {
          // Fallback to getProducts
          this.purchaseOrderService.getProducts(orgId).subscribe({
            next: (prods) => {
              if (prods && prods.length > 0) {
                this.productList = prods.map((p: any) => this.normalizeProduct(p));
              } else {
                this.productList = [
                  {
                    id: 1,
                    product_id: 1,
                    name: 'High Performance Ethernet Cable 50ft',
                    sku: 'PRD-0042',
                    retail_price: 12.5,
                    effective_price: 12.5,
                    tax_rate: 15,
                    base_uom_id: 1,
                    variants: [
                      { id: 1, variant_name: '50ft Blue', variant_sku: 'PRD-0042-BLU' },
                      { id: 2, variant_name: '50ft Black', variant_sku: 'PRD-0042-BLK' }
                    ]
                  }
                ];
              }
              this.lines.forEach(l => {
                if (!l.searchResults || l.searchResults.length === 0) {
                  l.searchResults = [...this.productList];
                }
              });
            }
          });
          return;
        }
        this.lines.forEach(l => {
          if (!l.searchResults || l.searchResults.length === 0) {
            l.searchResults = [...this.productList];
          }
        });
      },
      error: (err) => {
        this.isLoadingData = false;
        console.error('Error loading initial products from master catalog:', err);
      }
    });
  }

  normalizeProduct(p: any): any {
    const rawId = p.id ?? p.product_id ?? p.productId;
    const rawVariants = Array.isArray(p.variants) ? p.variants : (p.product_variants || []);
    const variants = rawVariants.map((v: any) => ({
      ...v,
      id: Number(v.id ?? v.variant_id ?? v.product_variant_id),
      variant_name: v.variant_name || v.name || v.sku || `Variant #${v.id || v.variant_id}`,
      variant_sku: v.variant_sku || v.sku || ''
    }));

    return {
      ...p,
      id: Number(rawId),
      product_id: Number(rawId),
      name: (p.name || p.product_name || `Product #${rawId}`).trim(),
      sku: (p.sku || p.product_sku || '').trim(),
      variants
    };
  }

  mergeProductList(items: any[]): void {
    items.forEach(item => {
      if (!this.productList.some(p => Number(p.id) === Number(item.id))) {
        this.productList.push(item);
      }
    });
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (!target.closest('.po-product-search-cell')) {
      this.lines.forEach(line => {
        line.isDropdownOpen = false;
      });
    }
  }

  onProductSearchInput(line: PurchaseOrderLine, query: string): void {
    line.searchTerm = query;
    line.isDropdownOpen = true;
    line.isSearching = true;

    // Filter local list immediately for instant UI responsiveness
    if (query && query.trim()) {
      const q = query.toLowerCase().trim();
      line.searchResults = this.productList.filter(p =>
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    } else {
      line.searchResults = [...this.productList];
    }

    // Trigger backend search for master-catalog on every keystroke (debounced)
    this.searchSubject.next({ line, query });
  }

  executeProductSearch(line: PurchaseOrderLine, query: string): void {
    const orgId = this.getOrganizationId();
    this.purchaseOrderService.searchProducts(query, orgId).subscribe({
      next: (products) => {
        line.isSearching = false;
        const parsed = (products || []).map((p: any) => this.normalizeProduct(p));
        line.searchResults = parsed;
        this.mergeProductList(parsed);
      },
      error: (err) => {
        line.isSearching = false;
        console.error('Error searching products master catalog:', err);
      }
    });
  }

  onProductInputFocus(line: PurchaseOrderLine): void {
    this.lines.forEach(l => {
      if (l !== line) l.isDropdownOpen = false;
    });
    line.isDropdownOpen = true;
    if (!line.searchResults || line.searchResults.length === 0) {
      line.searchResults = [...this.productList];
    }
  }

  selectProduct(line: PurchaseOrderLine, prod: any): void {
    line.selectedProduct = prod;
    line.productId = Number(prod.id ?? prod.product_id ?? prod.productId);
    line.productName = prod.name || prod.product_name || '';
    line.searchTerm = line.productName;
    line.sku = prod.sku || prod.product_sku || '';
    
    const priceVal = prod.cost_price ?? prod.effective_price ?? prod.retail_price ?? prod.base_price ?? (prod.prices?.[0]?.price) ?? 0;
    line.unitPrice = Number(priceVal) || 0;
    line.taxPercent = prod.tax_rate !== undefined && prod.tax_rate !== null ? Number(prod.tax_rate) : 15;
    
    if (prod.base_uom_id || prod.uom_id) {
      line.uomId = Number(prod.base_uom_id || prod.uom_id);
      const uomObj = this.uomList.find(u => Number(u.id) === Number(line.uomId));
      line.uomCode = uomObj ? (uomObj.code || uomObj.name) : (prod.base_uom_code || 'PCS');
    }

    const rawVariants = Array.isArray(prod.variants) ? prod.variants : (prod.product_variants || []);
    line.variants = rawVariants.map((v: any) => ({
      ...v,
      id: Number(v.id ?? v.variant_id ?? v.product_variant_id),
      variant_name: v.variant_name || v.name || v.sku || `Variant #${v.id || v.variant_id}`,
      variant_sku: v.variant_sku || v.sku || ''
    }));
    line.productVariantId = null;

    line.isDropdownOpen = false;
    this.applyContractToLine(line);
    this.recalculateLine(line);
  }

  clearProduct(line: PurchaseOrderLine): void {
    line.productId = null;
    line.productName = '';
    line.searchTerm = '';
    line.sku = '';
    line.productVariantId = null;
    line.variants = [];
    line.unitPrice = 0;
    line.discountPercent = 0;
    line.discountAmount = 0;
    line.contract = null;
    line.selectedProduct = null;
    line.searchResults = [...this.productList];
    line.isDropdownOpen = false;
    this.recalculateLine(line);
  }

  /**
   * Fetch Partner Price Contracts when supplier is selected
   * GET /api/bp-price-contracts/partner/{partner_id}
   */
  onSupplierChange(): void {
    if (!this.po.supplierId) {
      this.priceContracts = [];
      this.priceContractsMap.clear();
      return;
    }

    const partnerId = Number(this.po.supplierId);
    this.purchaseOrderService.getPartnerPriceContracts(partnerId).subscribe({
      next: (contracts) => {
        this.priceContracts = Array.isArray(contracts) ? contracts : [];
        this.priceContractsMap.clear();
        this.priceContracts.forEach(c => {
          const prodId = Number(c.product_id);
          if (prodId) {
            this.priceContractsMap.set(prodId, c);
          }
        });

        // Re-apply contracts to any existing populated lines
        this.lines.forEach(line => {
          if (line.productId) {
            this.applyContractToLine(line);
          }
        });
      },
      error: (err) => {
        console.error(`Error fetching price contracts for partner #${partnerId}:`, err);
        this.priceContracts = [];
        this.priceContractsMap.clear();
      }
    });
  }

  addLine(): void {
    this.lines.push({
      productId: null,
      productVariantId: null,
      sku: '',
      productName: '',
      searchTerm: '',
      qty: 1,
      uomId: this.uomList.length > 0 ? Number(this.uomList[0].id) : 1,
      uomCode: this.uomList.length > 0 ? (this.uomList[0].code || 'PCS') : 'PCS',
      unitPrice: 0,
      discountPercent: 0,
      discountAmount: 0,
      taxPercent: 15,
      taxAmount: 0,
      variants: [],
      searchResults: [...this.productList],
      isDropdownOpen: false,
      isSearching: false
    });
  }

  removeLine(index: number): void {
    if (this.lines.length === 1) {
      this.lines[0] = {
        productId: null,
        productVariantId: null,
        sku: '',
        productName: '',
        searchTerm: '',
        qty: 1,
        uomId: this.uomList.length > 0 ? Number(this.uomList[0].id) : 1,
        uomCode: this.uomList.length > 0 ? (this.uomList[0].code || 'PCS') : 'PCS',
        unitPrice: 0,
        discountPercent: 0,
        discountAmount: 0,
        taxPercent: 15,
        taxAmount: 0,
        variants: [],
        searchResults: [...this.productList],
        isDropdownOpen: false,
        isSearching: false
      };
      return;
    }
    this.lines.splice(index, 1);
  }

  onVariantChange(line: PurchaseOrderLine): void {
    if (line.productVariantId && line.variants && line.variants.length > 0) {
      const variant = line.variants.find(v => Number(v.id ?? v.variant_id ?? v.product_variant_id) === Number(line.productVariantId));
      if (variant) {
        if (variant.variant_sku || variant.sku) {
          line.sku = variant.variant_sku || variant.sku;
        }
        if (variant.cost_price || variant.price || variant.effective_price || variant.retail_price) {
          line.unitPrice = Number(variant.cost_price || variant.price || variant.effective_price || variant.retail_price);
        }
      }
    } else if (line.productId) {
      const prod = line.selectedProduct || this.productList.find(p => Number(p.id ?? p.product_id ?? p.productId) === Number(line.productId));
      if (prod) {
        line.sku = prod.sku || prod.product_sku || '';
        const priceVal = prod.cost_price ?? prod.effective_price ?? prod.retail_price ?? prod.base_price ?? (prod.prices?.[0]?.price) ?? 0;
        line.unitPrice = Number(priceVal) || 0;
      }
    }
    this.onQtyOrPriceChange(line);
  }

  /**
   * Apply price contract defaults to PO line:
   * contract_price -> unitPrice
   * min_quantity -> initial qty
   * discount_percentage -> discountPercent & calculate discountAmount
   */
  applyContractToLine(line: PurchaseOrderLine): void {
    if (!line.productId) return;
    const contract = this.priceContractsMap.get(Number(line.productId));
    if (contract) {
      line.contract = contract;
      if (contract.contract_price !== undefined && contract.contract_price !== null) {
        line.unitPrice = Number(contract.contract_price) || 0;
      }
      const minQty = Number(contract.min_quantity || 0);
      if (minQty > 0 && (Number(line.qty) <= 1 || Number(line.qty) < minQty)) {
        line.qty = minQty;
      }
      const discPercent = Number(contract.discount_percentage || 0);
      line.discountPercent = discPercent;

      const qty = Number(line.qty) || 0;
      const unitPrice = Number(line.unitPrice) || 0;
      line.discountAmount = Number(((qty * unitPrice * discPercent) / 100).toFixed(2));
    } else {
      line.contract = null;
    }
  }

  onDiscountAmountChange(line: PurchaseOrderLine): void {
    this.recalculateLine(line);
  }

  onQtyOrPriceChange(line: PurchaseOrderLine): void {
    if (line.contract && line.contract.discount_percentage) {
      const qty = Number(line.qty) || 0;
      const unitPrice = Number(line.unitPrice) || 0;
      const discPercent = Number(line.contract.discount_percentage || 0);
      line.discountAmount = Number(((qty * unitPrice * discPercent) / 100).toFixed(2));
    }
    this.recalculateLine(line);
  }

  recalculateLine(line: PurchaseOrderLine): void {
    const qty = Number(line.qty) || 0;
    const unitPrice = Number(line.unitPrice) || 0;
    const discount = Number(line.discountAmount) || 0;
    const base = Math.max(0, qty * unitPrice - discount);
    const taxPercent = Number(line.taxPercent) || 0;
    line.taxAmount = Number((base * (taxPercent / 100)).toFixed(3));
  }

  lineSubtotal(line: PurchaseOrderLine): number {
    const qty = Number(line.qty) || 0;
    const unitPrice = Number(line.unitPrice) || 0;
    const discount = Number(line.discountAmount) || 0;
    const base = Math.max(0, qty * unitPrice - discount);
    const taxAmount = Number(line.taxAmount) || (base * (Number(line.taxPercent || 0) / 100));
    return base + taxAmount;
  }

  get subtotal(): number {
    return this.lines.reduce((sum, line) => {
      const qty = Number(line.qty) || 0;
      const unitPrice = Number(line.unitPrice) || 0;
      const discount = Number(line.discountAmount) || 0;
      return sum + Math.max(0, qty * unitPrice - discount);
    }, 0);
  }

  get taxTotal(): number {
    return this.lines.reduce((sum, line) => {
      const qty = Number(line.qty) || 0;
      const unitPrice = Number(line.unitPrice) || 0;
      const discount = Number(line.discountAmount) || 0;
      const base = Math.max(0, qty * unitPrice - discount);
      const tax = Number(line.taxAmount) || (base * (Number(line.taxPercent || 0) / 100));
      return sum + tax;
    }, 0);
  }

  get discountTotal(): number {
    return this.lines.reduce((sum, line) => sum + (Number(line.discountAmount) || 0), 0);
  }

  get grandTotal(): number {
    const shipping = Number(this.po.shippingCost) || 0;
    return this.subtotal + this.taxTotal + shipping;
  }

  cancel(): void {
    this.router.navigate(['/purchase-orders/list']);
  }

  saveOrder(): void {
    if (!this.po.supplierId) {
      this.toasty.error('Please select a supplier.', 'Validation Error');
      return;
    }

    // Filter to lines that have a product selected (ignores completely untouched blank rows)
    const populatedLines = this.lines.filter(l => l.productId !== null && l.productId !== undefined && String(l.productId).trim() !== '');

    if (populatedLines.length === 0) {
      this.toasty.error('Please select at least one product in the product lines table.', 'Validation Error');
      return;
    }

    for (let i = 0; i < populatedLines.length; i++) {
      const line = populatedLines[i];
      const qtyNum = Number(line.qty);
      if (isNaN(qtyNum) || qtyNum <= 0) {
        const prodName = line.productName || `Item #${i + 1}`;
        this.toasty.error(`Quantity for "${prodName}" must be greater than 0.`, 'Validation Error');
        return;
      }
    }

    this.isSaving = true;

    const payload: CreatePurchaseOrderPayload = {
      created_by: this.getCreatedByUserId(),
      expected_delivery_date: this.po.expectedDate || this.po.poDate,
      items: populatedLines.map((line, index) => {
        const qty = Number(line.qty) || 0;
        const unitPrice = Number(line.unitPrice) || 0;
        const discount = Number(line.discountAmount) || 0;
        const base = Math.max(0, qty * unitPrice - discount);
        const calculatedTax = Number((base * (Number(line.taxPercent || 0) / 100)).toFixed(3));

        return {
          discount_amount: discount,
          line_number: index + 1,
          metadata: {
            product_name: line.productName || '',
            sku: line.sku || ''
          },
          product_id: Number(line.productId),
          product_variant_id: line.productVariantId ? Number(line.productVariantId) : null,
          quantity: qty,
          tax_amount: Number(line.taxAmount !== undefined && line.taxAmount !== null && line.taxAmount >= 0 ? line.taxAmount : calculatedTax),
          unit_price: unitPrice,
          uom_id: Number(line.uomId) || 1
        };
      }),
      metadata: {
        reference_number: this.po.referenceNumber || '',
        internal_notes: this.po.internalNotes || '',
        shipping_cost: Number(this.po.shippingCost) || 0,
        carrier: this.po.carrier || '',
        shipping_method: this.po.shippingMethod || '',
        terms_and_conditions: this.po.termsAndConditions || ''
      },
      organization_id: this.getOrganizationId(),
      po_date: this.po.poDate,
      po_number: this.po.poNumber || this.generatePoNumber(),
      price_list_id: Number(this.po.priceListId) || 1,
      status: this.po.status || 'draft',
      store_id: Number(this.po.storeId) || this.getStoreId(),
      supplier_id: Number(this.po.supplierId)
    };

    console.log('Creating Purchase Order with payload:', payload);

    this.purchaseOrderService.createPurchaseOrder(payload).subscribe({
      next: (res) => {
        this.isSaving = false;
        this.toasty.success('Purchase Order created successfully!', 'Success');
        this.router.navigate(['/purchase-orders/approve']);
      },
      error: (err) => {
        this.isSaving = false;
        console.error('Error creating purchase order:', err);
        const msg = err?.error?.message || err?.message || 'Failed to create purchase order';
        this.toasty.error(msg, 'Error');
      }
    });
  }
}