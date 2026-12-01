import { Component, OnInit, OnDestroy, ElementRef, HostListener, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { AppCapabilitiesService } from '../../../../core/config/app-capabilities';
import { AuthService } from '../../../../core/services/auth.service';
import { Subscription } from 'rxjs';
import { RouterLink } from '@angular/router';
import { InvoiceService } from '../../../../core/services/invoice.service';
import { GoodsReceiptService } from '../../../../core/services/goods-receipt.service';
import { StockMovementStateService } from '../../../../core/services/stock-movement-state.service';

interface InvoiceReferencePreview {
  invoice_number?: string;
  invoice_date?: string;
  customer_name?: string;
  invoice_status?: string;
  status?: string;
  total_amount?: number | string;
  currency_code?: string;
}

interface GoodsReceiptReferencePreview {
  grn_number?: string;
  supplier_name?: string;
  receipt_date?: string;
  status?: string;
  delivery_note_number?: string;
}

type MovementCategory = 'sales' | 'purchase' | 'audit_stock' | 'transfers' | 'other';
type MovementTab = 'all' | MovementCategory;

interface MovementDateGroup {
  date: string;
  movements: StockMovement[];
}

export interface StorageLocationInfo {
  id: number;
  name: string;
  code: string;
  store_id?: number;
  location_type?: string;
  parent_location_id?: number | null;
  is_active?: boolean;
  metadata?: any;
  created_at?: string;
  [key: string]: any;
}

export interface StoreApiItem {
  id: number;
  name: string;
  code?: string;
  is_active?: boolean;
  [key: string]: any;
}

export interface StoreTab {
  id: number | 'all';
  name: string;
  fullName: string;
}

export interface UserInfo {
  id: number | string;
  organization_id?: number;
  username?: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  employee_code?: string;
  is_active?: boolean;
  [key: string]: any;
}

export interface ProductVariant {
  id: number;
  variant_name?: string;
  variant_sku?: string;
  name?: string;
  sku?: string;
  variant_attributes?: Record<string, string>;
  is_active?: boolean;
  metadata?: any;
  [key: string]: any;
}

export interface MasterProductItem {
  id: number;
  name: string;
  sku: string;
  category_name?: string;
  brand_name?: string;
  variants_count?: number;
  variants?: any[];
  base_uom_name?: string;
  total_on_hand?: number;
  total_available?: number;
  total_allocated?: number;
  inventory?: any[];
}

export interface StockMovementMetadata {
  sales_order_number?: string | null;
  sales_order_id?: string | null;
  order_line_id?: string | null;
  fulfillment_status?: string | null;
  order_status?: string | null;
  conversion_factor?: number | null;
  transfer_number?: string | null;
  pos_line_id?: number | string | null;
  return_line_id?: number | string | null;
  condition?: string | null;
  batch_number?: string | null;
  [key: string]: any;
}

export interface StockMovement {
  id: string;
  movement_type: string;
  reference_type?: string | null;
  reference_id?: string | null;
  product_id: number;
  product_name?: string;
  product_sku?: string;
  product_variant_id?: number | null;
  product_variant_name?: string | null;
  product_variant_sku?: string | null;
  from_store_id?: number | null;
  from_store_name?: string | null;
  to_store_id?: number | null;
  to_store_name?: string | null;
  from_location_id?: number | null;
  from_location_name?: string | null;
  from_location_code?: string | null;
  to_location_id?: number | null;
  to_location_name?: string | null;
  to_location_code?: string | null;
  quantity: number;
  uom_id?: number | null;
  uom_name: string;
  batch_number?: string | null;
  serial_number?: string | null;
  movement_date: string;
  posted_by?: number | null;
  posted_by_name?: string | null;
  status: string;
  cost_per_unit?: number | null;
  total_value?: number | null;
  metadata?: StockMovementMetadata;
  created_at: string;
  updated_at: string;
}

export interface KpiSummary {
  inboundQty: number;
  outboundQty: number;
  transferQty: number;
  totalValuation: number;
}

@Component({
  selector: 'app-stock-movement-list',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RouterLink],
  templateUrl: './stock-movement-list.component.html',
  styleUrls: ['./stock-movement-list.component.scss']
})
export class StockMovementListComponent implements OnInit, OnDestroy {
  private readonly capabilities = inject(AppCapabilitiesService);
  private readonly baseUrl = environment.baseUrl;
  private movementsSubscription?: Subscription;

  // Data & State
  stockMovements: StockMovement[] = [];
  filteredMovements: StockMovement[] = [];
  collapsedMovementDates = new Set<string>();

