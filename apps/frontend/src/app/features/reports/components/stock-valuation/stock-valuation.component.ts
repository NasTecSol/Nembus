import { Component, OnInit, OnDestroy, signal, computed, linkedSignal, inject, effect, untracked } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpParams, HttpHeaders } from '@angular/common/http';
import { of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { environment } from '../../../../../environments/environment';
import { AuthService } from '../../../../core/services/auth.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { CurrencyService } from '../../../../core/services/currency.service';
import * as XLSX from 'xlsx';
import {
  NgApexchartsModule,
  ApexNonAxisChartSeries,
  ApexAxisChartSeries,
  ApexXAxis,
  ApexLegend,
  ApexChart,
  ApexPlotOptions,
  ApexDataLabels,
  ApexTooltip,
  ApexGrid,
  ApexResponsive
} from 'ng-apexcharts';

export type ValuationScope = 'all_stores' | 'single_store';

export type StockHealthStatus = 'all' | 'non_low' | 'low';
export type ProductStockStatus = 'non_low' | 'low';

export type AgingBucket = 'all' | 'fresh' | 'normal' | 'slow_moving' | 'dead_stock';
export type SingleAgingBucket = 'fresh' | 'normal' | 'slow_moving' | 'dead_stock';

export interface StoreItem {
  id: number;
  name: string;
  code: string;
  store_type: string;
  city?: string;
  currency: string;
}

export interface StorageLocationItem {
  id: number;
  store_id: number;
  name: string;
  code: string;
  type: 'shelf' | 'warehouse' | 'cold_storage' | 'sales_floor' | 'quarantine' | 'bulk';
  is_active: boolean;
  capacity_description?: string;
}

export interface StoreInventoryBreakdown {
  store_id: number;
  store_name: string;
  storage_location_id?: number;
  storage_location_name: string;
  storage_location_code: string;
  quantity_on_hand: number;
  quantity_available: number;
  quantity_allocated: number;
  reorder_level?: number;
  cost_valuation: number;
}

export interface ValuationProduct {
  id: number;
  product_id: number;
  sku: string;
  barcode: string;
  name: string;
  category: string;
  brand: string;
  uom: string;
  store_id: number;
  store_name: string;
  storage_location_id: number;
  storage_location_name: string;
  storage_location_code: string;
  storage_location_type: string;
  quantity_on_hand: number;
  available_stock: number;
  quantity_available: number;
  reorder_level: number;
  unit_cost: number;
  retail_price: number;
  currency: string;
  last_received_date: string;
  expiry_date?: string;
  is_low_stock: boolean;
  store_breakdowns?: StoreInventoryBreakdown[];
}

export interface EvaluatedValuationProduct extends ValuationProduct {
  effective_unit_cost: number;
  total_cost_valuation: number;
  total_retail_valuation: number;
  potential_gross_profit: number;
  gross_margin_percent: number;
  status: ProductStockStatus;
  aging_bucket: SingleAgingBucket;
  aging_days: number;
}

export interface StoreValuationCard {
  store_id: number;
  store_name: string;
  store_code: string;
  store_type: string;
  city: string;
  currency: string;
  storage_location_count: number;
  total_skus: number;
  total_units: number;
  cost_valuation: number;
  retail_valuation: number;
  unrealized_profit: number;
  margin_percent: number;
  valuation_share_percent: number;
}



export interface InventoryStoreTotals {
  product_count: number;
  store_id: number;
  store_name: string;
  total_available_units: number;
  total_cost_value: number;
  total_sale_value: number;
  total_units: number;
  units_missing_cost_price: number;
  units_missing_sale_price: number;
}

/** Response of GET /api/inventory-stock/totals */
export interface InventoryTotals {
  currency_code: string;
  product_count: number;
  store_count: number;
  stores: InventoryStoreTotals[];
  total_available_units: number;
  total_cost_value: number;
  total_sale_value: number;
  total_units: number;
  units_missing_cost_price: number;
  units_missing_sale_price: number;
}

@Component({
  selector: 'app-stock-valuation',
  imports: [DecimalPipe, NgApexchartsModule],
  templateUrl: './stock-valuation.component.html',
  styleUrl: './stock-valuation.component.scss'
})
export class StockValuationComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly toastyService = inject(ToastyService);
  private readonly apiUrl = environment.baseUrl;
  protected readonly Math = Math;

  private searchDebounceTimer?: ReturnType<typeof setTimeout>;

  // ── Reactive State Signals ───────────────────────────────────────────
  readonly scopeMode = signal<ValuationScope>('all_stores');
  readonly selectedStoreId = signal<number | 'all'>('all');
  readonly searchQuery = signal<string>('');
  readonly isSearchLoading = signal<boolean>(false);
  readonly selectedCategory = signal<string>('all');
  readonly stockStatusFilter = signal<StockHealthStatus>('all');
  readonly activeAgingFilter = signal<AgingBucket>('all');
  readonly showCharts = signal<boolean>(true);
  readonly pageSize = signal<number>(25);
  readonly pageSizeOptions: number[] = [10, 25, 50, 100, 200];
  readonly currentPage = signal<number>(1);
  readonly totalProductsCount = signal<number>(0);
  readonly isPageLoading = signal<boolean>(false);
  readonly isLoading = signal<boolean>(false);
  readonly isTotalsLoading = signal<boolean>(false);
  // Backend totals (GET /api/inventory-stock/totals) for the active scope
  readonly scopeTotals = signal<InventoryTotals | null>(null);
  // Preserved store-level totals when drilling into individual storage locations
  readonly storeLevelTotals = signal<InventoryTotals | null>(null);
  readonly activeDetailItem = signal<EvaluatedValuationProduct | null>(null);

  // Raw fetched datasets
  readonly stores = signal<StoreItem[]>([]);
  readonly storageLocations = signal<StorageLocationItem[]>([]);
  readonly rawProducts = signal<ValuationProduct[]>([]);

  // ── Linked Signals (Self-resetting on dependency change) ────────────
  // When selected store changes, location selection resets to 'all'
  readonly selectedStorageLocationId = linkedSignal<number | 'all'>(() => {
    this.selectedStoreId();
    return 'all';
  });

  // ── Computed Values ──────────────────────────────────────────────────
  readonly currentStore = computed<StoreItem | null>(() => {
    const storeId = this.selectedStoreId();
    if (storeId === 'all') return null;
    return this.stores().find((s) => s.id === storeId) || null;
  });

  readonly currentStorageLocation = computed<StorageLocationItem | null>(() => {
    const locId = this.selectedStorageLocationId();
    if (locId === 'all') return null;
    return this.storageLocations().find((l) => l.id === locId) || null;
  });

  readonly activeLocationsForCurrentStore = computed<StorageLocationItem[]>(() => {
    const storeId = this.selectedStoreId();
    if (storeId === 'all') return this.storageLocations();
    return this.storageLocations().filter((loc) => loc.store_id === storeId);
  });

  readonly categoryIdByName = new Map<string, number>();
  readonly categoryList = signal<string[]>([]);

  readonly categories = computed<string[]>(() => {
    const set = new Set<string>(this.categoryList());
    for (const p of this.rawProducts()) {
      if (p.category) {
        set.add(p.category);
      }
    }
    return Array.from(set).sort();
  });

  // Dynamically evaluate each product according to unit cost and aging
  readonly evaluatedAllProducts = computed<EvaluatedValuationProduct[]>(() => {
    return this.rawProducts().map((prod) => {
      const unitCost = prod.unit_cost;

      const totalCostValuation = Math.max(0, prod.quantity_on_hand * unitCost);
      const totalRetailValuation = Math.max(0, prod.quantity_on_hand * prod.retail_price);
      const potentialGrossProfit = totalRetailValuation - totalCostValuation;
      const grossMarginPercent =
        totalRetailValuation > 0
          ? (potentialGrossProfit / totalRetailValuation) * 100
          : 0;

      const status: ProductStockStatus = prod.is_low_stock ? 'low' : 'non_low';

      // Aging classification
      let aging_days = 15;
      if (prod.last_received_date) {
        const receivedTime = new Date(prod.last_received_date).getTime();
        if (!isNaN(receivedTime)) {
          aging_days = Math.max(0, Math.floor((Date.now() - receivedTime) / (1000 * 60 * 60 * 24)));
        }
      }

      let aging_bucket: SingleAgingBucket = 'fresh';
      if (aging_days <= 30) {
        aging_bucket = 'fresh';
      } else if (aging_days <= 60) {
        aging_bucket = 'normal';
      } else if (aging_days <= 180) {
        aging_bucket = 'slow_moving';
      } else {
        aging_bucket = 'dead_stock';
      }

      return {
        ...prod,
        effective_unit_cost: unitCost,
        total_cost_valuation: totalCostValuation,
        total_retail_valuation: totalRetailValuation,
        potential_gross_profit: potentialGrossProfit,
        gross_margin_percent: grossMarginPercent,
        status,
        aging_bucket,
        aging_days
      };
    });
  });

  // Products scoped strictly by All Stores, One Store (all locations), or One Specific Storage Location
  readonly scopedProducts = computed<EvaluatedValuationProduct[]>(() => {
    const scope = this.scopeMode();
    const storeId = this.selectedStoreId();
    const locationId = this.selectedStorageLocationId();
    const all = this.evaluatedAllProducts();

    // Level 1: All Stores (Consolidated)
    if (scope === 'all_stores' || storeId === 'all') {
      return all;
    }

    // Level 2: One Store with All Locations
    if (locationId === 'all') {
      return all.filter((p) => p.store_id === storeId);
    }

    // Level 3: One Specific Storage Location
    return all.filter((p) => p.store_id === storeId && p.storage_location_id === locationId);
  });

  // Filter products based on Scope, Store, Storage Location, Status, Category, Aging, and Search
  readonly filteredProducts = computed<EvaluatedValuationProduct[]>(() => {
    let items = this.scopedProducts();
    const query = this.searchQuery().trim().toLowerCase();
    const category = this.selectedCategory();
    const statusFilter = this.stockStatusFilter();
    const agingFilter = this.activeAgingFilter();

    // Category Filter
    if (category !== 'all') {
      items = items.filter((p) => p.category === category);
    }

    // Stock Status Filter
    if (statusFilter !== 'all') {
      items = items.filter((p) => p.status === statusFilter);
    }

    // Aging Bucket Filter
    if (agingFilter !== 'all') {
      items = items.filter((p) => p.aging_bucket === agingFilter);
    }

    // Search Query
    if (query) {
      items = items.filter((p) =>
        p.name.toLowerCase().includes(query) ||
        p.sku.toLowerCase().includes(query) ||
        p.barcode.toLowerCase().includes(query) ||
        p.store_name.toLowerCase().includes(query) ||
        p.storage_location_name.toLowerCase().includes(query) ||
        p.category.toLowerCase().includes(query)
      );
    }

    // Default order by highest capital valuation
    return [...items].sort((a, b) => b.total_cost_valuation - a.total_cost_valuation);
  });

  // Paginated View
  readonly paginatedProducts = computed<EvaluatedValuationProduct[]>(() => {
    const items = this.filteredProducts();
    // If server-side paginated and current items are already the page slice
    if (this.totalProductsCount() > items.length && items.length <= this.pageSize()) {
      return items;
    }
    const page = this.currentPage();
    const size = this.pageSize();
    const start = (page - 1) * size;
    return items.slice(start, start + size);
  });

  readonly totalPages = computed<number>(() => {
    const total = this.totalProductsCount() > 0 ? this.totalProductsCount() : this.filteredProducts().length;
    return Math.max(1, Math.ceil(total / this.pageSize()));
  });

  readonly canGoPrev = computed<boolean>(() => this.currentPage() > 1);
  readonly canGoNext = computed<boolean>(() => this.currentPage() < this.totalPages());

  readonly visiblePageTokens = computed<(number | string)[]>(() => {
    const total = this.totalPages();
    const current = this.currentPage();
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const tokens: (number | string)[] = [1];
    if (current > 3) {
      tokens.push('...');
    }
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);
    for (let p = start; p <= end; p++) {
      tokens.push(p);
    }
    if (current < total - 2) {
      tokens.push('...');
    }
    tokens.push(total);
    return tokens;
  });

  // KPI Metrics Summary. Valuation and unit figures come from GET /api/inventory-stock/totals
  // (store_id / storage_location_id scoped); only health counters are derived from loaded items.
  readonly kpiSummary = computed(() => {
    const totals = this.scopeTotals();
    const items = this.scopedProducts();
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let deadStockValuation = 0;
    let deadStockCount = 0;
    let nearExpiryValuation = 0;
    let nearExpiryCount = 0;

    for (const item of items) {
      if (item.quantity_on_hand <= 0) outOfStockCount++;
      if (item.status === 'low') lowStockCount++;

      if (item.aging_bucket === 'dead_stock') {
        deadStockValuation += item.total_cost_valuation;
        deadStockCount++;
      }

      if (item.expiry_date) {
        const expiryTime = new Date(item.expiry_date).getTime();
        if (!isNaN(expiryTime)) {
          const daysToExpiry = Math.floor((expiryTime - Date.now()) / (1000 * 60 * 60 * 24));
          if (daysToExpiry >= 0 && daysToExpiry <= 30) {
            nearExpiryValuation += item.total_cost_valuation;
            nearExpiryCount++;
          }
        }
      }
    }

    const totalCostValuation = Number(totals?.total_cost_value) || 0;
    const totalRetailValuation = Number(totals?.total_sale_value) || 0;
    const potentialGrossProfit = totalRetailValuation - totalCostValuation;
    const averageMarginPercent =
      totalRetailValuation > 0
        ? (potentialGrossProfit / totalRetailValuation) * 100
        : 0;

    return {
      totalCostValuation,
      totalRetailValuation,
      potentialGrossProfit,
      averageMarginPercent,
      totalUnits: Number(totals?.total_units) || 0,
      availableUnits: Number(totals?.total_available_units) || 0,
      totalSkus: Number(totals?.product_count) || 0,
      unitsMissingCostPrice: Number(totals?.units_missing_cost_price) || 0,
      unitsMissingSalePrice: Number(totals?.units_missing_sale_price) || 0,
      lowStockCount,
      outOfStockCount,
      deadStockValuation,
      deadStockCount,
      nearExpiryValuation,
      nearExpiryCount
    };
  });

  // ── ApexCharts Visual Analytics Configurations ───────────────────────
  readonly storeDonutChartOptions: {
    chart: ApexChart;
    colors: string[];
    legend: ApexLegend;
    dataLabels: ApexDataLabels;
    plotOptions: ApexPlotOptions;
    tooltip: ApexTooltip;
    responsive: ApexResponsive[];
  } = {
    chart: {
      type: 'donut',
      height: 280,
      fontFamily: 'inherit',
      toolbar: { show: false }
    },
    colors: ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'],
    legend: {
      position: 'right',
      horizontalAlign: 'center',
      fontSize: '12px',
      itemMargin: {
        horizontal: 4,
        vertical: 3
      }
    },
    dataLabels: {
      enabled: false
    },
    plotOptions: {
      pie: {
        donut: {
          size: '68%',
          labels: {
            show: true,
            total: {
              show: true,
              label: 'Total Cost',
              fontSize: '11px',
              fontWeight: '600',
              color: '#64748b',
              formatter: () => {
                const total = this.kpiSummary().totalCostValuation;
                return 'SAR ' + (total >= 1000 ? (total / 1000).toFixed(1) + 'k' : total.toFixed(0));
              }
            }
          }
        }
      }
    },
    tooltip: {
      y: {
        formatter: (val: number) => 'SAR ' + (val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      }
    },
    responsive: [
      {
        breakpoint: 640,
        options: {
          chart: {
            height: 300
          },
          legend: {
            position: 'bottom',
            horizontalAlign: 'center'
          }
        }
      }
    ]
  };

  readonly storeChartSeries = computed<ApexNonAxisChartSeries>(() => {
    if (this.scopeMode() === 'all_stores' || this.selectedStorageLocationId() === 'all') {
      const vals = this.storeBreakdowns().map((s) => Math.round(s.cost_valuation));
      return vals.length > 0 ? vals : [1];
    } else {
      const locCost = Math.round(Number(this.scopeTotals()?.total_cost_value) || 0);
      const storeCost = Math.round(Number(this.storeLevelTotals()?.total_cost_value) || locCost);
      const remainder = Math.max(0, storeCost - locCost);
      if (locCost > 0 || remainder > 0) {
        return [locCost, remainder];
      }
      return [1];
    }
  });

  readonly storeChartLabels = computed<string[]>(() => {
    if (this.scopeMode() === 'all_stores' || this.selectedStorageLocationId() === 'all') {
      return this.storeBreakdowns().map((s) => s.store_name);
    } else {
      const locName = this.currentStorageLocation()?.name || 'Selected Location';
      return [locName, 'Other Store Locations'];
    }
  });

  // Category Bar Chart Config
  readonly categoryBarChartOptions: {
    chart: ApexChart;
    colors: string[];
    plotOptions: ApexPlotOptions;
    dataLabels: ApexDataLabels;
    grid: ApexGrid;
    tooltip: ApexTooltip;
  } = {
    chart: {
      type: 'bar',
      height: 260,
      fontFamily: 'inherit',
      toolbar: { show: false }
    },
    colors: ['#0ea5e9'],
    plotOptions: {
      bar: {
        borderRadius: 4,
        horizontal: true,
        barHeight: '55%'
      }
    },
    dataLabels: {
      enabled: false
    },
    grid: {
      borderColor: '#f1f5f9',
      strokeDashArray: 3
    },
    tooltip: {
      y: {
        formatter: (val: number) => 'SAR ' + (val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      }
    }
  };

  readonly categoryValuationSummary = computed(() => {
    const map = new Map<string, number>();
    for (const p of this.filteredProducts()) {
      const cat = p.category || 'Uncategorized';
      map.set(cat, (map.get(cat) || 0) + p.total_cost_valuation);
    }
    const list = Array.from(map.entries())
      .map(([category, value]) => ({ category, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 7);

    return list.length > 0 ? list : [{ category: 'No Data', value: 0 }];
  });

  readonly categoryChartSeries = computed<ApexAxisChartSeries>(() => {
    const list = this.categoryValuationSummary();
    return [
      {
        name: 'Cost Valuation (SAR)',
        data: list.map((c) => Math.round(c.value))
      }
    ];
  });

  readonly categoryChartXAxis = computed<ApexXAxis>(() => {
    const list = this.categoryValuationSummary();
    return {
      categories: list.map((c) => c.category),
      labels: {
        style: { fontSize: '11px', colors: '#64748b' }
      }
    };
  });

  // Store Breakdown Cards (For All Stores scope) from totals.stores
  readonly storeBreakdowns = computed<StoreValuationCard[]>(() => {
    const totals = this.scopeTotals();
    if (!totals || !Array.isArray(totals.stores)) return [];
    const totalCompanyCost = Number(totals.total_cost_value) || 0;

    return this.stores().map((store) => {
      const t = totals.stores.find((x) => Number(x.store_id) === Number(store.id));
      const costValuation = Number(t?.total_cost_value) || 0;
      const retailValuation = Number(t?.total_sale_value) || 0;
      const unrealizedProfit = retailValuation - costValuation;

      return {
        store_id: store.id,
        store_name: store.name,
        store_code: store.code,
        store_type: store.store_type,
        city: store.city || 'Central',
        currency: store.currency,
        storage_location_count: this.storageLocations().filter((l) => l.store_id === store.id).length,
        total_skus: Number(t?.product_count) || 0,
        total_units: Number(t?.total_units) || 0,
        cost_valuation: costValuation,
        retail_valuation: retailValuation,
        unrealized_profit: unrealizedProfit,
        margin_percent: retailValuation > 0 ? (unrealizedProfit / retailValuation) * 100 : 0,
        valuation_share_percent: totalCompanyCost > 0 ? (costValuation / totalCompanyCost) * 100 : 0
      };
    });
  });



  constructor() {
    // Scope totals: re-fetch exactly once when scope, store, or location selection changes
    effect(() => {
      const scope = this.scopeMode();
      const storeId = this.selectedStoreId();
      const locationId = this.selectedStorageLocationId();
      const hasStores = this.stores().length > 0;
      if (!hasStores) return;
      untracked(() => this.fetchScopeTotals(scope, storeId, locationId));
    });
  }

  // ── Lifecycle ────────────────────────────────────────────────────────
  ngOnInit(): void {
    this.loadInitialData();
  }

  ngOnDestroy(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
    }
  }

  // ── Actions & Handlers ───────────────────────────────────────────────
  setScope(scope: ValuationScope): void {
    this.scopeMode.set(scope);
    if (scope === 'all_stores') {
      this.selectedStoreId.set('all');
    } else {
      // If switching to single store and no store selected, pick first store
      if (this.selectedStoreId() === 'all' && this.stores().length > 0) {
        this.selectedStoreId.set(this.stores()[0].id);
      }
    }
    this.currentPage.set(1);
    this.fetchProductsInventory();
  }

  drillIntoStore(storeId: number): void {
    this.selectedStoreId.set(storeId);
    this.scopeMode.set('single_store');
    this.selectedStorageLocationId.set('all');
    this.currentPage.set(1);
    this.fetchProductsInventory();
  }

  selectStore(event: Event): void {
    const target = event.target as HTMLSelectElement;
    const value = target.value;
    if (value === 'all') {
      this.selectedStoreId.set('all');
      this.scopeMode.set('all_stores');
    } else {
      this.selectedStoreId.set(parseInt(value, 10));
      this.scopeMode.set('single_store');
    }
    this.currentPage.set(1);
    this.fetchProductsInventory();
  }

  selectStorageLocation(locationId: number | 'all'): void {
    this.selectedStorageLocationId.set(locationId);
    this.currentPage.set(1);
    this.fetchProductsInventory();
  }

  onSearchChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = input.value;
    this.searchQuery.set(value);

    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
    }

    if (value.trim() === '') {
      this.currentPage.set(1);
      this.fetchProductsInventory();
      return;
    }

    // Debounce live catalog search (350ms) against GET /api/products/master-catalog/search
    this.searchDebounceTimer = setTimeout(() => {
      this.currentPage.set(1);
      this.fetchProductsInventory();
    }, 350);
  }

  triggerSearch(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
    }
    this.currentPage.set(1);
    this.fetchProductsInventory();
  }

  clearSearch(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
    }
    this.searchQuery.set('');
    this.currentPage.set(1);
    this.fetchProductsInventory();
  }

  onCategoryChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.selectedCategory.set(select.value);
    this.currentPage.set(1);
    this.fetchProductsInventory();
  }

  setStatusFilter(status: StockHealthStatus): void {
    this.stockStatusFilter.set(status);
    this.currentPage.set(1);
    this.fetchProductsInventory();
  }

  onPageSizeChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const size = parseInt(select.value, 10);
    if (!isNaN(size) && size > 0) {
      this.pageSize.set(size);
      this.currentPage.set(1);
      this.fetchProductsInventory();
    }
  }

  goToPage(page: number): void {
    if (page >= 1 && page <= this.totalPages() && page !== this.currentPage()) {
      this.currentPage.set(page);
      this.fetchProductsInventory();
    }
  }

  goToPreviousPage(): void {
    if (this.canGoPrev()) {
      this.goToPage(this.currentPage() - 1);
    }
  }

  goToNextPage(): void {
    if (this.canGoNext()) {
      this.goToPage(this.currentPage() + 1);
    }
  }

  jumpToPage(target: string | number): void {
    const page = typeof target === 'number' ? target : parseInt(target, 10);
    if (!isNaN(page) && page >= 1 && page <= this.totalPages()) {
      this.goToPage(page);
    }
  }

  setAgingFilter(bucket: AgingBucket): void {
    this.activeAgingFilter.set(bucket);
  }

  toggleCharts(): void {
    this.showCharts.update((v) => !v);
  }

  openItemModal(item: EvaluatedValuationProduct): void {
    this.activeDetailItem.set(item);
  }

  closeItemModal(): void {
    this.activeDetailItem.set(null);
  }

  // ── Data Loading & API Integration ───────────────────────────────────
  loadInitialData(): void {
    this.isLoading.set(true);

    // Attempt to fetch categories
    this.http.get<any>(`${this.apiUrl}/api/pos/categories`).subscribe({
      next: (res) => {
        let list: any[] = [];
        if (res?.data && Array.isArray(res.data)) list = res.data;
        else if (Array.isArray(res)) list = res;
        else if (res?.categories && Array.isArray(res.categories)) list = res.categories;

        list.forEach((cat) => {
          const name = (cat.category_name || cat.name || '').trim();
          const id = Number(cat.category_id ?? cat.id);
          if (name && Number.isFinite(id) && id > 0) {
            this.categoryIdByName.set(name, id);
          }
        });
        const currentOptions = Array.from(this.categoryIdByName.keys()).sort();
        if (currentOptions.length > 0) {
          this.categoryList.set(currentOptions);
        }
      },
      error: () => {}
    });

    // Attempt to fetch stores from API
    this.http.get<any>(`${this.apiUrl}/api/stores`).subscribe({
      next: (res) => {
        const storeData = res?.data || res;
        if (Array.isArray(storeData) && storeData.length > 0) {
          const mappedStores: StoreItem[] = storeData.map((s: any) => ({
            id: s.id,
            name: s.name || `Store #${s.id}`,
            code: s.code || `STR-${s.id}`,
            store_type: s.store_type || 'Retail Branch',
            city: s.city || s.address?.city || 'Riyadh',
            currency: s.currency_code || s.currency || 'SAR'
          }));
          this.stores.set(mappedStores);
          this.fetchStorageLocationsAndProducts(mappedStores);
        } else {
          this.stores.set([]);
          this.isLoading.set(false);
        }
      },
      error: () => {
        this.stores.set([]);
        this.isLoading.set(false);
      }
    });
  }

  private fetchStorageLocationsAndProducts(storesList: StoreItem[]): void {
    // Fetch storage locations
    this.http.get<any>(`${this.apiUrl}/api/storage-locations`).subscribe({
      next: (res) => {
        const locData = res?.data || res;
        if (Array.isArray(locData) && locData.length > 0) {
          const mappedLocs: StorageLocationItem[] = locData.map((l: any) => ({
            id: l.id,
            store_id: l.store_id,
            name: l.name || `Location ${l.id}`,
            code: l.code || `LOC-${l.id}`,
            type: l.type || 'shelf',
            is_active: l.is_active ?? true,
            capacity_description: l.description || 'Standard Storage'
          }));
          this.storageLocations.set(mappedLocs);
        } else {
          this.storageLocations.set([]);
        }
        this.fetchProductsInventory(storesList);
      },
      error: () => {
        this.storageLocations.set([]);
        this.fetchProductsInventory(storesList);
      }
    });
  }

  fetchProductsInventory(storesList: StoreItem[] = this.stores()): void {
    const storesToUse = storesList && storesList.length > 0 ? storesList : this.stores();
    this.isPageLoading.set(true);

    const orgId = this.authService.getOrganizationId();
    const limit = this.pageSize();
    const page = this.currentPage();
    const offset = (page - 1) * limit;
    const tenantId = localStorage.getItem('last_cloned_tenant') || localStorage.getItem('tenantId') || 'qitaf';

    const query = this.searchQuery().trim();
    const isSearching = query.length > 0;
    if (isSearching) {
      this.isSearchLoading.set(true);
    } else {
      this.isSearchLoading.set(false);
    }

    // When query is entered, call GET /api/products/master-catalog/search, else GET /api/products/master-catalog/stock
    const endpoint = isSearching
      ? `${this.apiUrl}/api/products/master-catalog/search`
      : `${this.apiUrl}/api/products/master-catalog/stock`;

    let params = new HttpParams()
      .set('organization_id', String(orgId && orgId > 0 ? orgId : 1))
      .set('limit', String(limit))
      .set('offset', String(offset));

    const scope = this.scopeMode();
    const storeId = this.selectedStoreId();

    if (isSearching) {
      // Endpoint parameters for GET /api/products/master-catalog/search
      params = params
        .set('q', query)
        .set('query', query)
        .set('search', query)
        .set('search_term', query);
    } else {
      params = params.set('low_stock_threshold', '20');

      // 1. Stock Status Filter (1:1 with backend: 'all' | 'non_low' | 'low')
      const status = this.stockStatusFilter();
      params = params.set('stock_status', status);

      // 2. Store Scope Filter
      if (scope === 'single_store' && storeId !== 'all') {
        params = params.set('store_id', String(storeId));

        // 3. Storage Location Scope Filter
        const locId = this.selectedStorageLocationId();
        if (locId !== 'all') {
          params = params.set('storage_location_id', String(locId));
        }
      }

      // 4. Category Filter
      const category = this.selectedCategory();
      if (category !== 'all') {
        const categoryId = this.categoryIdByName.get(category);
        if (categoryId && categoryId > 0) {
          params = params.set('category_id', String(categoryId));
        }
      }
    }

    const headers = new HttpHeaders({
      'x-tenant-id': tenantId
    });

    this.http.get<any>(endpoint, { params, headers }).subscribe({
      next: (res) => {
        this.isSearchLoading.set(false);
        const total = this.extractTotal(res);
        if (total && total > 0) {
          this.totalProductsCount.set(total);
        } else if (isSearching) {
          const items = this.extractCatalogItems(res);
          this.totalProductsCount.set(items.length);
        }

        const catalogItems = this.extractCatalogItems(res);

        if (catalogItems.length > 0) {
          const locs = this.storageLocations();
          const mappedProducts: ValuationProduct[] = [];
          let itemCounter = offset + 1;

          catalogItems.forEach((p: any, idx: number) => {
            const { unitCost, retailPrice } = this.extractPricing(p);

            const sku = this.extractString(p.sku || p.code || p.product_code, `SKU-${1000 + idx}`);
            const barcode = this.extractBarcode(p, sku);
            const name = this.extractString(p.name || p.product_name, `Product Item ${idx + 1}`);
            const catName = this.extractString(p.category_name || p.categoryName || p.category, 'Uncategorized');
            const brand = this.extractString(p.brand_name || p.brandName || p.brand, 'Standard Brand');
            const uom = this.extractString(p.base_uom_name || p.uom_name || p.uom, 'PCS');
            const lastReceived = this.extractString(p.last_received_date || p.created_at, new Date(Date.now() - (idx * 86400000 * 2)).toISOString().split('T')[0]);

            // Save category ID mapping
            if (p.category_id && catName && catName !== 'Uncategorized') {
              this.categoryIdByName.set(catName, Number(p.category_id));
            }

            const invArray = Array.isArray(p.inventory) ? p.inventory : [];

            if (scope === 'all_stores') {
              // ── Option A: Consolidated Product Row with Store Inventory Breakdowns ──
              const totalQty = Math.max(
                0,
                parseFloat(String(p.quantity_on_hand ?? (invArray.length > 0 ? invArray.reduce((sum: number, i: any) => sum + parseFloat(String(i.quantity_on_hand ?? 0)), 0) : p.available_stock) ?? 0))
              );
              const totalAvailable = Math.max(
                0,
                parseFloat(String(p.available_stock ?? (invArray.length > 0 ? invArray.reduce((sum: number, i: any) => sum + parseFloat(String(i.quantity_available ?? i.quantity_on_hand ?? 0)), 0) : totalQty)))
              );

              // Map each store inventory line into breakdown
              const storeBreakdowns: StoreInventoryBreakdown[] = invArray.map((inv: any) => {
                const store = storesToUse.find((s) => s.id === (inv.store_id || inv.storeId)) || {
                  id: inv.store_id || 1,
                  name: `Store #${inv.store_id || 1}`,
                  code: `STR-${inv.store_id || 1}`,
                  store_type: 'Store',
                  currency: 'SAR'
                };
                const qoh = Math.max(0, parseFloat(String(inv.quantity_on_hand ?? 0)));
                const qAvail = Math.max(0, parseFloat(String(inv.quantity_available ?? qoh)));
                const qAlloc = Math.max(0, parseFloat(String(inv.quantity_allocated ?? 0)));
                const reorder = inv.reorder_level !== null && inv.reorder_level !== undefined
                  ? parseFloat(String(inv.reorder_level))
                  : undefined;
                const locName = inv.storage_location_name || 'General Storage';
                const locCode = inv.storage_location_code || 'GEN-01';

                return {
                  store_id: store.id,
                  store_name: store.name,
                  storage_location_id: inv.storage_location_id,
                  storage_location_name: locName,
                  storage_location_code: locCode,
                  quantity_on_hand: qoh,
                  quantity_available: qAvail,
                  quantity_allocated: qAlloc,
                  reorder_level: reorder,
                  cost_valuation: Number((qoh * unitCost).toFixed(2))
                };
              });

              // Reorder level for product
              const defaultReorder = invArray.length > 0 && invArray[0].reorder_level !== undefined && invArray[0].reorder_level !== null
                ? parseFloat(String(invArray[0].reorder_level))
                : (parseFloat(String(p.reorder_level || 20)) || 20);
              const isLowStock = p.is_low_stock !== undefined ? Boolean(p.is_low_stock) : (totalQty < 20);

              mappedProducts.push({
                id: itemCounter++,
                product_id: p.id || p.product_id || idx + 1,
                sku,
                barcode,
                name,
                category: catName,
                brand,
                uom,
                store_id: 0,
                store_name: 'All Stores (Consolidated)',
                storage_location_id: 0,
                storage_location_name: `${storeBreakdowns.length} Stores Tracked`,
                storage_location_code: 'ALL-LOC',
                storage_location_type: 'bulk',
                quantity_on_hand: totalQty,
                available_stock: totalAvailable,
                quantity_available: totalAvailable,
                reorder_level: defaultReorder,
                unit_cost: unitCost,
                retail_price: retailPrice,
                currency: 'SAR',
                last_received_date: lastReceived,
                is_low_stock: isLowStock,
                store_breakdowns: storeBreakdowns
              });
            } else {
              // ── Single Store Scope ──
              const currentStoreObj = storesToUse.find((s) => s.id === storeId) || storesToUse[0];
              const matchingInvs = invArray.filter((inv: any) => !storeId || storeId === 'all' || inv.store_id === storeId);
              const targetInvs = matchingInvs.length > 0 ? matchingInvs : invArray;

              if (targetInvs.length > 0) {
                targetInvs.forEach((inv: any) => {
                  const locId = inv.storage_location_id;
                  const locName = inv.storage_location_name || 'Main Storage';
                  const locCode = inv.storage_location_code || 'LOC-01';
                  const qty = Math.max(0, parseFloat(String(inv.quantity_on_hand ?? inv.quantity_available ?? 0)));
                  const avail = inv.quantity_available !== null && inv.quantity_available !== undefined
                    ? Math.max(0, parseFloat(String(inv.quantity_available)))
                    : (p.available_stock !== null && p.available_stock !== undefined ? Math.max(0, parseFloat(String(p.available_stock))) : qty);
                  const reorderLevel = inv.reorder_level !== null && inv.reorder_level !== undefined
                    ? parseFloat(String(inv.reorder_level))
                    : (parseFloat(String(p.reorder_level || 20)) || 20);
                  const isLowStock = p.is_low_stock !== undefined ? Boolean(p.is_low_stock) : (qty < reorderLevel);

                  mappedProducts.push({
                    id: itemCounter++,
                    product_id: p.id || p.product_id || idx + 1,
                    sku,
                    barcode,
                    name,
                    category: catName,
                    brand,
                    uom,
                    store_id: currentStoreObj?.id || inv.store_id || 1,
                    store_name: currentStoreObj?.name || 'Selected Store',
                    storage_location_id: locId || 1,
                    storage_location_name: locName,
                    storage_location_code: locCode,
                    storage_location_type: 'shelf',
                    quantity_on_hand: qty,
                    available_stock: avail,
                    quantity_available: avail,
                    reorder_level: reorderLevel,
                    unit_cost: unitCost,
                    retail_price: retailPrice,
                    currency: currentStoreObj?.currency || 'SAR',
                    last_received_date: lastReceived,
                    is_low_stock: isLowStock
                  });
                });
              } else {
                const qty = Math.max(0, parseFloat(String(p.quantity_on_hand ?? p.available_stock ?? 0)));
                const avail = p.available_stock !== null && p.available_stock !== undefined
                  ? Math.max(0, parseFloat(String(p.available_stock)))
                  : (p.quantity_available !== null && p.quantity_available !== undefined ? Math.max(0, parseFloat(String(p.quantity_available))) : qty);
                const reorderLevel = parseFloat(String(p.reorder_level || 20)) || 20;
                const isLowStock = p.is_low_stock !== undefined ? Boolean(p.is_low_stock) : (qty < reorderLevel);

                mappedProducts.push({
                  id: itemCounter++,
                  product_id: p.id || p.product_id || idx + 1,
                  sku,
                  barcode,
                  name,
                  category: catName,
                  brand,
                  uom,
                  store_id: currentStoreObj?.id || 1,
                  store_name: currentStoreObj?.name || 'Selected Store',
                  storage_location_id: 1,
                  storage_location_name: 'Main Storage',
                  storage_location_code: 'LOC-01',
                  storage_location_type: 'shelf',
                  quantity_on_hand: qty,
                  available_stock: avail,
                  quantity_available: avail,
                  reorder_level: reorderLevel,
                  unit_cost: unitCost,
                  retail_price: retailPrice,
                  currency: currentStoreObj?.currency || 'SAR',
                  last_received_date: lastReceived,
                  is_low_stock: isLowStock
                });
              }
            }
          });

          this.rawProducts.set(mappedProducts);
          this.isPageLoading.set(false);
          this.isLoading.set(false);
        } else {
          // If empty result for search or filter
          this.rawProducts.set([]);
          if (isSearching) {
            this.totalProductsCount.set(0);
          }
          this.isPageLoading.set(false);
          this.isLoading.set(false);
        }
      },
      error: (err) => {
        this.isSearchLoading.set(false);
        console.warn(`GET ${endpoint} returned error:`, err);
        this.rawProducts.set([]);
        if (isSearching) {
          this.totalProductsCount.set(0);
        }
        this.isPageLoading.set(false);
        this.isLoading.set(false);
      }
    });
  }

  protected extractTotal(response: any): number | null {
    if (!response) return null;
    const candidates = [
      response.total,
      response.total_count,
      response.count,
      response.total_products,
      response.totalProducts,
      response.meta?.total,
      response.meta?.total_count,
      response.meta?.count,
      response.pagination?.total,
      response.pagination?.total_count,
      response.pagination?.count,
      response.data?.total_count,
      response.data?.total,
      response.data?.count,
      response.data?.meta?.total,
      response.data?.pagination?.total,
    ];

    for (const c of candidates) {
      const n = Number(c);
      if (Number.isFinite(n) && n > 0) {
        return n;
      }
    }
    return null;
  }

  protected extractCatalogItems(res: any): any[] {
    if (!res) return [];
    if (res?.data) {
      if (Array.isArray(res.data)) return res.data;
      if (Array.isArray(res.data.data)) return res.data.data;
      if (Array.isArray(res.data.products)) return res.data.products;
      if (Array.isArray(res.data.items)) return res.data.items;
    }
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.products)) return res.products;
    if (Array.isArray(res?.items)) return res.items;
    return [];
  }

  // ── Inventory Totals API (GET /api/inventory-stock/totals) ────────────
  private requestTotals(storeId: number, locationId: number) {
    const orgId = this.authService.getOrganizationId();
    const tenantId = localStorage.getItem('last_cloned_tenant') || localStorage.getItem('tenantId') || 'qitaf';

    let params = new HttpParams()
      .set('organization_id', String(orgId && orgId > 0 ? orgId : 1));
    if (Number.isFinite(storeId) && storeId > 0) {
      params = params.set('store_id', String(storeId));
      if (Number.isFinite(locationId) && locationId > 0) {
        params = params.set('storage_location_id', String(locationId));
      }
    }

    return this.http
      .get<{ data?: InventoryTotals } & Partial<InventoryTotals>>(`${this.apiUrl}/api/inventory-stock/totals`, {
        params,
        headers: new HttpHeaders({ 'x-tenant-id': tenantId })
      })
      .pipe(
        map((res) => (res?.data ?? res) as InventoryTotals),
        catchError(() => of(null))
      );
  }

  private fetchScopeTotals(scope: ValuationScope, storeId: number | 'all', locationId: number | 'all'): void {
    const sid = scope === 'single_store' && storeId !== 'all' ? storeId : 0;
    const lid = sid > 0 && locationId !== 'all' ? locationId : 0;

    // Wait for a valid store before requesting single-store totals (avoids 400s on load).
    if (scope === 'single_store' && (!Number.isFinite(sid) || sid <= 0)) {
      this.scopeTotals.set(null);
      this.isTotalsLoading.set(false);
      return;
    }

    this.isTotalsLoading.set(true);
    this.requestTotals(sid, lid).subscribe((totals) => {
      this.scopeTotals.set(totals);
      if (sid > 0 && lid === 0) {
        this.storeLevelTotals.set(totals);
      }
      this.isTotalsLoading.set(false);
    });
  }

  // ── Reporting & Export Features ──────────────────────────────────────
  exportToExcel(): void {
    const items = this.filteredProducts();
    const kpi = this.kpiSummary();
    const scope = this.scopeMode();
    const store = this.currentStore();

    // Sheet 1: Detailed Items
    const itemRows = items.map((p, idx) => ({
      '#': idx + 1,
      'Product Name': p.name,
      'SKU': p.sku,
      'Barcode': p.barcode,
      'Category': p.category,
      'Brand': p.brand,
      'Store': p.store_name,
      'Storage Location': `${p.storage_location_name} (${p.storage_location_code})`,
      'Location Type': p.storage_location_type,
      'UOM': p.uom,
      'On-Hand Qty': p.quantity_on_hand,
      'Available Qty': p.available_stock,
      'Aging Status': p.aging_bucket.toUpperCase(),
      'Days in Stock': p.aging_days,
      'Unit Cost (SAR)': p.effective_unit_cost,
      'Unit Retail (SAR)': p.retail_price,
      'Total Cost Valuation (SAR)': p.total_cost_valuation,
      'Total Retail Valuation (SAR)': p.total_retail_valuation,
      'Potential Gross Profit (SAR)': p.potential_gross_profit,
      'Gross Margin %': `${p.gross_margin_percent.toFixed(2)}%`,
      'Health Status': p.status.toUpperCase(),
      'Last Received': p.last_received_date,
      'Expiry Date': p.expiry_date || 'N/A'
    }));

    // Sheet 2: Executive Summary
    const summaryRows = [
      { Metric: 'Valuation Scope', Value: scope === 'all_stores' ? 'All Stores (Consolidated)' : `Single Store (${store?.name || 'Selected'})` },
      { Metric: 'Generated Date', Value: new Date().toLocaleString() },
      { Metric: 'Total Capital Valuation (Cost)', Value: kpi.totalCostValuation.toFixed(2) },
      { Metric: 'Total Retail Valuation', Value: kpi.totalRetailValuation.toFixed(2) },
      { Metric: 'Potential Gross Profit', Value: kpi.potentialGrossProfit.toFixed(2) },
      { Metric: 'Average Gross Margin', Value: `${kpi.averageMarginPercent.toFixed(2)}%` },
      { Metric: 'Total Physical Units On-Hand', Value: kpi.totalUnits },
      { Metric: 'Total Active SKUs Evaluated', Value: kpi.totalSkus },
      { Metric: 'Dead Stock Capital (>180d)', Value: kpi.deadStockValuation.toFixed(2) },
      { Metric: 'Near Expiry Stock (<30d)', Value: kpi.nearExpiryValuation.toFixed(2) },
      { Metric: 'Low Stock SKU Count', Value: kpi.lowStockCount },
      { Metric: 'Out of Stock SKU Count', Value: kpi.outOfStockCount }
    ];

    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    const wsItems = XLSX.utils.json_to_sheet(itemRows);

    XLSX.utils.book_append_sheet(wb, wsSummary, 'Executive Summary');
    XLSX.utils.book_append_sheet(wb, wsItems, 'Stock Valuation Details');

    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `Stock_Valuation_${scope}_${dateStamp}.xlsx`;
    XLSX.writeFile(wb, filename);

    this.toastyService.success('Valuation Excel report exported successfully');
  }

  exportToCsv(): void {
    const items = this.filteredProducts();
    const headers = [
      'SKU', 'Product Name', 'Store', 'Storage Location', 'Quantity On Hand', 'Quantity Available', 'Unit Cost', 'Unit Retail', 'Total Cost Value', 'Total Retail Value', 'Margin %', 'Status'
    ];

    const rows = items.map((p) => [
      `"${p.sku}"`,
      `"${p.name.replace(/"/g, '""')}"`,
      `"${p.store_name}"`,
      `"${p.storage_location_name}"`,
      p.quantity_on_hand,
      p.available_stock,
      p.effective_unit_cost.toFixed(2),
      p.retail_price.toFixed(2),
      p.total_cost_valuation.toFixed(2),
      p.total_retail_valuation.toFixed(2),
      `${p.gross_margin_percent.toFixed(2)}%`,
      p.status
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Stock_Valuation_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);

    this.toastyService.success('Valuation CSV exported successfully');
  }

  printReport(): void {
    window.print();
  }

  getLocationTypeBadgeClass(type: string): string {
    switch (type) {
      case 'cold_storage':
        return 'bg-sky-50 text-sky-700 border-sky-200';
      case 'warehouse':
        return 'bg-indigo-50 text-indigo-700 border-indigo-200';
      case 'sales_floor':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'quarantine':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'bulk':
        return 'bg-purple-50 text-purple-700 border-purple-200';
      default:
        return 'bg-slate-50 text-slate-700 border-slate-200';
    }
  }

  private extractString(val: unknown, fallback: string = ''): string {
    if (val === null || val === undefined) return fallback;
    if (typeof val === 'string') return val.trim() || fallback;
    if (typeof val === 'number' || typeof val === 'boolean') return String(val).trim();
    if (typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      if ('name' in obj && obj['name']) return this.extractString(obj['name'], fallback);
      if ('code' in obj && obj['code']) return this.extractString(obj['code'], fallback);
      if ('title' in obj && obj['title']) return this.extractString(obj['title'], fallback);
      if ('label' in obj && obj['label']) return this.extractString(obj['label'], fallback);
      if ('barcode' in obj && obj['barcode']) return this.extractString(obj['barcode'], fallback);
    }
    return fallback;
  }

  private extractPricing(p: any): { unitCost: number; retailPrice: number } {
    let retailPrice = 0;
    let unitCost = 0;

    if (Array.isArray(p.prices) && p.prices.length > 0) {
      // 1. Retail Price (RETAIL_SAR or price_list_name includes retail)
      const retailObj =
        p.prices.find((pr: any) =>
          pr.price_list_code === 'RETAIL_SAR' ||
          (pr.price_list_name && pr.price_list_name.toLowerCase().includes('retail'))
        ) ||
        p.prices.find((pr: any) => parseFloat(String(pr.price)) > 0) ||
        p.prices[0];

      if (retailObj && parseFloat(String(retailObj.price)) > 0) {
        retailPrice = parseFloat(String(retailObj.price));
      }

      // 2. Wholesale / Purchase Cost (WHOLESALE_SAR, PURCHASE, or wholesale in name)
      const costObj = p.prices.find((pr: any) =>
        pr.price_list_code === 'WHOLESALE_SAR' ||
        (pr.price_list_code && pr.price_list_code.toLowerCase().includes('purchase')) ||
        (pr.price_list_name && pr.price_list_name.toLowerCase().includes('wholesale')) ||
        (pr.price_list_name && pr.price_list_name.toLowerCase().includes('purchase'))
      );

      if (costObj && parseFloat(String(costObj.price)) > 0) {
        unitCost = parseFloat(String(costObj.price));
      }
    }

    // Direct fallbacks if prices array did not provide cost/retail
    if (unitCost <= 0) {
      const rawCost =
        p.cost_price ??
        p.unit_cost ??
        p.cost ??
        p.average_cost ??
        p.standard_cost ??
        p.effective_price;
      if (rawCost !== undefined && rawCost !== null && !isNaN(parseFloat(String(rawCost)))) {
        unitCost = parseFloat(String(rawCost));
      } else if (retailPrice > 0) {
        unitCost = Number((retailPrice * 0.70).toFixed(2)); // Standard 30% margin fallback
      } else {
        unitCost = 15.00;
      }
    }

    if (retailPrice <= 0) {
      const rawRetail =
        p.retail_price ??
        p.price ??
        p.selling_price ??
        p.effective_price;
      if (rawRetail !== undefined && rawRetail !== null && !isNaN(parseFloat(String(rawRetail)))) {
        retailPrice = parseFloat(String(rawRetail));
      } else {
        retailPrice = Number((unitCost * 1.35).toFixed(2));
      }
    }

    return {
      unitCost: Math.max(0.01, unitCost),
      retailPrice: Math.max(0.01, retailPrice)
    };
  }

  private extractBarcode(p: any, skuFallback: string): string {
    if (!p) return skuFallback;
    if (Array.isArray(p.barcodes) && p.barcodes.length > 0) {
      const primary = p.barcodes.find((b: any) => b && b.is_primary === true);
      const target = primary || p.barcodes[0];
      if (typeof target === 'string' && target.trim()) return target.trim();
      if (typeof target === 'number') return String(target).trim();
      if (typeof target === 'object' && target !== null) {
        const nested = this.extractString(target.barcode || target.code || target.value);
        if (nested) return nested;
      }
    }
    if (p.barcode) {
      const bStr = this.extractString(p.barcode);
      if (bStr) return bStr;
    }
    if (Array.isArray(p.package_n_price) && p.package_n_price.length > 0) {
      const pkg = p.package_n_price[0];
      if (Array.isArray(pkg?.barcodes) && pkg.barcodes.length > 0) {
        const b = this.extractString(pkg.barcodes[0]);
        if (b) return b;
      }
    }
    return skuFallback;
  }
}
