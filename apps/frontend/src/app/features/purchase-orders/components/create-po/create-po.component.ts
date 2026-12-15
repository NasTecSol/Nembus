import { Component, OnInit, OnDestroy, HostListener, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { PurchaseOrderService, CreatePurchaseOrderPayload } from '../../../../core/services/purchase-order.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { CurrencyService } from '../../../../core/services/currency.service';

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
  baseUomId?: number | null;
  baseUomCode?: string;
  baseUomName?: string;
  uomOptions?: OptionItem[];
  unitPrice: number;
  amountInput?: number | null;
  amountDriven?: boolean;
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
  showAmountSuggestions?: boolean;
}

@Component({
  selector: 'app-create-po',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './create-po.component.html',
  styleUrl: './create-po.component.scss'
})
export class CreatePoComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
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
  public orderSpendContracts: any[] = [];
  public appliedOrderContract: any = null;
  public nextTierContract: any = null;
  public remainingToUnlockThreshold = 0;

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

  public lines: PurchaseOrderLine[] = [this.createEmptyLine()];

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
            { id: 4, name: 'Carton', code: 'CTN' },
            { id: 5, name: 'Meter', code: 'MTR' },
            { id: 6, name: 'Pack', code: 'PK' }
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
                    cost_price: 10.0,
                    effective_price: 12.5,
                    base_price: 10.0,
                    tax_rate: 15,
                    base_uom_id: 1,
                    base_uom_code: 'PCS',
                    prices: [
                      { uom_id: 1, uom_code: 'PCS', price: 10.0, is_active: true },
                      { uom_id: 2, uom_code: 'BOX', price: 90.0, is_active: true },
                      { uom_id: 4, uom_code: 'CTN', price: 800.0, is_active: true }
                    ],
                    variants: [
                      { id: 1, variant_name: '50ft Blue', variant_sku: 'PRD-0042-BLU' },
                      { id: 2, variant_name: '50ft Black', variant_sku: 'PRD-0042-BLK' }
                    ]
                  },
                  {
                    id: 2,
                    product_id: 2,
                    name: 'Organic Whole Milk 1L',
                    sku: 'PRD-0089',
                    retail_price: 6.5,
                    cost_price: 4.5,
                    effective_price: 6.5,
                    base_price: 4.5,
                    tax_rate: 15,
                    base_uom_id: 1,
                    base_uom_code: 'PCS',
                    prices: [
                      { uom_id: 1, uom_code: 'PCS', price: 4.5, is_active: true },
                      { uom_id: 2, uom_code: 'BOX', price: 50.0, is_active: true },
                      { uom_id: 4, uom_code: 'CTN', price: 220.0, is_active: true }
                    ],
                    variants: []
                  },
                  {
                    id: 3,
                    product_id: 3,
                    name: 'Premium Arabica Coffee Beans 1kg',
                    sku: 'PRD-0105',
                    retail_price: 65.0,
                    cost_price: 45.0,
                    effective_price: 65.0,
                    base_price: 45.0,
                    tax_rate: 15,
                    base_uom_id: 3,
                    base_uom_code: 'KG',
                    prices: [
                      { uom_id: 3, uom_code: 'KG', price: 45.0, is_active: true },
                      { uom_id: 2, uom_code: 'BOX', price: 420.0, is_active: true },
                      { uom_id: 4, uom_code: 'CTN', price: 2000.0, is_active: true }
                    ],
                    variants: []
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

    const rawBaseUomId = p.base_uom_id ?? p.baseUomId ?? p.uom_id ?? p.uomId;
    let baseUomCode = p.base_uom_code ?? p.baseUomCode ?? p.uom_code ?? p.uomCode ?? p.uom_name ?? p.uomName ?? '';
    if (!baseUomCode && rawBaseUomId && this.uomList.length > 0) {
      const uomObj = this.uomList.find(u => Number(u.id) === Number(rawBaseUomId));
      if (uomObj) {
        baseUomCode = uomObj.code || uomObj.name;
      }
    }

    const prices = Array.isArray(p.prices) ? p.prices : (Array.isArray(p.product_prices) ? p.product_prices : []);
    const packages = Array.isArray(p.package_n_price) ? p.package_n_price : (Array.isArray(p.packages) ? p.packages : []);
    const conversions = Array.isArray(p.uom_conversions) ? p.uom_conversions : 
                        (Array.isArray(p.product_uom_conversions) ? p.product_uom_conversions : 
                        (Array.isArray(p.conversions) ? p.conversions : []));

    return {
      ...p,
      id: Number(rawId),
      product_id: Number(rawId),
      name: (p.name || p.product_name || `Product #${rawId}`).trim(),
      sku: (p.sku || p.product_sku || '').trim(),
      base_uom_id: rawBaseUomId ? Number(rawBaseUomId) : null,
      base_uom_code: baseUomCode || 'PCS',
      prices,
      packages,
      conversions,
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

  /**
   * Resolve price for a specific UOM from product master data (prices array, packages, conversions, or base price)
   */
  getPriceForUom(product: any, uomId: number | string, uomCode?: string, variantId?: number | null): number | null {
    if (!product) return null;

    const targetUomId = Number(uomId);
    let targetCode = (uomCode || '').trim().toUpperCase();

    if (!targetCode && targetUomId && this.uomList.length > 0) {
      const foundUom = this.uomList.find(u => Number(u.id) === targetUomId);
      if (foundUom) {
        targetCode = String(foundUom.code || foundUom.name || '').trim().toUpperCase();
      }
    }

    // 1. If variant is selected, check variant-specific prices or packages
    if (variantId) {
      const rawVariants = Array.isArray(product.variants) ? product.variants : (product.product_variants || []);
      const variant = rawVariants.find((v: any) => Number(v.id ?? v.variant_id ?? v.product_variant_id) === Number(variantId));
      if (variant) {
        if (Array.isArray(variant.prices) && variant.prices.length > 0) {
          const match = variant.prices.find((p: any) =>
            (p.uom_id !== undefined && Number(p.uom_id) === targetUomId) ||
            (targetCode && String(p.uom_code || p.uom || p.uom_name || '').trim().toUpperCase() === targetCode)
          );
          if (match) {
            const val = match.price ?? match.cost_price ?? match.unit_price;
            if (val !== undefined && val !== null && !isNaN(Number(val))) {
              return Number(val);
            }
          }
        }
      }
    }

    // 2. Check prices / product_prices array
    const prices = Array.isArray(product.prices) ? product.prices : (Array.isArray(product.product_prices) ? product.product_prices : []);
    if (prices.length > 0) {
      const match = prices.find((p: any) =>
        (p.uom_id !== undefined && Number(p.uom_id) === targetUomId) ||
        (p.uomId !== undefined && Number(p.uomId) === targetUomId) ||
        (targetCode && String(p.uom_code || p.uom || p.uom_name || p.uomCode || '').trim().toUpperCase() === targetCode)
      );
      if (match) {
        const val = match.price ?? match.cost_price ?? match.unit_price ?? match.retail_price;
        if (val !== undefined && val !== null && !isNaN(Number(val))) {
          return Number(val);
        }
      }
    }

    // 3. Check packages / package_n_price array
    const packages = Array.isArray(product.package_n_price) ? product.package_n_price : (Array.isArray(product.packages) ? product.packages : []);
    if (packages.length > 0) {
      const match = packages.find((pkg: any) =>
        (pkg.uom_id !== undefined && Number(pkg.uom_id) === targetUomId) ||
        (pkg.uomId !== undefined && Number(pkg.uomId) === targetUomId) ||
        (targetCode && String(pkg.uom_code || pkg.uom || pkg.uom_name || '').trim().toUpperCase() === targetCode)
      );
      if (match) {
        const val = match.price ?? match.cost_price ?? match.unit_price;
        if (val !== undefined && val !== null && !isNaN(Number(val))) {
          return Number(val);
        }
      }
    }

    // 4. Check uom_conversions / product_uom_conversions
    const conversions = Array.isArray(product.uom_conversions) ? product.uom_conversions : 
                        (Array.isArray(product.product_uom_conversions) ? product.product_uom_conversions : 
                        (Array.isArray(product.conversions) ? product.conversions : []));
    if (conversions.length > 0) {
      const match = conversions.find((c: any) =>
        (c.uom_id !== undefined && Number(c.uom_id) === targetUomId) ||
        (c.to_uom_id !== undefined && Number(c.to_uom_id) === targetUomId) ||
        (c.uomId !== undefined && Number(c.uomId) === targetUomId) ||
        (targetCode && String(c.uom_code || c.to_uom_code || c.uom_name || '').trim().toUpperCase() === targetCode)
      );
      if (match) {
        if (match.price !== undefined && match.price !== null && !isNaN(Number(match.price))) {
          return Number(match.price);
        }
        const factor = Number(match.conversion_factor || match.factor || match.conv_factor);
        const basePrice = Number(product.cost_price ?? product.effective_price ?? product.retail_price ?? product.base_price ?? 0);
        if (factor > 0 && basePrice > 0) {
          return Number((basePrice * factor).toFixed(2));
        }
      }
    }

    // 5. Check if it matches base UOM of the product
    const baseUomId = product.base_uom_id ?? product.baseUomId ?? product.uom_id ?? product.uomId;
    const baseUomCode = String(product.base_uom_code ?? product.baseUomCode ?? product.uom_code ?? '').trim().toUpperCase();
    if ((baseUomId && Number(baseUomId) === targetUomId) || (baseUomCode && targetCode && baseUomCode === targetCode)) {
      const baseVal = product.cost_price ?? product.effective_price ?? product.retail_price ?? product.base_price ?? (product.prices?.[0]?.price);
      if (baseVal !== undefined && baseVal !== null && !isNaN(Number(baseVal))) {
        return Number(baseVal);
      }
    }

    return null;
  }

  /**
   * Helper to check if a product has multiple UOM prices
   */
  hasMultipleUomPrices(prod: any): boolean {
    if (!prod) return false;
    const prices = Array.isArray(prod.prices) ? prod.prices : [];
    const packages = Array.isArray(prod.package_n_price) ? prod.package_n_price : (Array.isArray(prod.packages) ? prod.packages : []);
    const conversions = Array.isArray(prod.uom_conversions) ? prod.uom_conversions : 
                        (Array.isArray(prod.product_uom_conversions) ? prod.product_uom_conversions : []);
    return (prices.length > 1) || (packages.length > 1) || (conversions.length > 0);
  }

  /**
   * Helper to get base UOM code for display
   */
  getBaseUomCode(prod: any): string {
    if (!prod) return 'PCS';
    if (prod.base_uom_code) return prod.base_uom_code;
    const baseId = prod.base_uom_id || prod.uom_id;
    if (baseId && this.uomList?.length) {
      const found = this.uomList.find(u => Number(u.id) === Number(baseId));
      if (found) return found.code || found.name;
    }
    return prod.uom_code || 'PCS';
  }

  /**
   * Build the UOM options for a line from the selected product's priced UOMs
   * plus its base UOM. Base UOM is always first; options are deduped by UOM id.
   */
  buildLineUomOptions(product: any): OptionItem[] {
    if (!product) return [];

    const options = new Map<string, OptionItem>();

    const add = (id: any, code?: any, name?: any): void => {
      const numericId = Number(id);
      if (!numericId) return;
      const key = String(numericId);
      const normalizedCode = code !== undefined && code !== null && String(code).trim() !== '' ? String(code) : undefined;
      const normalizedName = name !== undefined && name !== null && String(name).trim() !== '' ? String(name) : undefined;

      const existing = options.get(key);
      if (existing) {
        if (!existing.code && normalizedCode) existing.code = normalizedCode;
        if ((!existing.name || existing.name === existing.code) && normalizedName) existing.name = normalizedName;
        return;
      }

      options.set(key, {
        id: numericId,
        code: normalizedCode,
        name: normalizedName || normalizedCode || `UOM #${numericId}`
      });
    };

    const addRows = (rows: any): void => {
      if (!Array.isArray(rows)) return;
      rows.forEach((row: any) => add(
        row?.uom_id ?? row?.uomId,
        row?.uom_code ?? row?.uomCode ?? row?.uom,
        row?.uom_name ?? row?.uomName
      ));
    };

    add(
      product.base_uom_id ?? product.baseUomId ?? product.uom_id ?? product.uomId,
      product.base_uom_code ?? product.baseUomCode ?? product.uom_code ?? product.uomCode,
      product.base_uom_name ?? product.baseUomName ?? product.uom_name ?? product.uomName
    );

    addRows(Array.isArray(product.prices) && product.prices.length > 0 ? product.prices : product.product_prices);
    addRows(Array.isArray(product.package_n_price) && product.package_n_price.length > 0 ? product.package_n_price : product.packages);

    const variants = Array.isArray(product.variants) ? product.variants : (product.product_variants || []);
    variants.forEach((variant: any) => addRows(variant?.prices));

    return Array.from(options.values());
  }

  selectProduct(line: PurchaseOrderLine, prod: any): void {
    line.selectedProduct = prod;
    line.productId = Number(prod.id ?? prod.product_id ?? prod.productId);
    line.productName = prod.name || prod.product_name || '';
    line.searchTerm = line.productName;
    line.sku = prod.sku || prod.product_sku || '';
    
    // Resolve Base UOM
    const baseUomId = Number(prod.base_uom_id || prod.uom_id || prod.baseUomId || 1);
    const baseUomObj = this.uomList.find(u => Number(u.id) === baseUomId);
    line.baseUomId = baseUomId;
    line.baseUomCode = baseUomObj ? (baseUomObj.code || baseUomObj.name) : (prod.base_uom_code || 'PCS');
    line.baseUomName = baseUomObj ? (baseUomObj.name || baseUomObj.code) : line.baseUomCode;

    // Set active line UOM to the product's Base UOM by default
    line.uomId = baseUomId;
    line.uomCode = line.baseUomCode || 'PCS';

    // Available UOMs come from the selected product's priced UOMs + base UOM
    line.uomOptions = this.buildLineUomOptions(prod);
    if (line.uomOptions.length > 0 && !line.uomOptions.some(u => Number(u.id) === Number(line.uomId))) {
      const fallbackUom = line.uomOptions[0];
      line.uomId = Number(fallbackUom.id);
      line.uomCode = fallbackUom.code || fallbackUom.name;
    }

    // Resolve Unit Price against this UOM
    const matchedPrice = this.getPriceForUom(prod, line.uomId, line.uomCode, null);
    const defaultBasePrice = Number(prod.cost_price ?? prod.effective_price ?? prod.retail_price ?? prod.base_price ?? (prod.prices?.[0]?.price) ?? 0);
    line.unitPrice = matchedPrice !== null ? matchedPrice : defaultBasePrice;

    line.taxPercent = prod.tax_rate !== undefined && prod.tax_rate !== null ? Number(prod.tax_rate) : 15;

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
    this.refreshLinePricing(line);

    this.ensureTrailingBlankLine();
  }

  /**
   * Handle when user changes the UOM dropdown for a PO line
   */
  onUomChange(line: PurchaseOrderLine): void {
    const selectedUom = (line.uomOptions || []).find(u => Number(u.id) === Number(line.uomId))
      || this.uomList.find(u => Number(u.id) === Number(line.uomId));
    if (selectedUom) {
      line.uomCode = selectedUom.code || selectedUom.name;
    }

    if (line.productId) {
      const prod = line.selectedProduct || this.productList.find(p => Number(p.id ?? p.product_id ?? p.productId) === Number(line.productId));
      if (prod) {
        const matchingPrice = this.getPriceForUom(prod, line.uomId, line.uomCode, line.productVariantId);
        if (matchingPrice !== null && matchingPrice !== undefined) {
          line.unitPrice = matchingPrice;
        }
      }
    }

    this.refreshLinePricing(line);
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
    line.baseUomId = 1;
    line.baseUomCode = 'PCS';
    line.baseUomName = 'Piece';
    const defaultUom = this.uomList.length > 0 ? this.uomList[0] : { id: 1, code: 'PCS', name: 'Piece' };
    line.uomId = Number(defaultUom.id);
    line.uomCode = defaultUom.code || defaultUom.name || 'PCS';
    line.uomOptions = [];
    line.contract = null;
    line.selectedProduct = null;
    line.searchResults = [...this.productList];
    line.isDropdownOpen = false;
    line.amountInput = 0;
    line.amountDriven = false;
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
      this.orderSpendContracts = [];
      this.appliedOrderContract = null;
      this.nextTierContract = null;
      this.remainingToUnlockThreshold = 0;
      return;
    }

    const partnerId = Number(this.po.supplierId);
    this.purchaseOrderService.getPartnerPriceContracts(partnerId).subscribe({
      next: (contracts) => {
        this.priceContracts = Array.isArray(contracts) ? contracts : [];
        this.priceContractsMap.clear();
        this.orderSpendContracts = [];

        this.priceContracts.forEach(c => {
          const isOrderTotal = c.contract_type === 'ORDER_TOTAL' || (!c.product_id && c.product_id !== 0);
          if (isOrderTotal) {
            if (c.is_active && this.isContractDateValid(c)) {
              this.orderSpendContracts.push(c);
            }
          } else {
            const prodId = Number(c.product_id);
            if (prodId) {
              this.priceContractsMap.set(prodId, c);
            }
          }
        });

        // Sort order spend contracts ascending by min_order_amount for tiered unlocking
        this.orderSpendContracts.sort((a, b) => Number(a.min_order_amount || 0) - Number(b.min_order_amount || 0));

        // Re-apply contracts to any existing populated lines
        this.lines.forEach(line => {
          if (line.productId) {
            this.applyContractToLine(line);
            this.refreshLinePricing(line);
          }
        });

        // Evaluate Order-Level Spend Threshold Contract
        this.evaluateOrderThresholdContract();
      },
      error: (err) => {
        console.error(`Error fetching price contracts for partner #${partnerId}:`, err);
        this.priceContracts = [];
        this.priceContractsMap.clear();
        this.orderSpendContracts = [];
        this.appliedOrderContract = null;
        this.nextTierContract = null;
        this.remainingToUnlockThreshold = 0;
      }
    });
  }

  isContractDateValid(contract: any): boolean {
    const checkDate = this.po.poDate || this.todayStr;
    if (contract.valid_from && contract.valid_from.split('T')[0] > checkDate) {
      return false;
    }
    if (contract.valid_to && contract.valid_to.split('T')[0] < checkDate) {
      return false;
    }
    return true;
  }

  createEmptyLine(): PurchaseOrderLine {
    const defaultUom = this.uomList.length > 0 ? this.uomList[0] : { id: 1, code: 'PCS', name: 'Piece' };
    return {
      productId: null,
      productVariantId: null,
      sku: '',
      productName: '',
      searchTerm: '',
      qty: 1,
      uomId: Number(defaultUom.id),
      uomCode: defaultUom.code || defaultUom.name || 'PCS',
      baseUomId: Number(defaultUom.id),
      baseUomCode: defaultUom.code || defaultUom.name || 'PCS',
      baseUomName: defaultUom.name || defaultUom.code || 'Piece',
      uomOptions: [],
      unitPrice: 0,
      amountInput: 0,
      amountDriven: false,
      discountPercent: 0,
      discountAmount: 0,
      taxPercent: 15,
      taxAmount: 0,
      variants: [],
      searchResults: [...this.productList],
      isDropdownOpen: false,
      isSearching: false
    };
  }

  addLine(): PurchaseOrderLine {
    const line = this.createEmptyLine();
    this.lines.push(line);
    return line;
  }

  /**
   * Appends a blank row when the last row has a product selected.
   * Returns the newly created row, or null when the last row is already blank.
   */
  ensureTrailingBlankLine(): PurchaseOrderLine | null {
    const lastLine = this.lines[this.lines.length - 1];
    if (lastLine && !lastLine.productId) {
      return null;
    }
    return this.addLine();
  }

  removeLine(index: number): void {
    if (this.lines.length === 1) {
      this.lines[0] = this.createEmptyLine();
      this.evaluateOrderThresholdContract();
      return;
    }
    this.lines.splice(index, 1);
    // this.ensureTrailingBlankLine();
    this.evaluateOrderThresholdContract();
  }

  onVariantChange(line: PurchaseOrderLine): void {
    if (line.productVariantId && line.variants && line.variants.length > 0) {
      const variant = line.variants.find(v => Number(v.id ?? v.variant_id ?? v.product_variant_id) === Number(line.productVariantId));
      if (variant) {
        if (variant.variant_sku || variant.sku) {
          line.sku = variant.variant_sku || variant.sku;
        }
        const prod = line.selectedProduct || this.productList.find(p => Number(p.id ?? p.product_id ?? p.productId) === Number(line.productId));
        const matchingPrice = prod ? this.getPriceForUom(prod, line.uomId, line.uomCode, line.productVariantId) : null;
        if (matchingPrice !== null && matchingPrice !== undefined) {
          line.unitPrice = matchingPrice;
        } else if (variant.cost_price || variant.price || variant.effective_price || variant.retail_price) {
          line.unitPrice = Number(variant.cost_price || variant.price || variant.effective_price || variant.retail_price);
        }
      }
    } else if (line.productId) {
      const prod = line.selectedProduct || this.productList.find(p => Number(p.id ?? p.product_id ?? p.productId) === Number(line.productId));
      if (prod) {
        line.sku = prod.sku || prod.product_sku || '';
        const matchingPrice = this.getPriceForUom(prod, line.uomId, line.uomCode, null);
        if (matchingPrice !== null && matchingPrice !== undefined) {
          line.unitPrice = matchingPrice;
        } else {
          const priceVal = prod.cost_price ?? prod.effective_price ?? prod.retail_price ?? prod.base_price ?? (prod.prices?.[0]?.price) ?? 0;
          line.unitPrice = Number(priceVal) || 0;
        }
      }
    }
    this.refreshLinePricing(line);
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
    this.refreshLinePricing(line);
  }

  onQtyOrPriceChange(line: PurchaseOrderLine): void {
    if (line.qty !== undefined && line.qty !== null && line.qty > 0) {
      line.qty = Math.round(Number(line.qty) || 0);
    }
    line.amountDriven = false;
    this.recalculateLinePricing(line);
    this.syncLineAmountInput(line);
  }

  onLineAmountChange(line: PurchaseOrderLine, value: number | string | null): void {
    const amount = Number(value);
    line.amountInput = Number.isFinite(amount) ? amount : 0;
    line.amountDriven = true;
    this.deriveQtyFromAmount(line);
  }

  syncLineAmountInput(line: PurchaseOrderLine): void {
    line.amountInput = Number(this.lineAmountExclTax(line).toFixed(2));
  }

  refreshLinePricing(line: PurchaseOrderLine): void {
    if (line.amountDriven) {
      this.deriveQtyFromAmount(line);
      return;
    }
    this.recalculateLinePricing(line);
    this.syncLineAmountInput(line);
  }

  private deriveQtyFromAmount(line: PurchaseOrderLine): void {
    const target = Math.max(0, Number(line.amountInput) || 0);
    const unitPrice = Number(line.unitPrice) || 0;

    if (target <= 0 || unitPrice <= 0) {
      line.qty = 0;
      this.recalculateLinePricing(line);
      return;
    }

    const discPercent = Number(line.contract?.discount_percentage) || 0;
    let qty: number;

    if (discPercent > 0 && discPercent < 100) {
      qty = target / (unitPrice * (1 - discPercent / 100));
    } else {
      const fixedDiscount = Number(line.discountAmount) || 0;
      qty = (target + fixedDiscount) / unitPrice;
    }

    line.qty = target > 0 ? Math.max(1, Math.floor(qty)) : 0;
    this.recalculateLinePricing(line);
  }

  getLineAmountDiff(line: PurchaseOrderLine): number {
    if (line.amountInput === undefined || line.amountInput === null || !line.productId || line.unitPrice <= 0) {
      return 0;
    }
    const entered = Number(line.amountInput);
    if (!Number.isFinite(entered) || entered <= 0) {
      return 0;
    }
    const actual = this.lineAmountExclTax(line);
    const diff = entered - actual;
    return Math.abs(diff) >= 0.01 ? Number(diff.toFixed(2)) : 0;
  }

  getAmountSuggestions(line: PurchaseOrderLine): { qty: number; amount: number }[] {
    if (line.amountInput === undefined || line.amountInput === null || !line.productId || line.unitPrice <= 0) {
      return [];
    }
    const entered = Number(line.amountInput);
    if (!Number.isFinite(entered) || entered <= 0) {
      return [];
    }
    const unitPrice = Number(line.unitPrice) || 0;
    const discPercent = Number(line.contract?.discount_percentage) || 0;
    const fixedDiscount = Number(line.discountAmount) || 0;
    const effPrice = discPercent > 0 ? unitPrice * (1 - discPercent / 100) : unitPrice;
    if (effPrice <= 0) {
      return [];
    }

    const rawQty = (entered + (discPercent > 0 ? 0 : fixedDiscount)) / effPrice;
    const floorQty = Math.max(1, Math.floor(rawQty));
    const ceilQty = floorQty + 1;

    const calcAmount = (q: number) => {
      const gross = q * unitPrice;
      const disc = discPercent > 0 ? Number(((gross * discPercent) / 100).toFixed(2)) : fixedDiscount;
      return Number(Math.max(0, gross - disc).toFixed(2));
    };

    const suggestions: { qty: number; amount: number }[] = [];
    const floorAmount = calcAmount(floorQty);
    const ceilAmount = calcAmount(ceilQty);

    if (Math.abs(floorAmount - entered) >= 0.01) {
      suggestions.push({ qty: floorQty, amount: floorAmount });
    }
    if (Math.abs(ceilAmount - entered) >= 0.01) {
      suggestions.push({ qty: ceilQty, amount: ceilAmount });
    }
    return suggestions;
  }

  applyAmountSuggestion(line: PurchaseOrderLine, suggestion: { qty: number; amount: number }): void {
    line.qty = suggestion.qty;
    line.amountInput = suggestion.amount;
    line.amountDriven = false;
    line.showAmountSuggestions = false;
    this.recalculateLinePricing(line);
  }

  toggleAmountSuggestions(line: PurchaseOrderLine, event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
    }
    line.showAmountSuggestions = !line.showAmountSuggestions;
  }

  private recalculateLinePricing(line: PurchaseOrderLine): void {
    if (line.contract && line.contract.discount_percentage) {
      const qty = Number(line.qty) || 0;
      const unitPrice = Number(line.unitPrice) || 0;
      const discPercent = Number(line.contract.discount_percentage || 0);
      line.discountAmount = Number(((qty * unitPrice * discPercent) / 100).toFixed(2));
    }
    this.recalculateLine(line);
  }

  /**
   * Calculate the line amount excluding tax (gross minus line discount)
   */
  lineAmountExclTax(line: PurchaseOrderLine): number {
    const qty = Number(line.qty) || 0;
    const unitPrice = Number(line.unitPrice) || 0;
    const discount = Number(line.discountAmount) || 0;
    return Math.max(0, (qty * unitPrice) - discount);
  }

  /**
   * Calculate Average Cost per unit for the line (Net total after discount / quantity, without tax)
   */
  getAvgCost(line: PurchaseOrderLine): number {
    const qty = Number(line.qty) || 0;
    
    if (qty <= 0) {
      return 0;
    }
    
    const netCost = this.lineAmountExclTax(line);
    return Number((netCost / qty).toFixed(2));
  }

  recalculateLine(line: PurchaseOrderLine): void {
    const base = this.lineAmountExclTax(line);
    const taxPercent = Number(line.taxPercent) || 0;
    line.taxAmount = Number((base * (taxPercent / 100)).toFixed(3));
    this.evaluateOrderThresholdContract();
  }

  evaluateOrderThresholdContract(): void {
    if (this.orderSpendContracts.length === 0) {
      this.appliedOrderContract = null;
      this.nextTierContract = null;
      this.remainingToUnlockThreshold = 0;
      return;
    }

    const currentSubtotal = this.netSubtotal;

    // Filter qualifying contracts where min_order_amount <= currentSubtotal
    const qualifying = this.orderSpendContracts.filter(c => {
      const minAmount = Number(c.min_order_amount) || 0;
      return currentSubtotal >= minAmount;
    });

    if (qualifying.length > 0) {
      // Pick qualifying contract with highest threshold
      this.appliedOrderContract = qualifying[qualifying.length - 1];
    } else {
      this.appliedOrderContract = null;
    }

    // Check for next unreached tier
    const nextTiers = this.orderSpendContracts.filter(c => {
      const minAmount = Number(c.min_order_amount) || 0;
      return minAmount > currentSubtotal;
    });

    if (nextTiers.length > 0) {
      this.nextTierContract = nextTiers[0];
      const nextMin = Number(this.nextTierContract.min_order_amount) || 0;
      this.remainingToUnlockThreshold = Math.max(0, Number((nextMin - currentSubtotal).toFixed(2)));
    } else {
      this.nextTierContract = null;
      this.remainingToUnlockThreshold = 0;
    }
  }

  get orderContractDiscount(): number {
    if (!this.appliedOrderContract) {
      return 0;
    }
    const currentSubtotal = this.netSubtotal;
    const isFixed = this.appliedOrderContract.discount_type === 'fixed' || 
                    (Number(this.appliedOrderContract.discount_amount) > 0 && !this.appliedOrderContract.discount_percentage);
    
    if (isFixed) {
      const fixedAmt = Number(this.appliedOrderContract.discount_amount) || 0;
      return Math.min(currentSubtotal, fixedAmt);
    } else {
      const pct = Number(this.appliedOrderContract.discount_percentage) || 0;
      return Number(((currentSubtotal * pct) / 100).toFixed(2));
    }
  }

  getContractDiscountText(contract: any): string {
    if (!contract) return '';
    if (contract.discount_type === 'fixed' || (Number(contract.discount_amount) > 0 && !contract.discount_percentage)) {
      return `${Number(contract.discount_amount || 0).toFixed(2)} SAR`;
    }
    return `${contract.discount_percentage}%`;
  }

  getContractAppliedText(): string {
    if (!this.appliedOrderContract) return '';
    const discountStr = this.getContractDiscountText(this.appliedOrderContract);
    const minSpend = Number(this.appliedOrderContract.min_order_amount || 0).toFixed(2);
    return `${discountStr} off orders over SAR ${minSpend}`;
  }

  lineTotalInclTax(line: PurchaseOrderLine): number {
    const base = this.lineAmountExclTax(line);
    const taxAmount = Number(line.taxAmount) || (base * (Number(line.taxPercent || 0) / 100));
    return base + taxAmount;
  }

  get grossSubtotal(): number {
    return this.lines.reduce((sum, line) => {
      const qty = Number(line.qty) || 0;
      const unitPrice = Number(line.unitPrice) || 0;
      return sum + (qty * unitPrice);
    }, 0);
  }

  get netSubtotal(): number {
    return this.lines.reduce((sum, line) => sum + this.lineAmountExclTax(line), 0);
  }

  get taxTotal(): number {
    return this.lines.reduce((sum, line) => {
      const base = this.lineAmountExclTax(line);
      const tax = Number(line.taxAmount) || (base * (Number(line.taxPercent || 0) / 100));
      return sum + tax;
    }, 0);
  }

  get discountTotal(): number {
    return this.lines.reduce((sum, line) => sum + (Number(line.discountAmount) || 0), 0);
  }

  get grandTotal(): number {
    const shipping = Number(this.po.shippingCost) || 0;
    const discountedSubtotal = Math.max(0, this.netSubtotal - this.orderContractDiscount);
    return discountedSubtotal + this.taxTotal + shipping;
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
      applied_contract_id: this.appliedOrderContract ? Number(this.appliedOrderContract.id) : null,
      created_by: this.getCreatedByUserId(),
      expected_delivery_date: this.po.expectedDate || this.po.poDate,
      items: populatedLines.map((line, index) => {
        const qty = Number(line.qty) || 0;
        const unitPrice = Number(line.unitPrice) || 0;
        const discount = Number(line.discountAmount) || 0;
        const base = this.lineAmountExclTax(line);
        const calculatedTax = Number((base * (Number(line.taxPercent || 0) / 100)).toFixed(3));

        return {
          discount_amount: discount,
          line_number: index + 1,
          metadata: {
            product_name: line.productName || '',
            sku: line.sku || '',
            uom_code: line.uomCode || '',
            base_uom_code: line.baseUomCode || '',
            avg_cost: this.getAvgCost(line)
          },
          product_id: Number(line.productId),
          product_variant_id: line.productVariantId ? Number(line.productVariantId) : null,
          quantity: Math.round(Number(qty) || 0),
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