  get movementDateGroups(): MovementDateGroup[] {
    const groups = new Map<string, StockMovement[]>();
    for (const movement of this.filteredMovements) {
      const value = movement.movement_date || movement.created_at;
      if (!value || !Number.isFinite(Date.parse(value))) continue;
      const date = value.substring(0, 10);
      const rows = groups.get(date) ?? [];
      rows.push(movement);
      groups.set(date, rows);
    }
    return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([date, movements]) => ({
      date,
      movements: [...movements].sort((a, b) => Date.parse(b.movement_date || b.created_at) - Date.parse(a.movement_date || a.created_at)),
    }));
  }

  toggleMovementDate(date: string): void {
    if (this.collapsedMovementDates.has(date)) this.collapsedMovementDates.delete(date);
    else this.collapsedMovementDates.add(date);
  }

  trackMovementDate(_index: number, group: MovementDateGroup): string {
    return group.date;
  }
  isLoading: boolean = false;
  errorMessage: string = '';

  // KPI Metrics
  kpis: KpiSummary = {
    inboundQty: 0,
    outboundQty: 0,
    transferQty: 0,
    totalValuation: 0
  };

  // Filters
  searchQuery: string = '';
  selectedReferenceType: string = 'All Types';
  selectedStatus: string = 'All Statuses';
  startDate: string = '';
  endDate: string = '';

  activeMovementTab: MovementTab = 'all';
  private categoryMovements: StockMovement[] = [];
  private readonly categoryDefinitions: Array<{ id: MovementCategory; label: string; icon: string }> = [
    { id: 'sales', label: 'STOCK_MOVEMENT.TABS.SALES', icon: 'fa-shopping-cart' },
    { id: 'purchase', label: 'STOCK_MOVEMENT.TABS.PURCHASE', icon: 'fa-truck' },
    { id: 'audit_stock', label: 'STOCK_MOVEMENT.TABS.AUDIT_STOCK', icon: 'fa-clipboard-check' },
    { id: 'transfers', label: 'STOCK_MOVEMENT.TABS.TRANSFERS', icon: 'fa-exchange' },
    { id: 'other', label: 'STOCK_MOVEMENT.TABS.OTHER', icon: 'fa-ellipsis-h' },
  ];

  get movementCategoryTabs(): Array<{ id: MovementTab; label: string; icon: string; count: number }> {
    const counts = new Map<MovementCategory, number>();
    for (const movement of this.categoryMovements) {
      const category = this.getMovementCategory(movement);
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
    return [
      { id: 'all', label: 'STOCK_MOVEMENT.TABS.ALL', icon: 'fa-list', count: this.categoryMovements.length },
      ...this.categoryDefinitions.filter(category => counts.has(category.id))
        .map(category => ({ ...category, count: counts.get(category.id)! })),
    ];
  }

  setMovementTab(tab: MovementTab): void {
    if (this.activeMovementTab === tab) return;
    this.activeMovementTab = tab;
    this.applyFilters();
  }

  referenceTypeOptions: string[] = ['All Types'];
  isLoadingReferenceTypes = false;
  private referenceTypesSubscription?: Subscription;

  statusOptions: string[] = [
    'All Statuses',
    'Completed',
    'In Transit',
    'Pending'
  ];

  // Collapsible product catalog and selection state.
  isProductSelectorOpen = false;

  toggleProductSelector(): void {
    this.isProductSelectorOpen = !this.isProductSelectorOpen;
  }

  masterProducts: MasterProductItem[] = [];
  filteredMasterProducts: MasterProductItem[] = [];
  masterProductSearchTerm: string = '';
  isLoadingMasterProducts: boolean = false;
  private masterProductSearchDebounceTimer: any = null;
  expandedProductIds: Set<number> = new Set<number>();
  selectedProductVariantId: number | null = null;
  selectedProductVariant: any = null;

  // Organization Currency (from organization response)
  currencyCode: string = localStorage.getItem('currency_code') || 'SAR';

  get selectedProduct(): MasterProductItem | null {
    if (!this.selectedProductId) return null;
    return (
      this.masterProducts.find((p) => p.id === this.selectedProductId) ||
      this.filteredMasterProducts.find((p) => p.id === this.selectedProductId) || {
        id: this.selectedProductId,
        name: this.getProductName(this.selectedProductId),
        sku: this.getProductSku(this.selectedProductId),
        category_name: this.productCache[this.selectedProductId]?.category_name,
        brand_name: this.productCache[this.selectedProductId]?.brand_name,
        variants: this.productCache[this.selectedProductId]?.variants,
        variants_count: this.productCache[this.selectedProductId]?.variants?.length || 0,
        base_uom_name: this.productCache[this.selectedProductId]?.base_uom_name,
        total_on_hand: this.productCache[this.selectedProductId]?.total_on_hand,
        total_available: this.productCache[this.selectedProductId]?.total_available,
        total_allocated: this.productCache[this.selectedProductId]?.total_allocated,
        inventory: this.productCache[this.selectedProductId]?.inventory
      }
    );
  }

  // Stores (matching Stock Levels screen)
  stores: StoreApiItem[] = [];
  selectedStoreId: number | 'all' = 'all';
  isLoadingStores: boolean = false;

  get storeTabs(): StoreTab[] {
    return [
      { id: 'all', name: 'All Stores', fullName: 'All Stores' },
      ...this.stores.map((store) => ({
        id: store.id,
        name: this.truncateText(store.name, 16),
        fullName: store.name,
      })),
    ];
  }

  truncateText(text: string, maxLength: number): string {
    if (!text || text.length <= maxLength) {
      return text;
    }
    return `${text.slice(0, maxLength)}...`;
  }

  setStoreTab(storeId: number | 'all'): void {
    if (this.selectedStoreId === storeId) {
      return;
    }
    this.selectedStoreId = storeId;
    this.currentPage = 1;
    this.applyFilters();
  }

  get filteredProductInventory(): any[] {
    if (!this.selectedProduct || !Array.isArray(this.selectedProduct.inventory)) return [];
    if (this.selectedProductVariantId) {
      return this.selectedProduct.inventory.filter(
        (inv: any) => Number(inv.product_variant_id) === Number(this.selectedProductVariantId)
      );
    }
    return this.selectedProduct.inventory;
  }

  get currentStoreOnHand(): number {
    if (!this.selectedProduct) return 0;
    const invList = this.filteredProductInventory;
    const matching = this.selectedStoreId === 'all'
      ? invList
      : invList.filter((inv: any) => inv.store_id === this.selectedStoreId);
    return matching.reduce((sum, inv) => sum + (Number(inv.quantity_on_hand) || 0), 0);
  }

  get currentStoreAvailable(): number {
    if (!this.selectedProduct) return 0;
    const invList = this.filteredProductInventory;
    const matching = this.selectedStoreId === 'all'
      ? invList
      : invList.filter((inv: any) => inv.store_id === this.selectedStoreId);
    return matching.reduce((sum, inv) => sum + (Number(inv.quantity_available) || 0), 0);
  }

  get currentStoreAllocated(): number {
    if (!this.selectedProduct) return 0;
    const invList = this.filteredProductInventory;
    const matching = this.selectedStoreId === 'all'
      ? invList
      : invList.filter((inv: any) => inv.store_id === this.selectedStoreId);
    return matching.reduce((sum, inv) => sum + (Number(inv.quantity_allocated) || 0), 0);
  }

  getSelectedStoreName(): string {
    if (this.selectedStoreId === 'all') {
      return this.translate.instant('STOCK_MOVEMENT.ALL_STORES') || 'All Stores';
    }
    const store = this.stores.find((s) => s.id === this.selectedStoreId);
    const storePrefix = this.translate.instant('STOCK_MOVEMENT.STORE_PREFIX') || 'Store';
    return store ? store.name : `${storePrefix} #${this.selectedStoreId}`;
  }

  getProductStoreOnHand(p: MasterProductItem): number {
    if (this.selectedStoreId === 'all') {
      return p.total_on_hand ?? 0;
    }
    const storeInv = p.inventory?.find((inv: any) => inv.store_id === this.selectedStoreId);
    return storeInv ? (Number(storeInv.quantity_on_hand) || 0) : 0;
  }

  get currentStoreCurrencyCode(): string {
    return this.currencyCode || localStorage.getItem('currency_code') || 'SAR';
  }

  get currentStoreUnitPrice(): number {
    if (!this.selectedProduct) return 1.0;
    const rawProd = this.productCache[this.selectedProduct.id];
    const prices = rawProd?.prices;
    if (Array.isArray(prices) && prices.length > 0) {
      if (this.selectedProductVariantId) {
        const variantPrice =
          prices.find(
            (pr: any) =>
              pr.is_active &&
              Number(pr.product_variant_id) === Number(this.selectedProductVariantId) &&
              (pr.uom_code === 'PCS' || pr.uom_code === this.selectedProduct?.base_uom_name) &&
              Number(pr.price) > 0
          ) ||
          prices.find(
            (pr: any) =>
              pr.is_active &&
              Number(pr.product_variant_id) === Number(this.selectedProductVariantId) &&
              Number(pr.price) > 0
          );
        if (variantPrice && variantPrice.price != null && !isNaN(Number(variantPrice.price))) {
          return Number(variantPrice.price);
        }
      }
      const activePrice = prices.find((pr: any) => pr.is_active && Number(pr.price) > 0) || prices[0];
      if (activePrice && activePrice.price != null && !isNaN(Number(activePrice.price))) {
        return Number(activePrice.price);
      }
    }
    if (rawProd?.cost_price != null) return Number(rawProd.cost_price) || 1.0;
    if (rawProd?.retail_price != null) return Number(rawProd.retail_price) || 1.0;
    if (rawProd?.price != null) return Number(rawProd.price) || 1.0;
    const movWithCost = this.stockMovements.find((m) => m.cost_per_unit && Number(m.cost_per_unit) > 0);
    if (movWithCost) return Number(movWithCost.cost_per_unit) || 1.0;
    return 1.0;
  }

  get currentStoreTotalValue(): number {
    return this.currentStoreAvailable * this.currentStoreUnitPrice;
  }

  get currentStoreReorderLevel(): number | null {
    if (!this.selectedProduct) return null;
    const invList = this.filteredProductInventory;
    if (!Array.isArray(invList) || invList.length === 0) return null;

    const matching = this.selectedStoreId === 'all'
      ? invList
      : invList.filter((inv: any) => inv.store_id === this.selectedStoreId);

    let sum = 0;
    let hasAny = false;
    matching.forEach((inv: any) => {
      if (inv.reorder_level != null) {
        sum += Number(inv.reorder_level) || 0;
        hasAny = true;
      }
    });
    return hasAny ? sum : null;
  }

  get currentStoreMinStock(): number | null {
    if (!this.selectedProduct) return null;
    const inventory = this.selectedProduct.inventory;
    if (!Array.isArray(inventory) || inventory.length === 0) return null;

    if (this.selectedStoreId === 'all') {
      let sum = 0;
      let hasAny = false;
      inventory.forEach((inv: any) => {
        const min = inv.min_stock_level ?? inv.min_stock ?? inv.min_quantity;
        if (min != null) {
          sum += Number(min) || 0;
          hasAny = true;
        }
      });
      return hasAny ? sum : null;
    }

    const storeInv = inventory.find((inv: any) => inv.store_id === this.selectedStoreId);
    const min = storeInv?.min_stock_level ?? storeInv?.min_stock ?? storeInv?.min_quantity;
    return min != null ? Number(min) : null;
  }

  getStockStatusCode(): 'OUT_OF_STOCK' | 'LOW_STOCK' | 'IN_STOCK' {
    const avail = this.currentStoreAvailable;
    const reorder = this.currentStoreReorderLevel ?? 0;
    if (avail <= 0) return 'OUT_OF_STOCK';
    if (reorder > 0 && avail <= reorder) return 'LOW_STOCK';
    if (avail <= 10) return 'LOW_STOCK';
    return 'IN_STOCK';
  }

  getStockStatusText(): string {
    const code = this.getStockStatusCode();
    if (code === 'OUT_OF_STOCK') return this.translate.instant('STOCK_MOVEMENT.STATUS.OUT_OF_STOCK') || 'Out of Stock';
    if (code === 'LOW_STOCK') return this.translate.instant('STOCK_MOVEMENT.STATUS.LOW_STOCK') || 'Low Stock';
    return this.translate.instant('STOCK_MOVEMENT.STATUS.IN_STOCK') || 'In Stock';
  }

  getStockStatusClass(): string {
    const code = this.getStockStatusCode();
    if (code === 'OUT_OF_STOCK') return 'text-[#d92d20]';
    if (code === 'LOW_STOCK') return 'text-[#b54708]';
    return 'text-[#039855]';
  }

  getStockStatusDotClass(): string {
    const code = this.getStockStatusCode();
    if (code === 'OUT_OF_STOCK') return 'bg-[#f04438]';
    if (code === 'LOW_STOCK') return 'bg-[#f59e0b]';
    return 'bg-[#12b76a]';
  }

  formatCurrency(value: number | null | undefined, currencyCode?: string, maxDecimals: number = 2): string {
    if (value == null || isNaN(Number(value))) return '—';
    const code = currencyCode || this.currencyCode || this.currentStoreCurrencyCode || 'SAR';
    const val = Number(value);
    return `${code} ${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: maxDecimals })}`;
  }

  // Product Selection for GET /api/stock-movements/product/{productID}/daterange
  productList: Array<{ id: number; name: string; sku?: string }> = [];
  isLoadingProducts: boolean = false;
  selectedProductId: number | null = null;
  productSearchTerm: string = '';
  private productSearchDebounceTimer: any = null;

  // Active filter count for UI badge
  get activeFiltersCount(): number {
    let count = 0;
    if (this.searchQuery.trim()) count++;
    if (this.selectedProductId) count++;
    if (this.selectedReferenceType !== 'All Types') count++;
    if (this.selectedStatus !== 'All Statuses') count++;
    if (this.selectedStoreId !== 'all') count++;
    return count;
  }

  // Quick Date presets (Today, 7 Days, 30 Days, This Month, Custom)
  activeDatePreset: 'today' | '7days' | '30days' | 'this_month' | 'custom' | null = null;

  setQuickDateRange(preset: 'today' | '7days' | '30days' | 'this_month'): void {
    this.activeDatePreset = preset;
    const end = new Date();
    const start = new Date();

    if (preset === 'today') {
      // start is today
    } else if (preset === '7days') {
      start.setDate(end.getDate() - 7);
    } else if (preset === '30days') {
      start.setDate(end.getDate() - 30);
    } else if (preset === 'this_month') {
      start.setDate(1);
    }

    this.startDate = start.toISOString().split('T')[0];
    this.endDate = end.toISOString().split('T')[0];
    this.fetchStockMovements(1);
  }

  isDatePresetActive(preset: 'today' | '7days' | '30days' | 'this_month'): boolean {
    return this.activeDatePreset === preset;
  }

  removeFilter(type: 'search' | 'product' | 'movement_type' | 'status' | 'store'): void {
    if (type === 'search') {
      this.searchQuery = '';
      this.applyFilters();
    } else if (type === 'product') {
      this.clearProductSearch();
    } else if (type === 'movement_type') {
      this.selectedReferenceType = 'All Types';
      this.onReferenceTypeChange();
    } else if (type === 'status') {
      this.selectedStatus = 'All Statuses';
      this.applyFilters();
    } else if (type === 'store') {
      this.selectedStoreId = 'all';
      this.applyFilters();
    }
  }

  // Pagination matching API params
  currentPage: number = 1;
  pageSize: number = 100;
  totalCount: number = 0;
  totalPages: number = 1;
  pageSizeOptions: number[] = [50, 100, 300, 500];

  get showingFrom(): number {
    if (this.totalCount === 0 || this.filteredMovements.length === 0) {
      return 0;
    }
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  get showingTo(): number {
    if (this.totalCount === 0 || this.filteredMovements.length === 0) {
      return 0;
    }
    return Math.min(this.currentPage * this.pageSize, this.totalCount);
  }

  get pageTokens(): Array<number | '...'> {
    const total = this.totalPages;
    if (total <= 7) {
      return Array.from({ length: total }, (_, index) => index + 1);
    }

    const tokens: Array<number | '...'> = [1];
    const start = Math.max(2, this.currentPage - 1);
    const end = Math.min(total - 1, this.currentPage + 1);

    if (start > 2) {
      tokens.push('...');
    }

    for (let page = start; page <= end; page += 1) {
      tokens.push(page);
    }

    if (end < total - 1) {
      tokens.push('...');
    }

    tokens.push(total);
    return tokens;
  }

  // Detail Modal / Drawer state for inspection
  selectedMovement: StockMovement | null = null;
  isDetailOpen: boolean = false;
  referenceMovement: StockMovement | null = null;
  referenceInvoice: InvoiceReferencePreview | null = null;
  referenceReceipt: GoodsReceiptReferencePreview | null = null;
  isReferenceLoading = false;
  referenceLoadFailed = false;
  private referenceSubscription?: Subscription;
  private referenceTrigger?: HTMLElement;
  private movementListScrollY = 0;
  private referenceFocusTimer?: ReturnType<typeof setTimeout>;

  // Product Details Cache & State (populated via catalog search)
  productCache: Record<
    number,
    {
      name: string;
      sku?: string;
      category_name?: string;
      brand_name?: string;
      base_uom_name?: string;
      total_on_hand?: number;
      total_available?: number;
      total_allocated?: number;
      variants?: ProductVariant[];
      inventory?: any[];
      prices?: any[];
      cost_price?: number;
      retail_price?: number;
      price?: number;
      [key: string]: any;
    }
  > = {};

  // Storage Locations Cache & State (GET /api/storage-locations/{id})
  locationCache: Record<number, StorageLocationInfo> = {};
  loadingLocationIds: Set<number> = new Set();

  // Users Cache & State (GET /api/users/{id})
  userCache: Record<string | number, UserInfo> = {};
  loadingUserIds: Set<string | number> = new Set();

  constructor(
    private http: HttpClient,
    private authService: AuthService,
    private elementRef: ElementRef,
    public translate: TranslateService,
    private invoiceService: InvoiceService,
    private goodsReceiptService: GoodsReceiptService,
    private movementState: StockMovementStateService
  ) {}

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.elementRef.nativeElement.contains(event.target)) {
      this.isProductSearchOpen = false;
    }
  }

  ngOnInit(): void {
    const saved = this.movementState.take(this.authService.getOrganizationId());
    if (saved) {
      Object.assign(this, saved.view);
      this.applyFilters();
      if (this.referenceMovement && !this.referenceInvoice && !this.referenceReceipt && !this.referenceLoadFailed) this.loadReferenceDocument(this.referenceMovement);
      this.referenceFocusTimer = setTimeout(() => window.scrollTo(0, saved.scrollY));
      return;
    }
    this.fetchOrganizationCurrency();
    this.fetchStores();
    this.fetchReferenceTypes();
    this.preloadMasterCatalog();
    this.fetchStockMovements(1);
  }

  /**
   * Fetch organization details to obtain currency_code from the organization response.
   */
  fetchOrganizationCurrency(): void {
    const orgId = this.authService.getOrganizationId() || 1;
    this.http.get<any>(`${this.baseUrl}/api/organizations/${orgId}`).subscribe({
      next: (res) => {
        let org = res?.data ?? res;
        if (Array.isArray(org) && org.length > 0) {
          org = org[0];
        }
        if (org?.currency_code) {
          this.currencyCode = String(org.currency_code).trim().toUpperCase();
          localStorage.setItem('currency_code', this.currencyCode);
        }
      },
      error: () => {
        // Fallback: query /api/organizations list if single ID route differs
        this.http.get<any>(`${this.baseUrl}/api/organizations`).subscribe({
          next: (res) => {
            let list: any[] = [];
            if (Array.isArray(res?.data)) list = res.data;
            else if (Array.isArray(res)) list = res;
            const match = list.find((o) => Number(o.id) === Number(orgId)) || list[0];
            if (match?.currency_code) {
              this.currencyCode = String(match.currency_code).trim().toUpperCase();
              localStorage.setItem('currency_code', this.currencyCode);
            }
          },
          error: (err) => console.warn('Failed to load organization currency:', err)
        });
      }
    });
  }

  ngOnDestroy(): void {
    this.movementsSubscription?.unsubscribe();
    this.referenceSubscription?.unsubscribe();
    this.referenceTypesSubscription?.unsubscribe();
    clearTimeout(this.referenceFocusTimer);
    if (this.masterProductSearchDebounceTimer) {
      clearTimeout(this.masterProductSearchDebounceTimer);
      this.masterProductSearchDebounceTimer = null;
    }
    if (this.productSearchDebounceTimer) {
      clearTimeout(this.productSearchDebounceTimer);
      this.productSearchDebounceTimer = null;
    }
  }

  fetchStores(): void {
    this.isLoadingStores = true;
    this.http.get<any>(`${this.baseUrl}/api/stores`).subscribe({
      next: (response) => {
        const stores = Array.isArray(response?.data) ? response.data : [];
        this.stores = stores.filter(
          (store: any) => store?.id && store?.name && store.is_active !== false
        );
        this.isLoadingStores = false;
      },
      error: (error) => {
        console.error('Failed to fetch stores:', error);
        this.stores = [];
        this.isLoadingStores = false;
      }
    });
  }

  /**
   * Helper to normalize a raw product object from master catalog into MasterProductItem
   * and store comprehensive details into productCache.
   */
  private mapToMasterProductItem(p: any): MasterProductItem {
    const id = Number(p.id ?? p.product_id);
    const name = String(p.name ?? p.product_name ?? `Product #${id}`).trim();
    const sku = (p.sku ?? p.code ?? p.product_sku ?? '').trim();
    const categoryName = p.category_name || p.category?.name;
    const brandName = p.brand_name || p.brand?.name;
    const rawVariants = Array.isArray(p.variants)
      ? p.variants
      : (Array.isArray(p.product_variants) ? p.product_variants : []);
    const variants = rawVariants.map((v: any) => ({
      id: Number(v.id ?? v.product_variant_id),
      name: v.variant_name || v.name || `Variant #${v.id ?? v.product_variant_id}`,
      sku: v.variant_sku || v.sku || '',
      ...v
    }));
    const baseUom = p.base_uom_name || p.base_uom_code || '';

    let totalOnHand = 0;
    let totalAvailable = 0;
    let totalAllocated = 0;

    if (Array.isArray(p.inventory)) {
      p.inventory.forEach((inv: any) => {
        totalOnHand += Number(inv.quantity_on_hand) || 0;
        totalAvailable += Number(inv.quantity_available) || 0;
        totalAllocated += Number(inv.quantity_allocated) || 0;
      });
    }

    if (id) {
      this.productCache[id] = {
        name,
        sku,
        category_name: categoryName,
        brand_name: brandName,
        variants,
        base_uom_name: baseUom,
        total_on_hand: totalOnHand,
        total_available: totalAvailable,
        total_allocated: totalAllocated,
        ...p
      };
    }

    return {
      id,
      name,
      sku,
      category_name: categoryName,
      brand_name: brandName,
      variants_count: variants.length,
      variants,
      base_uom_name: baseUom,
      total_on_hand: totalOnHand,
      total_available: totalAvailable,
      total_allocated: totalAllocated,
      inventory: Array.isArray(p.inventory) ? p.inventory : []
    };
  }

  /**
   * Preload master catalog products to populate productCache on initial load.
   * Does not populate productList so autocomplete dropdown stays closed/empty until search.
   */
  preloadMasterCatalog(): void {
    this.isLoadingMasterProducts = true;
    const orgId = this.authService.getOrganizationId() || 1;
    const params = new HttpParams()
      .set('organization_id', orgId.toString())
      .set('limit', '100');

    this.http.get<any>(`${this.baseUrl}/api/products/master-catalog`, { params }).subscribe({
      next: (res) => {
        this.isLoadingMasterProducts = false;
        let items: any[] = [];
        if (Array.isArray(res?.data?.data)) {
          items = res.data.data;
        } else if (Array.isArray(res?.data)) {
          items = res.data;
        } else if (Array.isArray(res)) {
          items = res;
        }

        const prods: MasterProductItem[] = [];
        items.forEach((p: any) => {
          const item = this.mapToMasterProductItem(p);
          if (item.id) {
            prods.push(item);
          }
        });

        this.masterProducts = prods;
        this.filterMasterProducts();

        // Update loaded stock movements with newly cached product details
        let updated = false;
        this.stockMovements.forEach((m) => {
          const cached = this.productCache[m.product_id];
          if (cached) {
            if (!m.product_name || m.product_name.startsWith('Product #')) {
              m.product_name = cached.name;
              updated = true;
            }
            if (!m.product_sku && cached.sku) {
              m.product_sku = cached.sku;
              updated = true;
            }
            if (m.product_variant_id && Array.isArray(cached.variants)) {
              const v = cached.variants.find((vr: any) => vr.id === m.product_variant_id);
              if (v) {
                m.product_variant_name = v.variant_name || v.name;
                m.product_variant_sku = v.variant_sku || v.sku;
                updated = true;
              }
            }
          }
        });

        if (updated) {
          this.applyFilters();
        }
      },
      error: (err) => {
        this.isLoadingMasterProducts = false;
        console.warn('Failed to preload master catalog:', err);
      }
    });
  }

  /**
   * Load master products catalog for the dropdown selector
   * Uses GET /api/products/master-catalog/search
   * Supports search query `q` (SKU, product name, description, brand, category, barcode, variant)
   * If there is no query, do not display or load any products.
   */
  loadProductsList(query: string = ''): void {
    const trimmed = (query || '').trim();
    if (!trimmed) {
      this.productList = [];
      this.isLoadingProducts = false;
      return;
    }

    this.isLoadingProducts = true;
    const orgId = this.authService.getOrganizationId() || 1;
    const params = new HttpParams()
      .set('organization_id', orgId.toString())
      .set('q', trimmed)
      .set('query', trimmed)
      .set('search', trimmed)
      .set('search_term', trimmed)
      .set('limit', '100')
      .set('offset', '0');

    this.http.get<any>(`${this.baseUrl}/api/products/master-catalog/search`, { params }).subscribe({
      next: (res) => {
        let items: any[] = [];
        if (Array.isArray(res?.data?.data)) {
          items = res.data.data;
        } else if (Array.isArray(res?.data)) {
          items = res.data;
        } else if (Array.isArray(res)) {
          items = res;
        }

        this.productList = items.map((p: any) => {
          const item = this.mapToMasterProductItem(p);
          return { id: item.id, name: item.name, sku: item.sku };
        }).filter((p) => !!p.id);
        this.isLoadingProducts = false;
      },
      error: (err) => {
        this.isLoadingProducts = false;
        console.warn('Failed to load products list for selector:', err);
      }
    });
  }

  /**
   * Initial start date: 7 days ago (a week ago)
   */
  getInitialStartDate(): string {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d.toISOString().split('T')[0];
  }

  getInitialEndDate(): string {
    const d = new Date();
    return d.toISOString().split('T')[0];
  }

  onProductChange(): void {
    this.fetchStockMovements(1);
  }

  /**
   * Called on input in HTML to search products via ?q= parameter with 300ms debounce
   */
  onProductSearchInput(): void {
    if (this.productSearchDebounceTimer) {
      clearTimeout(this.productSearchDebounceTimer);
    }
    const term = (this.productSearchTerm || '').trim();
    if (!term) {
      this.productList = [];
      this.isLoadingProducts = false;
      return;
    }
    this.productSearchDebounceTimer = setTimeout(() => {
      this.loadProductsList(this.productSearchTerm);
    }, 300);
  }

  isProductSearchOpen: boolean = false;

  /**
   * Filter left product catalog list with instant local preview + debounced remote search
   * via GET /api/products/master-catalog/search
   */
  filterMasterProducts(): void {
    if (this.masterProductSearchDebounceTimer) {
      clearTimeout(this.masterProductSearchDebounceTimer);
      this.masterProductSearchDebounceTimer = null;
    }

    const term = this.masterProductSearchTerm.trim();
    if (!term) {
      this.filteredMasterProducts = [...this.masterProducts];
      this.isLoadingMasterProducts = false;
      return;
    }

    // Instant local filter preview for smooth typing UX
    const lower = term.toLowerCase();
    const localMatches = this.masterProducts.filter((p) => {
      return (
        p.name.toLowerCase().includes(lower) ||
        p.sku.toLowerCase().includes(lower) ||
        (p.category_name && p.category_name.toLowerCase().includes(lower)) ||
        (p.brand_name && p.brand_name.toLowerCase().includes(lower)) ||
        (Array.isArray(p.variants) && p.variants.some((v: any) =>
          (v.name && v.name.toLowerCase().includes(lower)) ||
          (v.sku && v.sku.toLowerCase().includes(lower))
        ))
      );
    });

    if (localMatches.length > 0) {
      this.filteredMasterProducts = localMatches;
      this.isLoadingMasterProducts = false;
    } else {
      this.isLoadingMasterProducts = true;
    }

    // Debounced remote search against GET /api/products/master-catalog/search
    this.masterProductSearchDebounceTimer = setTimeout(() => {
      this.isLoadingMasterProducts = true;
      this.searchMasterCatalogProducts(term);
    }, 300);
  }

  /**
   * Search master catalog products via GET /api/products/master-catalog/search
   */
  searchMasterCatalogProducts(term: string): void {
    const orgId = this.authService.getOrganizationId() || 1;
    const params = new HttpParams()
      .set('organization_id', orgId.toString())
      .set('q', term)
      .set('query', term)
      .set('search', term)
      .set('search_term', term)
      .set('limit', '100')
      .set('offset', '0');

    this.http.get<any>(`${this.baseUrl}/api/products/master-catalog/search`, { params }).subscribe({
      next: (res) => {
        // Verify current search term still matches the queried term
        if (this.masterProductSearchTerm.trim() !== term) {
          return;
        }

        let items: any[] = [];
        if (Array.isArray(res?.data?.data)) {
          items = res.data.data;
        } else if (Array.isArray(res?.data)) {
          items = res.data;
        } else if (Array.isArray(res)) {
          items = res;
        }

        const mapped = items.map((p: any) => this.mapToMasterProductItem(p)).filter((p) => !!p.id);
        this.filteredMasterProducts = mapped;
        this.isLoadingMasterProducts = false;
      },
      error: (err) => {
        this.isLoadingMasterProducts = false;
        console.warn('Failed to search master catalog:', err);
      }
    });
  }

  selectMasterProduct(prod: MasterProductItem | null): void {
    this.isProductSelectorOpen = false;
    if (prod) {
      this.selectedProductId = prod.id;
      this.selectedProductVariantId = null;
      this.selectedProductVariant = null;
      this.productSearchTerm = prod.name;
      if (prod.variants_count && prod.variants_count > 0) {
        this.expandedProductIds.add(prod.id);
      }
    } else {
      this.selectedProductId = null;
      this.selectedProductVariantId = null;
      this.selectedProductVariant = null;
      this.productSearchTerm = '';
    }
    this.fetchStockMovements(1);
  }

  toggleProductExpand(productId: number, event?: MouseEvent): void {
    event?.stopPropagation();
    if (this.expandedProductIds.has(productId)) {
      this.expandedProductIds.delete(productId);
    } else {
      this.expandedProductIds.add(productId);
    }
  }

  isProductExpanded(productId: number): boolean {
    return this.expandedProductIds.has(productId);
  }

  selectProductVariant(prod: MasterProductItem | null, variant: any | null, event?: MouseEvent): void {
    event?.stopPropagation();
    if (!prod) return;
    this.isProductSelectorOpen = false;
    const productChanged = this.selectedProductId !== prod.id;
    this.selectedProductId = prod.id;
    if (variant) {
      this.selectedProductVariantId = Number(variant.id ?? variant.product_variant_id);
      this.selectedProductVariant = variant;
    } else {
      this.selectedProductVariantId = null;
      this.selectedProductVariant = null;
    }
    if (productChanged) {
      this.fetchStockMovements(1);
    } else {
      this.applyFilters();
    }
  }

  calculateKPIs(): void {
    let inbound = 0;
    let outbound = 0;
    let transfer = 0;
    let valuation = 0;

    this.stockMovements.forEach((m) => {
      const type = (m.movement_type || '').toLowerCase();
      const rawQty = Number(m.quantity) || 0;
      const absQty = Math.abs(rawQty);
      const val = m.total_value != null ? Number(m.total_value) : (m.cost_per_unit != null ? absQty * Number(m.cost_per_unit) : 0);
      valuation += Math.abs(val);

      if (
        type.includes('purchase') ||
        type.includes('grn') ||
        type.includes('return') ||
        type.includes('inbound') ||
        type.includes('transfer_in') ||
        type.includes('transfer in') ||
        type.includes('receipt')
      ) {
        inbound += absQty;
      } else if (
        type.includes('sale') ||
        type.includes('allocation') ||
        type.includes('damage') ||
        type.includes('scrap') ||
        type.includes('outbound') ||
        type.includes('transfer_out') ||
        type.includes('transfer out') ||
        type.includes('issue')
      ) {
        outbound += absQty;
      } else if (type.includes('transfer')) {
        transfer += absQty;
      } else if (rawQty > 0) {
        inbound += absQty;
      } else if (rawQty < 0) {
        outbound += absQty;
      }
    });

    this.kpis = {
      inboundQty: inbound,
      outboundQty: outbound,
      transferQty: transfer,
      totalValuation: valuation
    };
  }

  selectProduct(prod: { id: number; name: string; sku?: string }): void {
    this.isProductSelectorOpen = false;
    this.selectedProductId = prod.id;
    this.productSearchTerm = prod.name;
    this.isProductSearchOpen = false;
    this.fetchStockMovements(1);
  }

  selectAllProducts(): void {
    this.isProductSelectorOpen = false;
    this.selectedProductId = null;
    this.selectedProductVariantId = null;
    this.selectedProductVariant = null;
    this.productSearchTerm = '';
    this.isProductSearchOpen = false;
    this.fetchStockMovements(1);
  }

  clearProductSearch(): void {
    this.selectedProductId = null;
    this.selectedProductVariantId = null;
    this.selectedProductVariant = null;
    this.productSearchTerm = '';
    this.isProductSearchOpen = false;
    this.loadProductsList('');
    this.fetchStockMovements(1);
  }

  onDateRangeChange(): void {
    this.activeDatePreset = 'custom';
    if ((this.startDate && this.endDate) || (!this.startDate && !this.endDate)) {
      this.fetchStockMovements(1);
    }
  }

  onReferenceTypeChange(): void {
    this.fetchStockMovements(1);
  }

  fetchStockMovements(page: number = this.currentPage): void {
    this.movementsSubscription?.unsubscribe();
    this.isLoading = true;
    this.errorMessage = '';
    this.currentPage = page;

    const startIso = this.startDate ? `${this.startDate}T00:00:00Z` : `${this.getInitialStartDate()}T00:00:00Z`;
    const endIso = this.endDate ? `${this.endDate}T23:59:59Z` : `${this.getInitialEndDate()}T23:59:59Z`;

    let url: string;
    let params = new HttpParams();

    if (this.selectedReferenceType !== 'All Types') {
      url = `${this.baseUrl}/api/stock-movements/reference-type`;
      params = params.set('reference_type', this.selectedReferenceType);
      if (this.startDate && this.endDate) {
        params = params.set('start', this.startDate).set('end', this.endDate);
      }
    } else if (this.selectedProductId) {
      // Endpoint: GET /api/stock-movements/product/{productID}/daterange
      // Parameters: start_date, end_date (RFC3339)
      url = `${this.baseUrl}/api/stock-movements/product/${this.selectedProductId}/daterange`;
      params = params
        .set('start_date', startIso)
        .set('end_date', endIso);
    } else {
      // General listing when no product is selected.
      url = `${this.baseUrl}/api/stock-movements`;
      if (this.startDate && this.endDate) {
        params = params
          .set('start', this.startDate)
          .set('end', this.endDate);
      }
    }

    params = params
      .set('page', this.currentPage.toString())
      .set('limit', this.pageSize.toString());

    this.movementsSubscription = this.http
      .get<any>(url, { params })
      .subscribe({
        next: (res) => {
          let items: any[] = [];
          if (Array.isArray(res?.data?.data)) {
            items = res.data.data;
            this.totalCount = res.data.total_count ?? items.length;
            this.currentPage = res.data.page ?? this.currentPage;
            this.pageSize = res.data.limit ?? this.pageSize;
            this.totalPages = res.data.total_pages ?? (Math.ceil(this.totalCount / this.pageSize) || 1);
          } else if (Array.isArray(res?.data)) {
            items = res.data;
            this.totalCount = res.total_count ?? items.length;
            this.currentPage = res.page ?? this.currentPage;
            this.pageSize = res.limit ?? this.pageSize;
            this.totalPages = res.total_pages ?? (Math.ceil(this.totalCount / this.pageSize) || 1);
          } else if (Array.isArray(res)) {
            items = res;
            this.totalCount = items.length;
            this.totalPages = Math.ceil(items.length / this.pageSize) || 1;
          } else {
            this.stockMovements = [];
            this.totalCount = 0;
            this.totalPages = 1;
          }

          this.stockMovements = items.map((item: any) => this.mapStockMovement(item));
          this.updateDynamicStatusOptions();
          this.applyFilters();
          this.isLoading = false;

          // Prefetch storage locations for distinct locations on the current page via GET /api/storage-locations/{id}
          const uniqueLocationIds = Array.from(
            new Set(
              this.stockMovements
                .flatMap((m) => [m.from_location_id, m.to_location_id])
                .filter((id): id is number => typeof id === 'number' && id > 0)
            )
          );
          uniqueLocationIds.forEach((id: number) => this.fetchLocationDetails(id));

          // Prefetch users for distinct posted_by on current page via GET /api/users/{id}
          const uniqueUserIds = Array.from(
            new Set(
              this.stockMovements
                .map((m) => m.posted_by)
                .filter((id): id is number => typeof id === 'number' && id > 0)
            )
          );
          uniqueUserIds.forEach((id: number) => this.fetchUserDetails(id));
        },
        error: (err) => {
          this.isLoading = false;
          console.warn(`GET ${url} request failed:`, err);
          this.errorMessage = err?.message || 'Failed to fetch movements for selected date range.';
          this.stockMovements = [];
          this.filteredMovements = [];
          this.applyFilters();
          this.totalCount = 0;
          this.totalPages = 1;
        }
      });
  }

  /**
   * Normalize and map incoming database row to UI StockMovement object
   */
  private mapStockMovement(item: any): StockMovement {
    const qty = Number(item.quantity) || 0;
    const cost = item.cost_per_unit != null ? Number(item.cost_per_unit) : null;
    const val = item.total_value != null ? Number(item.total_value) : (cost != null ? Math.abs(qty) * cost : null);


    const cachedProd = this.productCache[item.product_id];
    let variantName: string | undefined = undefined;
    let variantSku: string | undefined = undefined;
    if (cachedProd && Array.isArray(cachedProd.variants) && item.product_variant_id) {
      const v = cachedProd.variants.find((vr: any) => vr.id === item.product_variant_id);
      if (v) {
        variantName = v.variant_name || v.name;
        variantSku = v.variant_sku || v.sku;
      }
    }

    const cachedFromLoc = item.from_location_id ? this.locationCache[item.from_location_id] : null;
    const cachedToLoc = item.to_location_id ? this.locationCache[item.to_location_id] : null;

    const cachedUser = item.posted_by ? this.userCache[item.posted_by] : null;
    const userFullName = cachedUser
      ? [cachedUser.first_name, cachedUser.last_name].filter(Boolean).join(' ') || cachedUser.username || `User #${item.posted_by}`
      : null;

    return {
      id: item.id,
      movement_type: String(item.movement_type || item.type || 'MOVEMENT').toUpperCase(),
      reference_type: item.reference_type || item.ref_type || null,
      reference_id: item.reference_id,
      product_id: item.product_id,
      product_name: cachedProd?.name || item.product_name || undefined,
      product_sku: cachedProd?.sku || item.product_sku || undefined,
      product_variant_id: item.product_variant_id ?? null,
      product_variant_name: variantName || item.product_variant_name || undefined,
      product_variant_sku: variantSku || item.product_variant_sku || undefined,
      from_store_id: item.from_store_id ?? null,
      from_store_name:
        item.from_store_name ??
        (item.from_store_id ? `Store #${item.from_store_id}` : null),
      to_store_id: item.to_store_id ?? null,
      to_store_name:
        item.to_store_name ??
        (item.to_store_id ? `Store #${item.to_store_id}` : null),
      from_location_id: item.from_location_id ?? null,
      from_location_name:
        cachedFromLoc?.name ??
        item.from_location_name ??
        (item.from_location_id ? `Location #${item.from_location_id}` : null),
      from_location_code: cachedFromLoc?.code ?? item.from_location_code ?? null,
      to_location_id: item.to_location_id ?? null,
      to_location_name:
        cachedToLoc?.name ??
        item.to_location_name ??
        (item.to_location_id ? `Location #${item.to_location_id}` : null),
      to_location_code: cachedToLoc?.code ?? item.to_location_code ?? null,
      quantity: qty,
      uom_id: item.uom_id ?? null,
      uom_name: item.uom_name ?? (item.uom_id ? `UOM #${item.uom_id}` : '-'),
      batch_number: item.batch_number || item.metadata?.batch_number || null,
      serial_number: item.serial_number || null,
      movement_date: item.movement_date || item.created_at || '',
      posted_by: item.posted_by ?? null,
      posted_by_name: userFullName || undefined,
      status: String(item.status || 'completed').toLowerCase(),
      cost_per_unit: cost,
      total_value: val,
      metadata: item.metadata && typeof item.metadata === 'object' ? item.metadata : {},
      created_at: item.created_at || item.movement_date,
      updated_at: item.updated_at || item.movement_date
    };
  }

  /**
    Search and filtering
   */
  applyFilters(): void {
    this.categoryMovements = this.stockMovements.filter((m) => {
      if (!Number.isFinite(Date.parse(m.movement_date || m.created_at || ''))) return false;
      // Search keyword match (Reference, ID, Product ID, Product Name, SKU, Variant, Location Name, Location Code, User)
      const q = this.searchQuery.trim().toLowerCase();
      const prodName = (m.product_name || this.productCache[m.product_id]?.name || '').toLowerCase();
      const prodSku = (m.product_sku || this.productCache[m.product_id]?.sku || '').toLowerCase();
      const variantName = (
        m.product_variant_name ||
        (m.product_variant_id ? this.getVariantName(m.product_id, m.product_variant_id) : '')
      ).toLowerCase();
      const variantSku = (
        m.product_variant_sku ||
        (m.product_variant_id ? this.getVariantSku(m.product_id, m.product_variant_id) : '')
      ).toLowerCase();
      const variantMatch = (variantName && variantName.includes(q)) || (variantSku && variantSku.includes(q));

      const fromLoc = m.from_location_id ? this.locationCache[m.from_location_id] : null;
      const toLoc = m.to_location_id ? this.locationCache[m.to_location_id] : null;
      const locMatch =
        (m.from_location_name && m.from_location_name.toLowerCase().includes(q)) ||
        (m.to_location_name && m.to_location_name.toLowerCase().includes(q)) ||
        (m.from_location_code && m.from_location_code.toLowerCase().includes(q)) ||
        (m.to_location_code && m.to_location_code.toLowerCase().includes(q)) ||
        (fromLoc?.name && fromLoc.name.toLowerCase().includes(q)) ||
        (fromLoc?.code && fromLoc.code.toLowerCase().includes(q)) ||
        (toLoc?.name && toLoc.name.toLowerCase().includes(q)) ||
        (toLoc?.code && toLoc.code.toLowerCase().includes(q));

      const cachedUser = m.posted_by ? this.userCache[m.posted_by] : null;
      const userName = (
        m.posted_by_name ||
        (cachedUser ? [cachedUser.first_name, cachedUser.last_name].filter(Boolean).join(' ') : '')
      ).toLowerCase();
      const userMatch = userName && userName.includes(q);

      const matchesSearch =
        !q ||
        (m.reference_type && m.reference_type.toLowerCase().includes(q)) ||
        String(m.id).includes(q) ||
        String(m.product_id).includes(q) ||
        prodName.includes(q) ||
        prodSku.includes(q) ||
        variantMatch ||
        locMatch ||
        userMatch;

      // Reference type match
      const matchesType =
        this.selectedReferenceType === 'All Types' ||
        (m.reference_type || '').toLowerCase() === this.selectedReferenceType.toLowerCase();

      // Status match
      const matchesStatus =
        this.selectedStatus === 'All Statuses' ||
        m.status.toLowerCase() === this.selectedStatus.toLowerCase() ||
        this.formatStatus(m.status).toLowerCase() === this.selectedStatus.toLowerCase();

      // Store match
      const matchesStore =
        this.selectedStoreId === 'all' ||
        m.from_store_id === this.selectedStoreId ||
        m.to_store_id === this.selectedStoreId;

      // Variant match if a variant is selected
      const matchesProduct = !this.selectedProductId || m.product_id === this.selectedProductId;
      const matchesVariant =
        !this.selectedProductVariantId ||
        m.product_variant_id === this.selectedProductVariantId;

      // Date match (defensive check matching date inputs)
      const mDate = (m.movement_date || m.created_at || '').substring(0, 10);
      const matchesDate =
        (!this.startDate || !mDate || mDate >= this.startDate) &&
        (!this.endDate || !mDate || mDate <= this.endDate);

      return matchesSearch && matchesType && matchesStatus && matchesStore && matchesProduct && matchesVariant && matchesDate;
    });
    if (this.activeMovementTab !== 'all' && !this.categoryMovements.some(m => this.getMovementCategory(m) === this.activeMovementTab)) {
      this.activeMovementTab = 'all';
    }
    this.filteredMovements = this.categoryMovements.filter(m => this.matchesMovementCategory(m, this.activeMovementTab));
  }

  matchesMovementCategory(movement: StockMovement, tab: MovementTab): boolean {
    return tab === 'all' || this.getMovementCategory(movement) === tab;
  }

  private getMovementCategory(movement: StockMovement): MovementCategory {
    const reference = (movement.reference_type || '').trim().toLowerCase();
    const referenceGroups: Record<MovementCategory, string[]> = {
      sales: ['invoice', 'sales_invoice', 'sales_return', 'customer_return', 'pos', 'pos_sale', 'pos_transaction', 'sales_order'],
      purchase: ['purchase_invoice', 'goods_receipt_note', 'goods_receipt', 'grn', 'goods_return', 'purchase_return', 'purchase_credit_note', 'purchase_order', 'po'],
      audit_stock: ['stock_count', 'inventory_count', 'audit', 'stock_audit', 'adjustment', 'stock_adjustment', 'opening_stock', 'initial_stock'],
      transfers: ['transfer_request', 'stock_transfer', 'transfer', 'store_transfer'],
      other: [],
    };
    for (const category of this.categoryDefinitions) {
      if (referenceGroups[category.id].includes(reference)) return category.id;
    }
    // Reference types identify the business flow; use movement types only when the reference is absent.
    if (reference) return 'other';
    const type = (movement.movement_type || '').trim().toLowerCase();
    if (type.includes('transfer')) return 'transfers';
    if (type.includes('adjustment') || type.includes('count') || type.includes('audit') || type === 'damage') return 'audit_stock';
    if (['sale', 'sales', 'sales_delivery', 'out', 'return'].includes(type)) return 'sales';
    if (['purchase', 'purchase_receipt', 'purchase_return', 'in'].includes(type)) return 'purchase';
    return 'other';
  }

  private get currentLocale(): string {
    return this.translate.currentLang === 'ar' ? 'ar-SA' : 'en-US';
  }

  getMovementTypeLabel(type?: string | null): string {
    if (!type) return '—';
    const upper = type.toUpperCase();
    const key = `STOCK_MOVEMENT.TYPES.${upper}`;
    const translated = this.translate.instant(key);
    if (translated && translated !== key) {
      return translated;
    }
    if (upper === 'SALES_DELIVERY') return 'Sales Delivery';
    if (upper === 'PURCHASE_RECEIPT') return 'Purchase Receipt';
    if (upper === 'PURCHASE_RETURN') return 'Purchase Return';
    if (upper === 'ADJUSTMENT_POSITIVE') return 'Adjustment (+)';
    if (upper === 'ADJUSTMENT_NEGATIVE') return 'Adjustment (-)';
    return upper.replace(/_/g, ' ');
  }

  get referencePreviewTotal(): number | null {
    const value = this.referenceInvoice?.total_amount;
    if (value == null || value === '') return null;
    const total = Number(value);
    return Number.isFinite(total) ? total : null;
  }

  openReferencePreview(movement: StockMovement, event: MouseEvent): void {
    event.stopPropagation();
    this.referenceSubscription?.unsubscribe();
    clearTimeout(this.referenceFocusTimer);
    this.referenceTrigger = event.currentTarget as HTMLElement;
    this.movementListScrollY = window.scrollY;
    this.referenceMovement = movement;
    this.referenceInvoice = null;
    this.referenceReceipt = null;
    this.isReferenceLoading = false;
    this.referenceLoadFailed = false;
    this.referenceFocusTimer = setTimeout(() => {
      this.elementRef.nativeElement.querySelector('#reference-preview-close')?.focus();
    });

    window.scrollTo(0, 0);
    this.loadReferenceDocument(movement);
  }

  private loadReferenceDocument(movement: StockMovement): void {
    if (this.getReferenceRoute(movement)) {
      this.isReferenceLoading = true;
      const isReceipt = this.isGoodsReceiptReference(movement);
      const request = isReceipt
        ? this.goodsReceiptService.getGoodsReceiptById(movement.reference_id!)
        : this.invoiceService.getInvoiceById(movement.reference_id!);
      this.referenceSubscription = request.subscribe({
        next: (document) => {
          if (isReceipt) this.referenceReceipt = document;
          else this.referenceInvoice = document;
          this.isReferenceLoading = false;
          this.referenceLoadFailed = !document;
        },
        error: () => {
          this.isReferenceLoading = false;
          this.referenceLoadFailed = true;
        },
      });
    }
  }

  @HostListener('document:keydown.escape')
  closeReferencePreview(): void {
    if (!this.referenceMovement) return;
    this.referenceSubscription?.unsubscribe();
    clearTimeout(this.referenceFocusTimer);
    this.referenceMovement = null;
    this.referenceInvoice = null;
    this.referenceReceipt = null;
    this.isReferenceLoading = false;
    this.referenceFocusTimer = setTimeout(() => {
      window.scrollTo(0, this.movementListScrollY);
      this.referenceTrigger?.focus({ preventScroll: true });
    });
  }

  getReferenceRoute(movement: StockMovement): string | null {
    const refId = movement.reference_id != null ? String(movement.reference_id).trim() : '';
    if (!refId || refId === '0') return null;

    switch ((movement.reference_type || '').trim().toLowerCase()) {
      case 'invoice':
        return this.capabilities.backofficeRoute('/pos/invoices/list');
      case 'goods_receipt_note':
      case 'goods_receipt':
      case 'grn':
        return this.capabilities.backofficeRoute('/goods-receipts/list');
      default:
        return null;
    }
  }

  isGoodsReceiptReference(movement: StockMovement): boolean {
    return ['goods_receipt_note', 'goods_receipt', 'grn'].includes((movement.reference_type || '').trim().toLowerCase());
  }

  getReferenceQueryParams(movement: StockMovement): Record<string, string | null | undefined> {
    return this.isGoodsReceiptReference(movement) ? { grnId: movement.reference_id } : { invoiceId: movement.reference_id };
  }

  saveReferenceNavigationState(event: MouseEvent): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
    const keys = [
      'stockMovements', 'searchQuery', 'selectedReferenceType', 'selectedStatus', 'startDate', 'endDate',
      'activeMovementTab', 'activeDatePreset', 'selectedStoreId', 'stores', 'currentPage', 'pageSize',
      'totalCount', 'totalPages', 'referenceTypeOptions', 'statusOptions', 'collapsedMovementDates',
      'selectedProductId', 'selectedProductVariantId', 'selectedProductVariant', 'productSearchTerm',
      'masterProducts', 'filteredMasterProducts', 'masterProductSearchTerm', 'expandedProductIds',
      'productCache', 'locationCache', 'userCache', 'currencyCode', 'referenceMovement', 'referenceInvoice',
      'referenceReceipt', 'referenceLoadFailed', 'movementListScrollY',
    ] as const;
    this.movementState.save({
      organizationId: this.authService.getOrganizationId(),
      view: Object.fromEntries(keys.map(key => [key, this[key]])),
      scrollY: window.scrollY,
    });
  }

  getReferenceTypeLabel(ref?: string | null): string {
    if (!ref) return '';
    const upper = ref.toUpperCase().replace(/\s+/g, '_');
    const key = `STOCK_MOVEMENT.REFERENCES.${upper}`;
    const translated = this.translate.instant(key);
    if (translated && translated !== key) {
      return translated;
    }
    return this.formatStatus(ref);
  }

  getConditionLabel(cond?: string | null): string {
    if (!cond) return '';
    const upper = cond.toUpperCase();
    const key = `STOCK_MOVEMENT.CONDITIONS.${upper}`;
    const translated = this.translate.instant(key);
    if (translated && translated !== key) {
      return translated;
    }
    return cond.charAt(0).toUpperCase() + cond.slice(1).toLowerCase();
  }

  getStatusLabel(status?: string | null): string {
    if (!status) return '';
    if (status === 'All Statuses') {
      return this.translate.instant('STOCK_MOVEMENT.FILTERS.ALL_STATUSES') || 'All Statuses';
    }
    const clean = status.toUpperCase().replace(/\s+/g, '_');
    const key = `STOCK_MOVEMENT.STATUS.${clean}`;
    const translated = this.translate.instant(key);
    if (translated && translated !== key) {
      return translated;
    }
    return this.formatStatus(status);
  }

  formatStatus(status?: string | null): string {
    if (!status) return '';
    return status
      .replace(/_/g, ' ')
      .replace(/-/g, ' ')
      .trim()
      .split(/\s+/)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  }

  /**
   * Parse UTC date string from backend and convert to a local Date object.
   * Handles trailing Z, missing Z, and space/T separators.
   */
  getLocalDate(dateStr?: string | null): Date | null {
    if (!dateStr) return null;
    try {
      let iso = String(dateStr).trim();
      if (!iso) return null;
      if (iso.includes(' ') && !iso.includes('T')) {
        iso = iso.replace(' ', 'T');
      }
      if (!/[Zz]$|[+-]\d{2}:\d{2}$/.test(iso)) {
        iso += 'Z';
      }
      const d = new Date(iso);
      return isNaN(d.getTime()) ? null : d;
    } catch {
      return null;
    }
  }

  formatMovementDate(dateStr?: string | null): string {
    const d = this.getLocalDate(dateStr);
    if (!d) return dateStr || '-';
    return d.toLocaleDateString(this.currentLocale, {
      month: 'short',
      day: '2-digit',
      year: 'numeric'
    });
  }

  formatMovementTime(dateStr?: string | null): string {
    const d = this.getLocalDate(dateStr);
    if (!d) return '';
    return d.toLocaleTimeString(this.currentLocale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  }

  formatMovementDateTime(dateStr?: string | null): string {
    const d = this.getLocalDate(dateStr);
    if (!d) return dateStr || '-';
    return d.toLocaleString(this.currentLocale, {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  }

  hasMetadata(meta: any): boolean {
    if (!meta || typeof meta !== 'object') return false;
    return Object.keys(meta).some((k) => meta[k] !== null && meta[k] !== undefined && meta[k] !== '');
  }

  getMovementCondition(movement?: StockMovement | null): string | null {
    if (!movement || !movement.metadata) return null;
    const cond = movement.metadata['condition'] || (movement.metadata as any)?.condition;
    return cond ? String(cond) : null;
  }

  isGoodCondition(movement?: StockMovement | null): boolean {
    const cond = this.getMovementCondition(movement);
    return cond ? cond.toLowerCase() === 'good' : false;
  }

  isAllocation(movement?: StockMovement | null): boolean {
    return (movement?.movement_type || '').toLowerCase() === 'allocation';
  }

  isSale(movement?: StockMovement | null): boolean {
    return (movement?.movement_type || '').toLowerCase() === 'sale';
  }

  isTransfer(movement?: StockMovement | null): boolean {
    if (!movement?.movement_type) return false;
    const type = movement.movement_type.toLowerCase().replace(/_/g, ' ').trim();
    return type === 'transfer in' || type === 'transfer out' || type === 'transfer' || type.includes('transfer');
  }

  getTransferNumber(movement?: StockMovement | null): string | null {
    if (!movement) return null;
    return this.getMetadataField(movement, 'transfer_number');
  }

  isReturn(movement?: StockMovement | null): boolean {
    return (movement?.movement_type || '').toLowerCase() === 'return';
  }

  getMovementOrderStatus(movement?: StockMovement | null): string | null {
    if (!movement || !movement.metadata) return null;
    const status = movement.metadata['order_status'] || (movement.metadata as any)?.order_status;
    return status ? String(status) : null;
  }

  getMovementFulfillmentStatus(movement?: StockMovement | null): string | null {
    if (!movement || !movement.metadata) return null;
    const status = movement.metadata['fulfillment_status'] || (movement.metadata as any)?.fulfillment_status;
    return status ? String(status) : null;
  }

  getMetadataField(movement: StockMovement | null | undefined, key: string): string | null {
    if (!movement || !movement.metadata) return null;
    const val = movement.metadata[key] ?? (movement.metadata as any)?.[key];
    return val != null && val !== '' ? String(val) : null;
  }

  getMetadataEntries(meta: any): Array<{ key: string; value: any }> {
    if (!meta || typeof meta !== 'object') return [];
    return Object.keys(meta)
      .filter((k) => meta[k] !== null && meta[k] !== undefined && meta[k] !== '')
      .map((key) => ({ key, value: meta[key] }));
  }

  updateDynamicStatusOptions(): void {
    const statusSet = new Set<string>();
    this.stockMovements.forEach((m) => {
      if (m.status) {
        const formatted = this.formatStatus(m.status);
        if (formatted) {
          statusSet.add(formatted);
        }
      }
    });

    const dynamicStatuses = Array.from(statusSet).sort();
    if (dynamicStatuses.length > 0) {
      this.statusOptions = ['All Statuses', ...dynamicStatuses];
    } else {
      this.statusOptions = ['All Statuses', 'Completed', 'In Transit', 'Pending'];
    }

    if (this.selectedStatus !== 'All Statuses' && !this.statusOptions.includes(this.selectedStatus)) {
      this.selectedStatus = 'All Statuses';
    }
  }

  fetchReferenceTypes(): void {
    this.referenceTypesSubscription?.unsubscribe();
    this.isLoadingReferenceTypes = true;
    this.referenceTypesSubscription = this.http.get<any>(`${this.baseUrl}/api/stock-movements/reference-types`).subscribe({
      next: (response) => {
        const payload = response?.data ?? response;
        const items = Array.isArray(payload) ? payload : (payload?.reference_types ?? payload?.data ?? response?.reference_types ?? []);
        const types: string[] = Array.isArray(items) ? items
          .map((item: any) => typeof item === 'string' ? item : (item?.reference_type ?? item?.value ?? item?.type ?? item?.name))
          .filter((value: unknown): value is string => typeof value === 'string' && value.trim().length > 0)
          .map((value: string) => value.trim().toLowerCase()) : [];
        this.referenceTypeOptions = ['All Types', ...Array.from(new Set(types)).sort()];
        this.isLoadingReferenceTypes = false;
      },
      error: (error) => {
        console.warn('Failed to load stock movement reference types:', error);
        this.isLoadingReferenceTypes = false;
      },
    });
  }

  clearFilters(): void {
    this.searchQuery = '';
    this.selectedReferenceType = 'All Types';
    this.selectedStatus = 'All Statuses';
    this.selectedStoreId = 'all';
    this.activeMovementTab = 'all';
    this.startDate = '';
    this.endDate = '';
    this.activeDatePreset = null;
    this.fetchStockMovements(1);
  }

  onPageSizeChange(): void {
    this.fetchStockMovements(1);
  }

  goToFirstPage(): void {
    if (this.currentPage > 1) {
      this.fetchStockMovements(1);
    }
  }

  goToPreviousPage(): void {
    if (this.currentPage > 1) {
      this.fetchStockMovements(this.currentPage - 1);
    }
  }

  goToNextPage(): void {
    if (this.currentPage < this.totalPages) {
      this.fetchStockMovements(this.currentPage + 1);
    }
  }

  goToLastPage(): void {
    if (this.currentPage < this.totalPages) {
      this.fetchStockMovements(this.totalPages);
    }
  }

  setPage(page: number): void {
    if (page >= 1 && page <= this.totalPages && page !== this.currentPage) {
      this.fetchStockMovements(page);
    }
  }

  viewDetail(item: StockMovement): void {
    this.selectedMovement = item;
    this.isDetailOpen = true;
    if (item.from_location_id) {
      this.fetchLocationDetails(item.from_location_id);
    }
    if (item.to_location_id) {
      this.fetchLocationDetails(item.to_location_id);
    }
    if (item.posted_by) {
      this.fetchUserDetails(item.posted_by);
    }
  }

  closeDetail(): void {
    this.isDetailOpen = false;
    this.selectedMovement = null;
  }

  getProductName(productId?: number | null): string {
    if (!productId) return '—';
    if (this.productCache[productId]?.name) {
      return this.productCache[productId].name;
    }
    if (this.selectedProductId === productId && this.productSearchTerm) {
      return this.productSearchTerm;
    }
    const productPrefix = this.translate.instant('STOCK_MOVEMENT.PRODUCT_PREFIX') || 'Product';
    return `${productPrefix} #${productId}`;
  }

  getProductSku(productId?: number | null): string {
    if (!productId) return '';
    return this.productCache[productId]?.sku || '';
  }

  getVariantName(productId?: number | null, variantId?: number | null): string {
    if (!variantId) {
      return this.translate.instant('STOCK_MOVEMENT.DRAWER.DEFAULT') || 'Default';
    }
    const variantPrefix = this.translate.instant('STOCK_MOVEMENT.DRAWER.VARIANT_PREFIX') || 'Variant';
    if (!productId) return `${variantPrefix} #${variantId}`;
    const p = this.productCache[productId];
    if (p && Array.isArray(p.variants)) {
      const v = p.variants.find((vr: any) => vr.id === variantId);
      if (v) {
        return v.variant_name || v.name || `${variantPrefix} #${variantId}`;
      }
    }
    return `${variantPrefix} #${variantId}`;
  }

  getVariantSku(productId?: number | null, variantId?: number | null): string {
    if (!variantId || !productId) return '';
    const p = this.productCache[productId];
    if (p && Array.isArray(p.variants)) {
      const v = p.variants.find((vr: any) => vr.id === variantId);
      if (v) {
        return v.variant_sku || v.sku || '';
      }
    }
    return '';
  }

  isProductLoading(productId?: number | null): boolean {
    return false;
  }

  /**
   * Fetch storage location details by ID:
   * GET /api/storage-locations/{id}
   */
  fetchLocationDetails(locationId: number): void {
    if (!locationId || this.locationCache[locationId] || this.loadingLocationIds.has(locationId)) {
      return;
    }

    this.loadingLocationIds.add(locationId);
    this.http
      .get<any>(`${this.baseUrl}/api/storage-locations/${locationId}`)
      .subscribe({
        next: (res) => {
          this.loadingLocationIds.delete(locationId);
          const loc = res?.data || res;
          const name = (loc?.name || '').trim();
          const code = (loc?.code || '').trim();

          this.locationCache[locationId] = {
            id: locationId,
            name: name || `${this.translate.instant('STOCK_MOVEMENT.DRAWER.LOCATION_PREFIX') || 'Location'} #${locationId}`,
            code: code || '',
            ...loc
          };

          // Update movement records currently loaded
          this.stockMovements.forEach((m) => {
            if (m.from_location_id === locationId) {
              m.from_location_name = name || m.from_location_name;
              m.from_location_code = code || m.from_location_code;
            }
            if (m.to_location_id === locationId) {
              m.to_location_name = name || m.to_location_name;
              m.to_location_code = code || m.to_location_code;
            }
          });

          if (this.searchQuery) {
            this.applyFilters();
          }
        },
        error: (err) => {
          this.loadingLocationIds.delete(locationId);
          console.warn(`Failed to fetch storage location #${locationId}:`, err);
          this.locationCache[locationId] = {
            id: locationId,
            name: `${this.translate.instant('STOCK_MOVEMENT.DRAWER.LOCATION_PREFIX') || 'Location'} #${locationId}`,
            code: ''
          };
        }
      });
  }

  getLocationName(locationId?: number | null): string {
    if (!locationId) return '—';
    if (this.locationCache[locationId]) {
      return this.locationCache[locationId].name;
    }
    if (!this.loadingLocationIds.has(locationId)) {
      this.fetchLocationDetails(locationId);
    }
    const locationPrefix = this.translate.instant('STOCK_MOVEMENT.DRAWER.LOCATION_PREFIX') || 'Location';
    return `${locationPrefix} #${locationId}`;
  }

  getLocationCode(locationId?: number | null): string {
    if (!locationId) return '';
    if (this.locationCache[locationId]) {
      return this.locationCache[locationId].code;
    }
    if (!this.loadingLocationIds.has(locationId)) {
      this.fetchLocationDetails(locationId);
    }
    return '';
  }

  isLocationLoading(locationId?: number | null): boolean {
    if (!locationId) return false;
    return this.loadingLocationIds.has(locationId);
  }

  /**
   * Fetch user details by ID:
   * GET /api/users/{id}
   */
  fetchUserDetails(userId: number | string): void {
    if (!userId || this.userCache[userId] || this.loadingUserIds.has(userId)) {
      return;
    }

    this.loadingUserIds.add(userId);
    this.http
      .get<any>(`${this.baseUrl}/api/users/${userId}`)
      .subscribe({
        next: (res) => {
          this.loadingUserIds.delete(userId);
          const u = res?.data || res;
          const firstName = (u?.first_name || '').trim();
          const lastName = (u?.last_name || '').trim();
          const userPrefix = this.translate.instant('STOCK_MOVEMENT.DRAWER.USER_PREFIX') || 'User';
          const fullName = [firstName, lastName].filter(Boolean).join(' ') || u?.username || `${userPrefix} #${userId}`;

          this.userCache[userId] = {
            id: userId,
            first_name: firstName,
            last_name: lastName,
            ...u
          };

          // Update movement records currently loaded
          this.stockMovements.forEach((m) => {
            if (m.posted_by === Number(userId) || String(m.posted_by) === String(userId)) {
              m.posted_by_name = fullName;
            }
          });

          if (this.searchQuery) {
            this.applyFilters();
          }
        },
        error: (err) => {
          this.loadingUserIds.delete(userId);
          console.warn(`Failed to fetch user #${userId}:`, err);
          this.userCache[userId] = {
            id: userId,
            first_name: '',
            last_name: ''
          };
        }
      });
  }

  getPostedByName(userId?: number | string | null): string {
    if (!userId) {
      return this.translate.instant('STOCK_MOVEMENT.DRAWER.SYSTEM') || 'System';
    }
    const userPrefix = this.translate.instant('STOCK_MOVEMENT.DRAWER.USER_PREFIX') || 'User';
    const cached = this.userCache[userId];
    if (cached) {
      const name = [cached.first_name, cached.last_name].filter(Boolean).join(' ');
      return name || cached.username || `${userPrefix} #${userId}`;
    }
    if (!this.loadingUserIds.has(userId)) {
      this.fetchUserDetails(userId);
    }
    return `${userPrefix} #${userId}`;
  }

  isUserLoading(userId?: number | string | null): boolean {
    if (!userId) return false;
    return this.loadingUserIds.has(userId);
  }
}
