import { CommonModule } from "@angular/common";
import { HttpClient, HttpParams } from "@angular/common/http";
import { Component, HostListener, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import { catchError, forkJoin, map, of } from "rxjs";
import { environment } from "../../../../../environments/environment";
import { TranslateModule } from "@ngx-translate/core";
import { TranslateService } from "@ngx-translate/core";
import { AuthService } from "../../../../core/services/auth.service";
import { ToastyService } from "../../../../core/services/toasty.service";
import * as XLSX from "xlsx";

type StockStatus = "In Stock" | "Low Stock" | "Out of Stock";
type TrendDirection = "up" | "down";
type MarkerTone = "teal" | "violet";
type ViewMode =
  | "overview"
  | "adjustment"
  | "transfer-step-1"
  | "transfer-step-2"
  | "transfer-step-3";

interface StockLevelRow {
  rowId: string;
  sku: string;
  itemName: string;
  category: string;
  location: string;
  inStock: number;
  unitValue: number;
  status: StockStatus;
  storeId: number;
  storeName: string;
  productId: number;
  productVariantId: number | null;
  uomId: number | null;
  storageLocationId: number | null;
  reorderLevel?: number;
  minStockLevel?: number;
  currencyCode?: string;
  batchNumber?: string;
  serialNumber?: string;
  barcode?: string;
  description?: string;
  brandName?: string;
  quantityOnHand?: number;
  quantityAvailable?: number;
  quantityAllocated?: number;
  retailPrice?: number;
  promoPrice?: number;
  hasPromotion?: boolean;
  promotionName?: string;
  discountPercent?: number;
  taxRate?: number;
  taxIsInclusive?: boolean;
  isSerialized?: boolean;
  isBatchManaged?: boolean;
  allowDecimalQuantity?: boolean;
  decimalPlaces?: number;
  packages?: any[];
  variants?: any[];
  rawProduct?: any;
}

interface StoreApiItem {
  id: number;
  name: string;
  code?: string;
  currency_code?: string;
  currency?: string;
  is_active?: boolean;
}

interface StoreApiResponse {
  data?: StoreApiItem[];
}

interface StorageLocation {
  id: number;
  store_id: number;
  code?: string;
  name?: string;
  location_type?: string;
  parent_location_id?: number | null;
  is_active?: boolean;
  metadata?: string;
  created_at?: string;
}

interface StorageLocationResponse {
  data?: StorageLocation[];
}

interface StoreTab {
  id: number | "all";
  name: string;
  fullName: string;
}

interface PosStoreProduct {
  sku?: string;
  barcode?: string;
  name?: string;
  category_name?: string;
  currency_code?: string;
  currency?: string;
  effective_price?: number;
  is_in_stock?: boolean;
  is_low_stock?: boolean;
  reorder_level?: number;
  reorder_point?: number;
  reorderLevel?: number;
  min_stock_level?: number;
  min_stock?: number;
  minStockLevel?: number;
  location?: string;
  storage_location_name?: string;
  quantity_on_hand?: number;
  quantity_available?: number;
  stock?: number;
  current_stock?: number;
  package_n_price?: Array<{
    price?: number;
    currency_code?: string;
    currency?: string;
    product_name?: string;
    barcodes?: string[];
    uom?: string;
    uom_id?: number;
    uomId?: number;
    unit_id?: number;
    unitId?: number;
    uom_code?: string;
    uom_name?: string;
  }>;
  packages?: Array<{
    price?: number;
    currency_code?: string;
    currency?: string;
  }>;
  [key: string]: any;
}

interface PosStoreProductsResponse {
  data?: PosStoreProduct[];
}

interface QuickAction {
  id: "adjust" | "transfer" | "count";
  title: string;
  iconClass: string;
}

interface KpiCard {
  label: string;
  value: string;
  change: string;
  trend: TrendDirection;
  subtitle: string;
  iconClass: string;
  iconColorClass: string;
  iconBgClass: string;
}

interface MapMarker {
  label: string;
  top: string;
  left: string;
  tone: MarkerTone;
}

interface TransferItem {
  id: string;
  name: string;
  categoryPath: string;
  sku: string;
  availableStock: number;
  transferQty: number;
  unit: string;
  productId: number;
  productVariantId: number | null;
  uomId: number | null;
  unitCost: number;
  currencyCode?: string;
  sourceRowId: string;
  batchNumber?: string;
  serialNumber?: string;
  variants?: any[];
  selectedVariantName?: string;
}

interface AdjustmentLine {
  id: string;
  productName: string;
  sku: string;
  currentStock: number;
  newCount: number;
  reasonCode: string;
  unitCost: number;
  currencyCode?: string;
  productId: number;
  productVariantId: number | null;
  uomId: number | null;
  sourceRowId: string;
  batchNumber?: string;
  serialNumber?: string;
  variant?: string;
}

@Component({
  selector: "app-stock-levels",
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./stock-levels.component.html",
  styleUrl: "./stock-levels.component.scss",
})
export class StockLevelsComponent implements OnInit {
  private readonly apiUrl = environment.baseUrl;
  public currentView: ViewMode = "overview";
  public isHeaderFilterOpen = false;
  public isLoadingStores = false;
  public isLoadingProducts = false;
  public isLoadingOriginLocations = false;
  public isLoadingDestinationLocations = false;
  public isLoadingAdjustmentLocations = false;
  public isLoadingTransferProducts = false;
  public isSubmittingAdjustment = false;
  public isSubmittingTransfer = false;
  public overviewErrorMessage = "";
  public originLocationsErrorMessage = "";
  public destinationLocationsErrorMessage = "";
  public adjustmentLocationsErrorMessage = "";
  public adjustmentSubmitErrorMessage = "";
  public transferProductErrorMessage = "";
  public transferSubmitErrorMessage = "";

  // Transfer Approval Modal state properties
  public showApprovePopup = false;
  public isApproveSubmitting = false;
  public createdTransfer: any = null;

  // Product Details Drawer state properties
  public isDetailDrawerOpen = false;
  public selectedProductRow: StockLevelRow | null = null;
  public activeDetailTab: 'overview' | 'pricing' | 'specs' | 'stores' = 'overview';

  public stores: StoreApiItem[] = [];
  public selectedStoreId: number | "all" = "all";
  public selectedCategory = "All Categories";
  public selectedLocation = "All Locations";
  public selectedStatus: StockStatus | "All Statuses" = "All Statuses";
  public stockRows: StockLevelRow[] = [];
  public currentPage = 1;
  public pageSize = 100;
  public readonly pageSizeOptions: number[] = [100, 200, 300, 400, 500];
  public totalProducts = 0;
  private totalFromApi: number | null = null;
  private hasNextPage = false;
  private pendingTransferDefaults = false;
  private pendingAdjustmentDefaults = false;
  private readonly storageLocationsCache = new Map<number, StorageLocation[]>();
  private readonly transferProductsByStore = new Map<number, StockLevelRow[]>();
  private readonly adjustmentProductsByStore = new Map<number, StockLevelRow[]>();

  public uomOptions: any[] = [];

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly http: HttpClient,
    private readonly translate: TranslateService,
    private readonly auth: AuthService,
    private readonly toasty: ToastyService
  ) { }

  ngOnInit(): void {
    this.transferReferenceId = this.generateUUID();
    this.route.queryParamMap.subscribe((params) => {
      const view = params.get("view");
      if (
        view === "adjustment" ||
        view === "transfer-step-1" ||
        view === "transfer-step-2" ||
        view === "transfer-step-3"
      ) {
        this.currentView = view;
        if (view.startsWith("transfer")) {
          this.pendingTransferDefaults = true;
          this.ensureTransferDefaults();
        } else if (view === "adjustment") {
          this.pendingAdjustmentDefaults = true;
          this.ensureAdjustmentDefaults();
        }
      }
    });

    this.fetchStores();
    this.fetchUoms();
  }

  public originStoreId: number | null = null;
  public originStorageLocationId: number | null = null;
  public destinationStoreId: number | null = null;
  public destinationStorageLocationId: number | null = null;
  public originStorageLocations: StorageLocation[] = [];
  public destinationStorageLocations: StorageLocation[] = [];
  public adjustmentStoreId: number | null = null;
  public adjustmentStorageLocationId: number | null = null;
  public adjustmentStorageLocations: StorageLocation[] = [];
  public transferInitiatedBy = "Alex Chen (Inventory Mgr)";
  public transferReferenceId = "";
  public transferRemarks = "";
  public transferSearchTerm = "";
  public adjustmentSearchTerm = "";
  public adjustmentReferenceId = "IA-2023-11-04-001";
  public adjustmentInitiatedBy = "John Doe (Lead Warehouse Manager)";
  public adjustmentCountType: "Cycle Count" | "Manual Adjustment" =
    "Manual Adjustment";
  public adjustmentRemarks = "";

  public readonly quickActions: QuickAction[] = [
    { id: "adjust", title: "STOCK_LEVELS.QUICK_ACTIONS.ADJUST", iconClass: "fa fa-pencil" },
    { id: "transfer", title: "STOCK_LEVELS.QUICK_ACTIONS.TRANSFER", iconClass: "fa fa-random" },
    { id: "count", title: "STOCK_LEVELS.QUICK_ACTIONS.COUNT", iconClass: "fa fa-check-square-o" },
  ];

  public readonly statusOptions: Array<StockStatus | "All Statuses"> = [
    "All Statuses",
    "In Stock",
    "Low Stock",
    "Out of Stock",
  ];

  public readonly adjustmentReasonOptions: string[] = [
    "Cycle Count",
    "Damaged Stock",
    "Receiving Variance",
    "Manual Correction",
  ];
  public readonly mapMarkers: MapMarker[] = [
    { label: "Chicago Hub", top: "62%", left: "38%", tone: "violet" },
    { label: "Dallas DC", top: "66%", left: "50%", tone: "teal" },
    { label: "Atlanta Store", top: "58%", left: "62%", tone: "violet" },
  ];

  public transferItems: TransferItem[] = [];

  public adjustmentLines: AdjustmentLine[] = [];

  // Bulk Import state properties
  public unmatchedImportItems: Array<{ sku?: string; name?: string; qty?: number; reason: string }> = [];
  public importSummary: { total: number; success: number; failed: number } | null = null;
  public importFileName = "";

  public get currentStep(): number {
    if (this.currentView === "transfer-step-1") {
      return 1;
    }
    if (this.currentView === "transfer-step-2") {
      return 2;
    }
    if (this.currentView === "transfer-step-3") {
      return 3;
    }
    return 0;
  }

  public get transferProgressPercent(): number {
    if (this.currentStep <= 1) {
      return 33;
    }
    if (this.currentStep === 2) {
      return 66;
    }
    return 100;
  }

  public get totalAdjustmentGains(): number {
    return this.adjustmentLines.reduce((sum, line) => {
      const delta = this.getAdjustmentDelta(line);
      if (delta <= 0) {
        return sum;
      }
      return sum + delta * line.unitCost;
    }, 0);
  }

  public get totalAdjustmentLosses(): number {
    return this.adjustmentLines.reduce((sum, line) => {
      const delta = this.getAdjustmentDelta(line);
      if (delta >= 0) {
        return sum;
      }
      return sum + Math.abs(delta * line.unitCost);
    }, 0);
  }

  public get netAdjustmentImpact(): number {
    return this.totalAdjustmentGains - this.totalAdjustmentLosses;
  }

  public get storeTabs(): StoreTab[] {
    return [
      { id: "all", name: "STOCK_LEVELS.TABS.ALL_STORES", fullName: "STOCK_LEVELS.TABS.ALL_STORES" },
      ...this.stores.map((store) => ({
        id: store.id,
        name: this.truncateText(store.name, 16),
        fullName: store.name,
      })),
    ];
  }

  public get categoryOptions(): string[] {
    const categories = Array.from(
      new Set(this.stockRows.map((row) => row.category))
    ).sort();
    return ["All Categories", ...categories];
  }

  public get locationOptions(): string[] {
    const locations = Array.from(
      new Set(this.stockRows.map((row) => row.location))
    ).sort();
    return ["All Locations", ...locations];
  }

  public get filteredRows(): StockLevelRow[] {
    return this.stockRows.filter((row) => {
      const matchesCategory =
        this.selectedCategory === "All Categories" ||
        row.category === this.selectedCategory;
      const matchesLocation =
        this.selectedLocation === "All Locations" ||
        row.location === this.selectedLocation;
      const matchesStatus =
        this.selectedStatus === "All Statuses" || row.status === this.selectedStatus;
      return matchesCategory && matchesLocation && matchesStatus;
    });
  }

  public get offset(): number {
    return (this.currentPage - 1) * this.pageSize;
  }

  public get paginatedRows(): StockLevelRow[] {
    return this.filteredRows;
  }

  public get totalPages(): number {
    if (this.totalFromApi !== null) {
      return Math.max(1, Math.ceil(this.totalFromApi / this.pageSize));
    }
    return this.hasNextPage ? this.currentPage + 1 : this.currentPage;
  }

  public get canGoNext(): boolean {
    if (this.totalFromApi !== null) {
      return this.currentPage < this.totalPages;
    }
    return this.hasNextPage;
  }

  public get showingFrom(): number {
    if (this.filteredRows.length === 0) {
      return 0;
    }
    return this.offset + 1;
  }

  public get showingTo(): number {
    return this.offset + this.filteredRows.length;
  }

  public get pageTokens(): Array<number | "..."> {
    const total = this.totalPages;
    if (total <= 7) {
      return Array.from({ length: total }, (_, index) => index + 1);
    }

    const tokens: Array<number | "..."> = [1];
    const start = Math.max(2, this.currentPage - 1);
    const end = Math.min(total - 1, this.currentPage + 1);

    if (start > 2) {
      tokens.push("...");
    }

    for (let page = start; page <= end; page += 1) {
      tokens.push(page);
    }

    if (end < total - 1) {
      tokens.push("...");
    }

    tokens.push(total);
    return tokens;
  }

  public get filteredTransferItems(): TransferItem[] {
    return this.transferItems;
  }

  public get totalTransferQty(): number {
    return this.transferItems.reduce(
      (sum, item) => sum + Math.max(0, Number(item.transferQty) || 0),
      0
    );
  }

  public get kpiCards(): KpiCard[] {
    const totalStockValue = this.stockRows.reduce(
      (sum, row) => sum + row.inStock * row.unitValue,
      0
    );
    const outOfStockItems = this.stockRows.filter(
      (row) => row.status === "Out of Stock"
    ).length;
    const lowStockItems = this.stockRows.filter(
      (row) => row.status === "Low Stock"
    ).length;

    return [
      {
        label: "STOCK_LEVELS.KPI.TOTAL_STOCK",
        value: this.formatCurrency(totalStockValue),
        change: "+2.5%",
        trend: "up",
        subtitle: "STOCK_LEVELS.KPI.TOTAL_STOCK_SUB",
        iconClass: "fa fa-money",
        iconColorClass: "text-[var(--color-selectedobj)]",
        iconBgClass: "bg-[var(--color-selectedobj)]/10",
      },
      {
        label: "STOCK_LEVELS.KPI.OUT_OF_STOCK",
        value: `${outOfStockItems}`,
        change: "-4%",
        trend: "down",
        subtitle: "STOCK_LEVELS.KPI.OUT_OF_STOCK_SUB",
        iconClass: "fa fa-exclamation-triangle",
        iconColorClass: "text-[#ef4444]",
        iconBgClass: "bg-[#fef2f2]",
      },
      {
        label: "STOCK_LEVELS.KPI.LOW_STOCK",
        value: `${lowStockItems}`,
        change: "-10%",
        trend: "down",
        subtitle: "STOCK_LEVELS.KPI.LOW_STOCK_SUB",
        iconClass: "fa fa-bell",
        iconColorClass: "text-[#f59e0b]",
        iconBgClass: "bg-[#fffbeb]",
      },
    ];
  }

  public onKpiClick(card: KpiCard): void {
    if (card.label === 'STOCK_LEVELS.KPI.LOW_STOCK') {
      this.selectedStatus = this.selectedStatus === 'Low Stock' ? 'All Statuses' : 'Low Stock';
      this.currentPage = 1;
    } else if (card.label === 'STOCK_LEVELS.KPI.OUT_OF_STOCK') {
      this.selectedStatus = this.selectedStatus === 'Out of Stock' ? 'All Statuses' : 'Out of Stock';
      this.currentPage = 1;
    } else if (card.label === 'STOCK_LEVELS.KPI.TOTAL_STOCK') {
      this.selectedStatus = 'All Statuses';
      this.currentPage = 1;
    }
  }

  public get originStoreLabel(): string {
    return this.getStoreLabel(this.originStoreId);
  }

  public get destinationStoreLabel(): string {
    return this.getStoreLabel(this.destinationStoreId);
  }

  public get originStorageLocationLabel(): string {
    return this.getStorageLocationLabel(
      this.originStorageLocations,
      this.originStorageLocationId
    );
  }

  public get destinationStorageLocationLabel(): string {
    return this.getStorageLocationLabel(
      this.destinationStorageLocations,
      this.destinationStorageLocationId
    );
  }

  public get transferProductOptions(): StockLevelRow[] {
    if (!this.originStoreId) {
      return [];
    }

    return this.transferProductsByStore.get(this.originStoreId) ?? [];
  }

  public get filteredTransferProductOptions(): StockLevelRow[] {
    const term = this.transferSearchTerm.trim().toLowerCase();
    if (!term) {
      return [];
    }

    return this.transferProductOptions
      .filter((row) => {
        return (
          row.itemName.toLowerCase().includes(term) ||
          row.sku.toLowerCase().includes(term) ||
          row.category.toLowerCase().includes(term)
        );
      })
      .slice(0, 8);
  }

  public get adjustmentProductOptions(): StockLevelRow[] {
    if (!this.adjustmentStoreId) {
      return [];
    }

    return this.adjustmentProductsByStore.get(this.adjustmentStoreId) ?? [];
  }

  public get filteredAdjustmentProductOptions(): StockLevelRow[] {
    const term = this.adjustmentSearchTerm.trim().toLowerCase();
    if (!term) {
      return [];
    }

    return this.adjustmentProductOptions
      .filter((row) => {
        return (
          row.itemName.toLowerCase().includes(term) ||
          row.sku.toLowerCase().includes(term) ||
          row.category.toLowerCase().includes(term)
        );
      })
      .slice(0, 8);
  }

  public setStoreTab(storeId: number | "all"): void {
    if (this.selectedStoreId === storeId) {
      return;
    }
    this.selectedStoreId = storeId;
    this.currentPage = 1;
    this.fetchProductsForSelectedStore();
  }

  public toggleHeaderFilterPanel(): void {
    this.isHeaderFilterOpen = !this.isHeaderFilterOpen;
  }

  public onFilterChange(): void {
    this.currentPage = 1;
  }

  public onPageSizeChange(): void {
    this.currentPage = 1;
    this.fetchProductsForSelectedStore();
  }

  public goToPreviousPage(): void {
    if (this.currentPage > 1) {
      this.currentPage -= 1;
      this.fetchProductsForSelectedStore();
    }
  }

  public goToNextPage(): void {
    if (this.canGoNext) {
      this.currentPage += 1;
      this.fetchProductsForSelectedStore();
    }
  }

  public setPage(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.currentPage) {
      return;
    }
    this.currentPage = page;
    this.fetchProductsForSelectedStore();
  }

  public clearFilters(): void {
    this.selectedCategory = "All Categories";
    this.selectedLocation = "All Locations";
    this.selectedStatus = "All Statuses";
    this.currentPage = 1;
    this.isHeaderFilterOpen = false;
  }

  @HostListener('document:keydown.escape', ['$event'])
  public handleEscapeKey(_event: KeyboardEvent): void {
    if (this.isDetailDrawerOpen) {
      this.closeProductDetails();
    }
  }

  public openProductDetails(row: StockLevelRow): void {
    this.selectedProductRow = row;
    this.activeDetailTab = 'overview';
    this.isDetailDrawerOpen = true;
  }

  public closeProductDetails(): void {
    this.isDetailDrawerOpen = false;
    this.selectedProductRow = null;
  }

  public getOtherStoresStock(
    row: StockLevelRow | null
  ): Array<{ storeName: string; location: string; inStock: number; status: StockStatus }> {
    if (!row) return [];
    return this.stockRows
      .filter((r) => r.sku === row.sku && r.storeId !== row.storeId)
      .map((r) => ({
        storeName: r.storeName,
        location: r.location,
        inStock: r.inStock,
        status: r.status,
      }));
  }

  public initiateTransferForProduct(
    row: StockLevelRow,
    variantId?: number | null
  ): void {
    this.closeProductDetails();
    this.startTransferWizard();
    this.originStoreId = row.storeId;
    this.originStorageLocationId = row.storageLocationId || null;
    this.goToTransferStep(2);
    this.addTransferItemFromProduct(row, variantId);
  }

  public initiateAdjustmentForProduct(row: StockLevelRow): void {
    this.closeProductDetails();
    this.startAdjustmentScreen();
    this.adjustmentStoreId = row.storeId;
    this.adjustmentStorageLocationId = row.storageLocationId || null;
    this.addAdjustmentLineFromProduct(row);
  }

  private fetchStores(): void {
    this.isLoadingStores = true;
    this.overviewErrorMessage = "";

    this.http.get<StoreApiResponse>(`${this.apiUrl}/api/stores`).subscribe({
      next: (response) => {
        const stores = Array.isArray(response?.data) ? response.data : [];
        this.stores = stores.filter(
          (store) => store?.id && store?.name && store.is_active !== false
        );
        this.isLoadingStores = false;
        if (this.stores.length === 0) {
          this.overviewErrorMessage = "No active stores found.";
          this.stockRows = [];
          this.totalProducts = 0;
          this.totalFromApi = null;
          this.hasNextPage = false;
          return;
        }
        this.fetchProductsForSelectedStore();
        if (this.pendingTransferDefaults) {
          this.ensureTransferDefaults();
        }
        if (this.pendingAdjustmentDefaults) {
          this.ensureAdjustmentDefaults();
        }
      },
      error: (error) => {
        console.error("Failed to fetch stores:", error);
        this.stores = [];
        this.stockRows = [];
        this.totalProducts = 0;
        this.totalFromApi = null;
        this.hasNextPage = false;
        this.isLoadingStores = false;
        this.overviewErrorMessage = "Unable to load stores right now.";
      },
    });
  }

  private fetchUoms(): void {
    this.http.get<any>(`${this.apiUrl}/api/uoms/active`).subscribe({
      next: (res) => {
        this.uomOptions = Array.isArray(res?.data) ? res.data : [];
      },
      error: (err) => {
        console.error("Failed to fetch active UOMs:", err);
      }
    });
  }

  public getUomName(uomId: number | null): string {
    if (!uomId) return "Units";
    const found = this.uomOptions.find((u) => u.id === uomId);
    return found ? found.name : "Units";
  }

  private extractTotal(response: any): number | null {
    const candidates = [
      response?.total,
      response?.total_count,
      response?.count,
      response?.meta?.total,
      response?.pagination?.total,
      response?.data?.total_count,
      response?.data?.total,
      response?.data?.count,
    ];

    for (const candidate of candidates) {
      const parsed = Number(candidate);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }

    return null;
  }

  private extractHasNext(response: any, currentLength: number): boolean {
    const totalPages = response?.data?.total_pages || response?.total_pages;
    if (totalPages) {
      return this.currentPage < totalPages;
    }

    const explicitCandidates = [
      response?.has_next,
      response?.hasNext,
      response?.meta?.has_next,
      response?.meta?.hasNext,
      response?.pagination?.has_next,
      response?.pagination?.hasNext,
      response?.data?.has_next,
      response?.data?.hasNext,
    ];

    for (const candidate of explicitCandidates) {
      if (typeof candidate === "boolean") {
        return candidate;
      }
    }

    if (this.totalFromApi !== null) {
      return this.offset + currentLength < this.totalFromApi;
    }

    return currentLength >= this.pageSize;
  }

  private fetchProductsForSelectedStore(): void {
    if (this.stores.length === 0) {
      this.stockRows = [];
      this.totalProducts = 0;
      this.totalFromApi = null;
      this.hasNextPage = false;
      return;
    }

    this.isLoadingProducts = true;
    this.overviewErrorMessage = "";

    const params = new HttpParams()
      .set("limit", String(this.pageSize))
      .set("offset", String(this.offset));

    if (this.selectedStoreId === "all") {
      const requests = this.stores.map((store) =>
        this.http
          .get<PosStoreProductsResponse>(
            `${this.apiUrl}/api/pos/stores/${store.id}/products`,
            { params }
          )
          .pipe(
            map((response) => ({
              rows: this.mapStoreProducts(response, store),
              total: this.extractTotal(response),
              hasNext: this.extractHasNext(response, Array.isArray(response?.data) ? response.data.length : 0),
            })),
            catchError((error) => {
              console.error(`Failed to fetch products for store ${store.id}:`, error);
              return of({ rows: [] as StockLevelRow[], total: null, hasNext: false });
            })
          )
      );

      forkJoin(requests).subscribe({
        next: (responses) => {
          this.stockRows = responses.map((r) => r.rows).flat();
          const aggregatedTotal = responses.reduce(
            (sum, r) => (r.total !== null ? sum + r.total : sum),
            0
          );
          const hasAnyTotal = responses.some((r) => r.total !== null);
          this.totalFromApi = hasAnyTotal ? aggregatedTotal : null;
          this.hasNextPage = responses.some((r) => r.hasNext);
          this.totalProducts =
            this.totalFromApi ??
            (this.offset + this.stockRows.length + (this.hasNextPage ? this.pageSize : 0));

          this.refreshAdjustmentProductsCache();
          this.isLoadingProducts = false;
        },
        error: () => {
          this.stockRows = [];
          this.totalProducts = 0;
          this.totalFromApi = null;
          this.hasNextPage = false;
          this.adjustmentProductsByStore.clear();
          this.isLoadingProducts = false;
          this.overviewErrorMessage = "Unable to load products for stores.";
        },
      });
      return;
    }

    const selectedStore = this.stores.find(
      (store) => store.id === this.selectedStoreId
    );
    if (!selectedStore) {
      this.stockRows = [];
      this.totalProducts = 0;
      this.totalFromApi = null;
      this.hasNextPage = false;
      this.isLoadingProducts = false;
      return;
    }

    this.http
      .get<PosStoreProductsResponse>(
        `${this.apiUrl}/api/pos/stores/${selectedStore.id}/products`,
        { params }
      )
      .subscribe({
        next: (response) => {
          this.stockRows = this.mapStoreProducts(response, selectedStore);
          this.totalFromApi = this.extractTotal(response);
          this.hasNextPage = this.extractHasNext(response, this.stockRows.length);
          this.totalProducts =
            this.totalFromApi ??
            (this.offset + this.stockRows.length + (this.hasNextPage ? this.pageSize : 0));

          this.refreshAdjustmentProductsCache();
          this.isLoadingProducts = false;
        },
        error: (error) => {
          console.error("Failed to fetch store products:", error);
          this.stockRows = [];
          this.totalProducts = 0;
          this.totalFromApi = null;
          this.hasNextPage = false;
          this.adjustmentProductsByStore.clear();
          this.isLoadingProducts = false;
          this.overviewErrorMessage = "Unable to load products for selected store.";
        },
      });
  }

  private mapStoreProducts(
    response: PosStoreProductsResponse,
    store: StoreApiItem
  ): StockLevelRow[] {
    const products = Array.isArray(response?.data) ? response.data : [];

    return products.map((product, index) => {
      const p: Record<string, any> = product as Record<string, any>;
      const productId = this.extractNumber([
        p["product_id"],
        p["productId"],
        p["id"],
      ]);
      const variantIdRaw = this.extractNumber([
        p["product_variant_id"],
        p["productVariantId"],
        p["variant_id"],
        p["variantId"],
      ]);
      const uomIdRaw = this.extractNumber([
        p["uom_id"],
        p["uomId"],
        p["unit_id"],
        p["unitId"],
        p["package_n_price"]?.[0]?.["uom_id"],
        p["package_n_price"]?.[0]?.["uomId"],
        p["package_n_price"]?.[0]?.["unit_id"],
        p["package_n_price"]?.[0]?.["unitId"],
      ]);
      const locationIdRaw = this.extractNumber([
        p["storage_location_id"],
        p["storageLocationId"],
        p["location_id"],
        p["locationId"],
      ]);
      const inStock = this.extractNumber([
        p["quantity_on_hand"],
        p["quantity_available"],
        p["stock"],
        p["current_stock"],
      ]);
      const unitValue = this.extractNumber([
        p["effective_price"],
        p["package_n_price"]?.[0]?.["price"],
      ]);
      const nameCandidate =
        p["name"] ||
        p["package_n_price"]?.[0]?.["product_name"] ||
        "Unnamed Product";
      const skuCandidate =
        p["sku"] ||
        p["barcode"] ||
        p["package_n_price"]?.[0]?.["barcodes"]?.[0] ||
        `SKU-${store.id}-${index + 1}`;

      const reorderLevel = this.extractNumber([
        p["reorder_level"],
        p["reorder_point"],
        p["reorderLevel"],
        p["min_stock_level"],
        p["min_stock"],
        p["minStockLevel"],
      ]);
      const minStockLevel = this.extractNumber([
        p["min_stock_level"],
        p["min_stock"],
        p["minStockLevel"],
      ]);

      const currencyCandidate =
        p["currency_code"] ||
        p["currency"] ||
        p["package_n_price"]?.[0]?.["currency_code"] ||
        p["package_n_price"]?.[0]?.["currency"] ||
        p["packages"]?.[0]?.["currency_code"] ||
        p["packages"]?.[0]?.["currency"] ||
        store.currency_code ||
        store.currency;

      const barcodeCandidate = this.getOptionalString(
        p["barcode"] || p["package_n_price"]?.[0]?.["barcodes"]?.[0] || p["sku"]
      );
      const descriptionCandidate = this.getOptionalString(
        p["description"] || p["product_description"]
      );
      const brandCandidate = this.getOptionalString(
        p["brand_name"] || p["brandName"] || p["brand"]
      );
      const quantityOnHand = this.extractNumber([
        p["quantity_on_hand"],
        p["stockOnHand"],
        p["stock"],
      ]);
      const quantityAvailable = this.extractNumber([
        p["quantity_available"],
        p["stockQuantity"],
        inStock,
      ]);
      const quantityAllocated = this.extractNumber([
        p["quantity_allocated"],
        p["stockAllocated"],
      ]);
      const retailPrice = this.extractNumber([
        p["retail_price"],
        p["retailPrice"],
        p["package_n_price"]?.[0]?.["price"],
      ]);
      const promoPrice =
        p["promo_price"] !== null && p["promo_price"] !== undefined
          ? Number(p["promo_price"])
          : undefined;
      const hasPromotion = Boolean(
        p["has_promotion"] || (promoPrice !== undefined && promoPrice > 0)
      );
      const promotionName = this.getOptionalString(
        p["promotion_name"] || p["promotionName"]
      );
      const discountPercent = this.extractNumber([
        p["discount_percent"],
        p["discountPercent"],
      ]);
      const taxRate = this.extractNumber([
        p["tax_rate"],
        p["taxRate"],
      ]);
      const taxIsInclusive = Boolean(
        p["tax_is_inclusive"] ?? p["taxIsInclusive"] ?? false
      );
      const isSerialized = Boolean(
        p["is_serialized"] ?? p["isSerialized"] ?? false
      );
      const isBatchManaged = Boolean(
        p["is_batch_managed"] ?? p["isBatchManaged"] ?? false
      );
      const allowDecimalQuantity = Boolean(
        p["allow_decimal_quantity"] ?? p["allowDecimalQuantity"] ?? false
      );
      const decimalPlaces = this.extractNumber([
        p["decimal_places"],
        p["decimalPlaces"],
      ]);
      const packages = Array.isArray(p["package_n_price"])
        ? p["package_n_price"]
        : Array.isArray(p["packages"])
        ? p["packages"]
        : [];
      const variants = Array.isArray(p["product_variants"])
        ? p["product_variants"]
        : Array.isArray(p["variants"])
        ? p["variants"]
        : [];

      const normalizedVariants = variants.map((v: any, vIdx: number) => {
        const vObj: Record<string, any> =
          typeof v === "object" && v !== null ? (v as Record<string, any>) : {};
        const vId = this.extractNumber([
          vObj["id"],
          vObj["product_variant_id"],
          vObj["variant_id"],
          vObj["productVariantId"],
          vObj["variantId"],
        ]);
        const vName =
          vObj["variant_name"] ||
          vObj["name"] ||
          vObj["variant_sku"] ||
          vObj["sku"] ||
          `Variant #${vId || vIdx + 1}`;
        const vSku = vObj["variant_sku"] || vObj["sku"] || "";
        const vBarcode =
          vObj["barcode"] ||
          (Array.isArray(vObj["barcodes"]) ? vObj["barcodes"][0] : "");
        const vPrice = this.extractNumber([
          vObj["effective_price"],
          vObj["price"],
          vObj["retail_price"],
          vObj["package_n_price"]?.[0]?.["price"],
          vObj["packages"]?.[0]?.["price"],
        ]);
        const vUomId = this.extractNumber([
          vObj["uom_id"],
          vObj["uomId"],
          vObj["unit_id"],
          vObj["unitId"],
          vObj["package_n_price"]?.[0]?.["uom_id"],
          vObj["package_n_price"]?.[0]?.["uomId"],
        ]);
        return {
          ...vObj,
          id: vId > 0 ? vId : vIdx + 1,
          variant_id: vId > 0 ? vId : vIdx + 1,
          product_variant_id: vId > 0 ? vId : vIdx + 1,
          variant_name: vName,
          name: vName,
          variant_sku: vSku,
          sku: vSku,
          barcode: vBarcode,
          price: vPrice > 0 ? vPrice : unitValue,
          uom_id: vUomId > 0 ? vUomId : uomIdRaw > 0 ? uomIdRaw : null,
        };
      });

      const resolvedVariantId =
        variantIdRaw > 0
          ? variantIdRaw
          : normalizedVariants.length === 1 && normalizedVariants[0]?.id > 0
          ? normalizedVariants[0].id
          : null;

      return {
        rowId: `${store.id}-${skuCandidate}-${index}`,
        sku: String(skuCandidate),
        itemName: String(nameCandidate),
        category: String(p["category_name"] || "Uncategorized"),
        location: String(
          p["storage_location_name"] || p["location"] || store.name
        ),
        inStock,
        unitValue,
        status: this.resolveStockStatus(product, inStock, reorderLevel || minStockLevel),
        storeId: store.id,
        storeName: store.name,
        productId,
        productVariantId: resolvedVariantId,
        uomId: uomIdRaw > 0 ? uomIdRaw : null,
        storageLocationId: locationIdRaw > 0 ? locationIdRaw : null,
        reorderLevel: reorderLevel > 0 ? reorderLevel : undefined,
        minStockLevel: minStockLevel > 0 ? minStockLevel : undefined,
        currencyCode: currencyCandidate ? String(currencyCandidate) : undefined,
        batchNumber: this.getOptionalString(
          p["batch_number"] || p["batchNumber"]
        ),
        serialNumber: this.getOptionalString(
          p["serial_number"] || p["serialNumber"]
        ),
        barcode: barcodeCandidate,
        description: descriptionCandidate,
        brandName: brandCandidate,
        quantityOnHand,
        quantityAvailable,
        quantityAllocated,
        retailPrice: retailPrice > 0 ? retailPrice : undefined,
        promoPrice,
        hasPromotion,
        promotionName,
        discountPercent: discountPercent > 0 ? discountPercent : undefined,
        taxRate: taxRate > 0 ? taxRate : undefined,
        taxIsInclusive,
        isSerialized,
        isBatchManaged,
        allowDecimalQuantity,
        decimalPlaces: decimalPlaces > 0 ? decimalPlaces : undefined,
        packages,
        variants: normalizedVariants,
        rawProduct: product,
      };
    });
  }

  private resolveStockStatus(
    product: PosStoreProduct,
    inStock: number,
    reorderLevel: number = 0
  ): StockStatus {
    const p: Record<string, any> = product as Record<string, any>;
    if (p["is_in_stock"] === false || inStock <= 0) {
      return "Out of Stock";
    }

    if (p["is_low_stock"] === true) {
      return "Low Stock";
    }

    if (reorderLevel > 0 && inStock <= reorderLevel) {
      return "Low Stock";
    }

    if (inStock <= 10) {
      return "Low Stock";
    }

    return "In Stock";
  }

  public onQuickAction(actionId: QuickAction["id"]): void {
    if (actionId === "adjust") {
      this.startAdjustmentScreen();
      return;
    }

    if (actionId === "transfer") {
      this.startTransferWizard();
    }
  }

  public startAdjustmentScreen(): void {
    this.currentView = "adjustment";
    this.pendingAdjustmentDefaults = true;
    this.adjustmentSubmitErrorMessage = "";
    this.ensureAdjustmentDefaults();
  }

  public startTransferWizard(): void {
    this.currentView = "transfer-step-1";
    this.pendingTransferDefaults = true;
    this.transferSubmitErrorMessage = "";
    this.transferReferenceId = this.generateUUID();
    this.clearImportState();
    this.ensureTransferDefaults();
  }

  private generateUUID(): string {
    const randomHex = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).substring(1).toUpperCase();
    return 'TRF-' + randomHex() + '-' + randomHex();
  }

  public backToInventoryOverview(): void {
    this.currentView = "overview";
  }

  public goToTransferStep(step: 1 | 2 | 3): void {
    if (step === 1) {
      this.currentView = "transfer-step-1";
      return;
    }

    if (step === 2) {
      this.currentView = "transfer-step-2";
      return;
    }

    this.currentView = "transfer-step-3";
  }

  public addTransferItemFromProduct(
    row: StockLevelRow,
    variantId?: number | null
  ): void {
    const variants = row.variants || [];
    let selectedVarId: number | null = null;

    if (variantId !== undefined && variantId !== null && Number(variantId) > 0) {
      selectedVarId = Number(variantId);
    } else if (row.productVariantId && Number(row.productVariantId) > 0) {
      selectedVarId = Number(row.productVariantId);
    } else if (variants.length > 0 && variants[0]?.id > 0) {
      selectedVarId = Number(variants[0].id);
    }

    const matchedVariant = variants.find((v: any) => v.id === selectedVarId);
    const itemName = row.itemName;
    const itemSku = matchedVariant?.variant_sku || matchedVariant?.sku || row.sku;
    const uomId = matchedVariant?.uom_id || row.uomId;
    const unitCost = matchedVariant?.price || row.unitValue;
    const selectedVariantName = matchedVariant?.variant_name || "";

    const existing = this.transferItems.find(
      (item) =>
        item.productId === row.productId &&
        (item.productVariantId ?? null) === (selectedVarId ?? null)
    );
    if (existing) {
      existing.transferQty = Math.max(
        0,
        Number(existing.transferQty || 0) + 1
      );
      return;
    }

    const uniqueItemId = `transfer-${row.rowId}-${selectedVarId ?? "novar"}-${Date.now()}`;
    this.transferItems.push({
      id: uniqueItemId,
      sourceRowId: row.rowId,
      name: itemName,
      categoryPath: row.category,
      sku: itemSku,
      availableStock: row.inStock,
      transferQty: 1,
      unit: "Units",
      productId: row.productId,
      productVariantId: selectedVarId ? Number(selectedVarId) : null,
      uomId: uomId ? Number(uomId) : null,
      unitCost: unitCost || 0,
      currencyCode: row.currencyCode,
      batchNumber: row.batchNumber,
      serialNumber: row.serialNumber,
      variants,
      selectedVariantName,
    });
    this.transferSearchTerm = "";
  }

  public onTransferItemVariantChange(item: TransferItem): void {
    const rawVal = item.productVariantId;
    const varId =
      rawVal !== null &&
      rawVal !== undefined &&
      String(rawVal) !== "null" &&
      Number(rawVal) > 0
        ? Number(rawVal)
        : null;
    item.productVariantId = varId;

    if (item.variants && item.variants.length > 0 && varId) {
      const v = item.variants.find((x: any) => x.id === varId);
      if (v) {
        item.selectedVariantName = v.variant_name || v.name || "";
        if (v.variant_sku || v.sku) {
          item.sku = v.variant_sku || v.sku;
        }
        if (v.uom_id) {
          item.uomId = Number(v.uom_id);
        }
        if (v.price) {
          item.unitCost = Number(v.price);
        }
      }
    } else {
      item.selectedVariantName = "";
    }
  }

  public getTransferItemVariantName(item: TransferItem): string {
    if (item.selectedVariantName) {
      return item.selectedVariantName;
    }
    if (item.productVariantId && item.variants && item.variants.length > 0) {
      const v = item.variants.find(
        (x: any) => x.id === Number(item.productVariantId)
      );
      if (v) return v.variant_name || v.name || `Variant #${v.id}`;
    }
    return "";
  }

  public addAdjustmentLineFromProduct(row: StockLevelRow): void {
    const existing = this.adjustmentLines.find(
      (line) => line.sourceRowId === row.rowId
    );
    if (existing) {
      existing.newCount = Math.max(
        0,
        Number(existing.newCount || 0) + 1
      );
      return;
    }

    const reason = this.adjustmentReasonOptions[0] ?? "Manual Correction";
    this.adjustmentLines.push({
      id: `adj-${row.rowId}`,
      sourceRowId: row.rowId,
      productName: row.itemName,
      variant: row.category,
      sku: row.sku,
      currentStock: row.inStock,
      newCount: row.inStock,
      reasonCode: reason,
      unitCost: row.unitValue,
      currencyCode: row.currencyCode,
      productId: row.productId,
      productVariantId: row.productVariantId,
      uomId: row.uomId,
      batchNumber: row.batchNumber,
      serialNumber: row.serialNumber,
    });
    this.adjustmentSearchTerm = "";
  }

  public removeTransferItem(id: string): void {
    const index = this.transferItems.findIndex((item) => item.id === id);
    if (index >= 0) {
      this.transferItems.splice(index, 1);
    }
  }

  public clearImportState(): void {
    this.unmatchedImportItems = [];
    this.importSummary = null;
    this.importFileName = "";
  }

  public downloadSampleExcel(): void {
    try {
      const data = [
        {
          "SKU": "SKU-001",
          "Item Name": "Sample Item A",
          "Quantity": 10
        },
        {
          "SKU": "SKU-002",
          "Item Name": "Sample Item B",
          "Quantity": 5
        }
      ];

      const worksheet = XLSX.utils.json_to_sheet(data);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Sample Products");

      const excelBuffer: any = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'stock_transfer_sample.xlsx';
      link.click();
      window.URL.revokeObjectURL(url);
      this.toasty.success("Sample Excel file downloaded successfully.", "Download Complete");
    } catch (err) {
      console.error("Error generating Excel sample", err);
      this.toasty.error("Failed to generate sample Excel file.", "Download Error");
    }
  }

  public onExcelUpload(event: Event): void {
    const target = event.target as HTMLInputElement;
    if (!target.files || target.files.length === 0) {
      return;
    }
    const file = target.files[0];
    this.importFileName = file.name;
    this.unmatchedImportItems = [];
    this.importSummary = null;

    const reader = new FileReader();
    reader.onload = (e: any) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const rows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });
        this.processExcelRows(rows);
      } catch (err) {
        console.error("Error parsing Excel file", err);
        this.toasty.error("Failed to parse the Excel file. Please ensure it is a valid Excel format.", "Upload Error");
      }
    };
    reader.readAsArrayBuffer(file);
    target.value = "";
  }

  private processExcelRows(rows: any[]): void {
    if (!rows || rows.length === 0) {
      this.toasty.error("The uploaded file is empty.", "Upload Error");
      return;
    }

    let headerRowIndex = -1;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i] && rows[i].length > 0) {
        headerRowIndex = i;
        break;
      }
    }

    if (headerRowIndex === -1) {
      this.toasty.error("Could not find any data in the Excel file.", "Upload Error");
      return;
    }

    const headers = rows[headerRowIndex].map((h: any) => String(h || "").trim().toLowerCase());
    
    let skuIdx = headers.findIndex((h: string) => h === "sku" || h.includes("barcode") || h.includes("product sku") || h.includes("item sku"));
    let nameIdx = headers.findIndex((h: string) => h.includes("name") || h === "item" || h === "product");
    let qtyIdx = headers.findIndex((h: string) => h.includes("qty") || h.includes("quantity") || h.includes("count") || h.includes("number"));

    if (skuIdx === -1 && nameIdx === -1 && qtyIdx === -1) {
      skuIdx = 0;
      nameIdx = 1;
      qtyIdx = 2;
    } else {
      if (skuIdx === -1) {
        skuIdx = [0, 1, 2].find(idx => idx !== nameIdx && idx !== qtyIdx) ?? -1;
      }
      if (nameIdx === -1) {
        nameIdx = [0, 1, 2].find(idx => idx !== skuIdx && idx !== qtyIdx) ?? -1;
      }
      if (qtyIdx === -1) {
        qtyIdx = [0, 1, 2].find(idx => idx !== skuIdx && idx !== nameIdx) ?? -1;
      }
    }

    const startDataIndex = headerRowIndex + 1;
    let successCount = 0;
    let failedCount = 0;
    const unmatched: Array<{ sku?: string; name?: string; qty?: number; reason: string }> = [];
    const catalog = this.transferProductOptions;

    for (let i = startDataIndex; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.length === 0) continue;

      const hasContent = row.some((cell: any) => cell !== null && cell !== undefined && String(cell).trim() !== "");
      if (!hasContent) continue;

      const rawSku = skuIdx !== -1 && row[skuIdx] !== undefined ? String(row[skuIdx]).trim() : "";
      const rawName = nameIdx !== -1 && row[nameIdx] !== undefined ? String(row[nameIdx]).trim() : "";
      const rawQtyStr = qtyIdx !== -1 && row[qtyIdx] !== undefined ? String(row[qtyIdx]).trim() : "";
      
      const qty = parseInt(rawQtyStr, 10);

      if (isNaN(qty) || qty <= 0) {
        failedCount++;
        unmatched.push({
          sku: rawSku,
          name: rawName,
          qty: isNaN(qty) ? undefined : qty,
          reason: "Invalid quantity (must be greater than 0)"
        });
        continue;
      }

      if (!rawSku && !rawName) {
        failedCount++;
        unmatched.push({
          sku: rawSku,
          name: rawName,
          qty,
          reason: "Both SKU and Item Name are missing"
        });
        continue;
      }

      let matchedProduct: StockLevelRow | undefined;

      if (rawSku) {
        matchedProduct = catalog.find(
          (p) => p.sku.toLowerCase() === rawSku.toLowerCase()
        );
      }

      if (!matchedProduct && rawName) {
        matchedProduct = catalog.find(
          (p) => p.itemName.toLowerCase() === rawName.toLowerCase()
        );
      }

      if (!matchedProduct && rawName) {
        matchedProduct = catalog.find(
          (p) => p.itemName.toLowerCase().includes(rawName.toLowerCase())
        );
      }

      if (matchedProduct) {
        const existing = this.transferItems.find(
          (item) => item.sourceRowId === matchedProduct!.rowId
        );
        if (existing) {
          existing.transferQty = qty;
        } else {
          this.transferItems.push({
            id: matchedProduct.rowId,
            sourceRowId: matchedProduct.rowId,
            name: matchedProduct.itemName,
            categoryPath: matchedProduct.category,
            sku: matchedProduct.sku,
            availableStock: matchedProduct.inStock,
            transferQty: qty,
            unit: "Units",
            productId: matchedProduct.productId,
            productVariantId: matchedProduct.productVariantId,
            uomId: matchedProduct.uomId,
            unitCost: matchedProduct.unitValue,
            currencyCode: matchedProduct.currencyCode,
            batchNumber: matchedProduct.batchNumber,
            serialNumber: matchedProduct.serialNumber,
          });
        }
        successCount++;
      } else {
        failedCount++;
        unmatched.push({
          sku: rawSku,
          name: rawName,
          qty,
          reason: "Product not found in origin store catalog"
        });
      }
    }

    this.unmatchedImportItems = unmatched;
    this.importSummary = {
      total: successCount + failedCount,
      success: successCount,
      failed: failedCount
    };

    if (successCount > 0) {
      this.toasty.success(`Successfully imported ${successCount} products.`, "Import Successful");
    }
    if (failedCount > 0) {
      this.toasty.warning(`${failedCount} products could not be imported. Check the warnings below.`, "Import Warnings");
    }
  }

  public removeAdjustmentLine(id: string): void {
    const index = this.adjustmentLines.findIndex((line) => line.id === id);
    if (index >= 0) {
      this.adjustmentLines.splice(index, 1);
    }
  }

  public confirmAdjustment(): void {
    if (this.isSubmittingAdjustment) {
      return;
    }

    this.adjustmentSubmitErrorMessage = "";

    if (!this.adjustmentStoreId || !this.adjustmentStorageLocationId) {
      this.adjustmentSubmitErrorMessage =
        "Please select an adjustment store and storage location.";
      return;
    }

    if (this.adjustmentLines.length === 0) {
      this.adjustmentSubmitErrorMessage = "Please add at least one product.";
      return;
    }

    const itemsToSend = this.adjustmentLines.filter(
      (line) => this.getAdjustmentDelta(line) !== 0
    );

    if (itemsToSend.length === 0) {
      this.adjustmentSubmitErrorMessage =
        "No adjustments detected. Update counts before submitting.";
      return;
    }

    const movementDate = new Date().toISOString();
    const requests = itemsToSend.map((line) => {
      const payload = this.buildStockAdjustmentPayload(line, movementDate);
      return this.http.post(`${this.apiUrl}/api/stock-movements`, payload).pipe(
        catchError((error) => {
          console.error("Failed to create stock adjustment:", error);
          return of({ error: true, itemId: line.id });
        })
      );
    });

    this.isSubmittingAdjustment = true;

    forkJoin(requests).subscribe({
      next: (results) => {
        const failedCount = results.filter(
          (result: any) => result?.error
        ).length;
        if (failedCount > 0) {
          this.adjustmentSubmitErrorMessage = `${failedCount} item(s) failed to submit.`;
          this.toasty.error(
            `${failedCount} item(s) failed to submit. Please try again.`,
            'Adjustment Failed'
          );
        } else {
          this.adjustmentSubmitErrorMessage = '';
          this.toasty.success(
            'Stock adjustment submitted successfully.',
            'Adjustment Complete'
          );
          this.adjustmentLines = [];
          this.adjustmentRemarks = "";
          this.adjustmentSearchTerm = "";
          this.backToInventoryOverview();
        }
        this.isSubmittingAdjustment = false;
      },
      error: () => {
        this.adjustmentSubmitErrorMessage =
          "Unable to submit stock adjustment right now.";
        this.toasty.error(
          'Unable to submit stock adjustment right now. Please try again.',
          'Adjustment Failed'
        );
        this.isSubmittingAdjustment = false;
      },
    });
  }

  public confirmTransfer(): void {
    if (this.isSubmittingTransfer) {
      return;
    }

    this.transferSubmitErrorMessage = "";

    if (!this.originStoreId || !this.destinationStoreId) {
      this.transferSubmitErrorMessage = "Please select both origin and destination stores.";
      return;
    }

    if (!this.originStorageLocationId || !this.destinationStorageLocationId) {
      this.transferSubmitErrorMessage = "Please select storage locations for both stores.";
      return;
    }

    const itemsToSend = this.transferItems.filter(
      (item) => Number(item.transferQty) > 0
    );

    if (itemsToSend.length === 0) {
      this.transferSubmitErrorMessage = "Please add at least one item to transfer.";
      return;
    }

    const decoded = this.auth.getDecodedToken?.();
    const orgIdRaw = decoded?.['organization_id'] ?? decoded?.['organizationId'] ?? null;
    const organizationId = orgIdRaw ? parseInt(String(orgIdRaw), 10) : null;

    const payload = {
      expected_delivery_date: null,
      from_store_id: Number(this.originStoreId) || 0,
      items: itemsToSend.map((item) => {
        const pVarId =
          item.productVariantId !== null &&
          item.productVariantId !== undefined &&
          String(item.productVariantId) !== "null" &&
          Number(item.productVariantId) > 0
            ? Number(item.productVariantId)
            : null;
        return {
          batch_number: item.batchNumber || null,
          from_location_id: Number(this.originStorageLocationId) || 0,
          notes: null,
          product_id: Number(item.productId) || 0,
          product_variant_id: pVarId,
          requested_quantity: Number(item.transferQty) || 0,
          to_location_id: Number(this.destinationStorageLocationId) || 0,
          uom_id: item.uomId ? Number(item.uomId) : 0,
        };
      }),
      metadata: {},
      notes: this.transferRemarks || "",
      organization_id: organizationId || 1,
      request_date: new Date().toISOString(),
      requested_by: this.getLoggedInUserId(),
      to_store_id: Number(this.destinationStoreId) || 0,
      transfer_number: this.transferReferenceId || "",
    };

    this.isSubmittingTransfer = true;

    this.http.post(`${this.apiUrl}/api/transfer-requests`, payload).subscribe({
      next: (res: any) => {
        this.transferSubmitErrorMessage = '';
        const createdData = res?.data || res;
        this.createdTransfer = createdData;

        // Check if user has permission to approve
        if (this.hasTransferPermission()) {
          this.showApprovePopup = true;
          this.isSubmittingTransfer = false;
        } else {
          this.toasty.success(
            'Stock transfer initiated successfully.',
            'Transfer Complete'
          );
          this.transferItems = [];
          this.transferRemarks = "";
          this.transferSearchTerm = "";
          this.backToInventoryOverview();
          this.isSubmittingTransfer = false;
        }
      },
      error: (err) => {
        console.error("Failed to create stock transfer request:", err);
        this.transferSubmitErrorMessage = err?.error?.message || "Unable to initiate transfer right now.";
        this.toasty.error(
          this.transferSubmitErrorMessage,
          'Transfer Failed'
        );
        this.isSubmittingTransfer = false;
      }
    });
  }

  // Permission Check Helpers & Approval handlers
  public hasTransferPermission(): boolean {
    try {
      const navStr = sessionStorage.getItem('UI-navigations');
      if (!navStr) return false;
      const navData = JSON.parse(navStr);
      if (!navData || !navData.data) return false;

      // Search for the inventory module
      const inventoryModule = navData.data.find((m: any) => m.module_code === 'inventory');
      if (!inventoryModule || !inventoryModule.menus) return false;

      // Search for stock_overview menu
      const stockOverviewMenu = inventoryModule.menus.find((menu: any) => menu.menu_code === 'stock_overview');
      if (!stockOverviewMenu || !stockOverviewMenu.submenus) return false;

      // Search for stock_levels submenu
      const stockLevelsSubmenu = stockOverviewMenu.submenus.find((s: any) => s.submenu_code === 'stock_levels');
      if (!stockLevelsSubmenu || !stockLevelsSubmenu.required_permissions) return false;

      // Check if permission includes transfer (case-insensitive check to be safe against typo "trnasfer")
      return stockLevelsSubmenu.required_permissions.some((p: string) => {
        const lp = p.toLowerCase();
        return lp.includes('transfer') || lp.includes('trnasfer');
      });
    } catch (e) {
      console.error('Error checking transfer permissions', e);
      return false;
    }
  }

  public getStoreName(storeId: number | undefined | null): string {
    if (!storeId) return 'N/A';
    const store = this.stores.find(s => s.id === storeId);
    return store ? store.name : `Store ${storeId}`;
  }

  public approveCreatedTransfer(): void {
    if (!this.createdTransfer || !this.createdTransfer.id) {
      this.closeApprovePopup();
      return;
    }

    const decoded = this.auth.getDecodedToken?.();
    const userId = Number(decoded?.user_id ?? decoded?.userId ?? 0);

    const payload = { approved_by: userId || 1 };
    this.isApproveSubmitting = true;

    this.http.post(`${this.apiUrl}/api/transfer-requests/${this.createdTransfer.id}/approve`, payload).subscribe({
      next: (res: any) => {
        this.toasty.success(
          `Transfer Request ${this.createdTransfer.transfer_number || this.createdTransfer.id} approved successfully.`,
          'Approved Successfully'
        );
        this.isApproveSubmitting = false;
        this.showApprovePopup = false;
        
        // Reset wizard
        this.transferItems = [];
        this.transferRemarks = "";
        this.transferSearchTerm = "";
        this.backToInventoryOverview();
      },
      error: (err) => {
        console.error('Failed to approve transfer:', err);
        this.toasty.error(
          err?.error?.message || 'Unable to approve transfer right now.',
          'Approval Failed'
        );
        this.isApproveSubmitting = false;
        this.showApprovePopup = false;
        
        // Reset wizard anyway since creation was successful
        this.transferItems = [];
        this.transferRemarks = "";
        this.transferSearchTerm = "";
        this.backToInventoryOverview();
      }
    });
  }

  public closeApprovePopup(): void {
    this.showApprovePopup = false;
    this.createdTransfer = null;
    
    // Reset wizard
    this.transferItems = [];
    this.transferRemarks = "";
    this.transferSearchTerm = "";
    this.backToInventoryOverview();
  }

  public applyReasonToAll(): void {
    const reason = this.adjustmentLines[0]?.reasonCode ?? this.adjustmentReasonOptions[0];
    this.adjustmentLines.forEach((line) => {
      line.reasonCode = reason;
    });
  }

  public zeroOutAllLines(): void {
    this.adjustmentLines.forEach((line) => {
      line.newCount = 0;
    });
  }

  public getAdjustmentDelta(line: AdjustmentLine): number {
    return (Number(line.newCount) || 0) - (Number(line.currentStock) || 0);
  }

  public getAdjustmentDeltaLabel(line: AdjustmentLine): string {
    const delta = this.getAdjustmentDelta(line);
    return delta >= 0 ? `+${delta}` : String(delta);
  }

  public getAdjustmentDeltaClass(line: AdjustmentLine): string {
    const delta = this.getAdjustmentDelta(line);
    if (delta > 0) {
      return "bg-[#ecfdf3] text-[#027a48]";
    }
    if (delta < 0) {
      return "bg-[#fef2f2] text-[#b42318]";
    }
    return "bg-[#f2f4f7] text-[#475467]";
  }

  public formatSignedCurrency(value: number, currencyCode?: string): string {
    const abs = this.formatCurrency(Math.abs(value), currencyCode);
    return value >= 0 ? `+${abs}` : `-${abs}`;
  }

  public getCategoryClass(category: string): string {
    const normalized = category.toLowerCase();
    if (normalized === "electronics") {
      return "bg-[#eff8ff] text-[#175cd3]";
    }
    if (normalized === "machinery") {
      return "bg-[#f4f3ff] text-[#6938ef]";
    }
    if (normalized === "furniture") {
      return "bg-[#fff4ed] text-[#c4320a]";
    }
    return "bg-[#f2f4f7] text-[#475467]";
  }

  public getStatusClass(status: StockStatus): string {
    if (status === "Out of Stock") {
      return "text-[#d92d20]";
    }
    if (status === "Low Stock") {
      return "text-[#b54708]";
    }
    return "text-[#039855]";
  }

  public getStatusDotClass(status: StockStatus): string {
    if (status === "Out of Stock") {
      return "bg-[#f04438]";
    }
    if (status === "Low Stock") {
      return "bg-[#f59e0b]";
    }
    return "bg-[#12b76a]";
  }

  public getMarkerClass(tone: MarkerTone): string {
    return tone === "teal"
      ? "bg-[#14b8a6] shadow-[0_0_0_8px_rgba(20,184,166,0.18)]"
      : "bg-[#7f56d9] shadow-[0_0_0_8px_rgba(127,86,217,0.2)]";
  }

  public getTransferStockClass(value: number): string {
    if (value <= 25) {
      return "bg-[#fffaeb] text-[#b54708]";
    }
    return "bg-[#ecfdf3] text-[#027a48]";
  }

  public stepCircleClass(step: number): string {
    if (this.currentStep > step) {
      return "bg-[var(--color-selectedobj)] text-white";
    }
    if (this.currentStep === step) {
      return "bg-[var(--color-selectedobj)] text-white ring-4 ring-[var(--color-selectedobj)]/20";
    }
    return "bg-[#e4e7ec] text-[#667085]";
  }

  public stepLabelClass(step: number): string {
    return this.currentStep === step
      ? "text-[#101828]"
      : this.currentStep > step
        ? "text-[var(--color-selectedobj)]"
        : "text-[#667085]";
  }

  public trackBySku(_index: number, row: StockLevelRow): string {
    return row.rowId;
  }

  public trackByMarker(_index: number, marker: MapMarker): string {
    return marker.label;
  }

  public trackByTransferItem(_index: number, item: TransferItem): string {
    return item.id;
  }

  public trackByTransferProduct(_index: number, row: StockLevelRow): string {
    return row.rowId;
  }

  public trackByAdjustmentProduct(_index: number, row: StockLevelRow): string {
    return row.rowId;
  }

  public trackByAdjustmentLine(_index: number, line: AdjustmentLine): string {
    return line.id;
  }

  private extractNumber(values: unknown[]): number {
    for (const value of values) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
    return 0;
  }

  private getOptionalString(value: unknown): string | undefined {
    if (value === undefined || value === null) {
      return undefined;
    }
    const normalized = String(value).trim();
    return normalized.length > 0 ? normalized : undefined;
  }

  private truncateText(value: string, maxLength: number): string {
    const normalized = (value || "").trim();
    if (normalized.length <= maxLength) {
      return normalized;
    }
    return `${normalized.slice(0, maxLength - 1)}…`;
  }

  public onOriginStoreChange(storeId: number | null): void {
    this.originStoreId = storeId;
    this.originStorageLocationId = null;
    this.originStorageLocations = [];
    this.originLocationsErrorMessage = "";
    this.transferItems = [];
    this.transferSearchTerm = "";
    this.transferProductErrorMessage = "";
    this.clearImportState();

    if (!storeId) {
      return;
    }

    this.loadStorageLocations(storeId, "origin");
    this.loadTransferProductsForStore(storeId);
  }

  public onDestinationStoreChange(storeId: number | null): void {
    this.destinationStoreId = storeId;
    this.destinationStorageLocationId = null;
    this.destinationStorageLocations = [];
    this.destinationLocationsErrorMessage = "";

    if (!storeId) {
      return;
    }

    this.loadStorageLocations(storeId, "destination");
  }

  public onAdjustmentStoreChange(storeId: number | null): void {
    this.adjustmentStoreId = storeId;
    this.adjustmentStorageLocationId = null;
    this.adjustmentStorageLocations = [];
    this.adjustmentLocationsErrorMessage = "";
    this.adjustmentLines = [];
    this.adjustmentSearchTerm = "";
    this.adjustmentSubmitErrorMessage = "";

    if (!storeId) {
      return;
    }

    this.loadAdjustmentLocations(storeId);
  }

  private ensureTransferDefaults(): void {
    if (this.stores.length === 0) {
      this.pendingTransferDefaults = true;
      return;
    }

    this.pendingTransferDefaults = false;

    if (!this.originStoreId) {
      this.originStoreId = this.stores[0]?.id ?? null;
    }

    if (!this.destinationStoreId || this.destinationStoreId === this.originStoreId) {
      const fallback =
        this.stores.find((store) => store.id !== this.originStoreId)?.id ??
        this.originStoreId;
      this.destinationStoreId = fallback ?? null;
    }

    if (this.originStoreId) {
      this.loadStorageLocations(this.originStoreId, "origin");
      this.loadTransferProductsForStore(this.originStoreId);
    }

    if (this.destinationStoreId) {
      this.loadStorageLocations(this.destinationStoreId, "destination");
    }
  }

  private ensureAdjustmentDefaults(): void {
    if (this.stores.length === 0) {
      this.pendingAdjustmentDefaults = true;
      return;
    }

    this.pendingAdjustmentDefaults = false;

    if (!this.adjustmentStoreId) {
      this.adjustmentStoreId =
        this.selectedStoreId !== "all"
          ? Number(this.selectedStoreId)
          : this.stores[0]?.id ?? null;
    }

    if (this.adjustmentStoreId) {
      this.loadAdjustmentLocations(this.adjustmentStoreId);
    }
  }

  private loadStorageLocations(
    storeId: number,
    target: "origin" | "destination"
  ): void {
    const cached = this.storageLocationsCache.get(storeId);
    if (cached) {
      if (target === "origin") {
        this.originStorageLocations = cached;
      } else {
        this.destinationStorageLocations = cached;
      }
      return;
    }

    if (target === "origin") {
      this.isLoadingOriginLocations = true;
      this.originLocationsErrorMessage = "";
    } else {
      this.isLoadingDestinationLocations = true;
      this.destinationLocationsErrorMessage = "";
    }

    this.http
      .get<StorageLocationResponse>(
        `${this.apiUrl}/api/stores/${storeId}/storage-locations`
      )
      .subscribe({
        next: (response) => {
          const locations = Array.isArray(response?.data) ? response.data : [];
          const filtered = locations.filter(
            (location) => location?.id && location.is_active !== false
          );
          this.storageLocationsCache.set(storeId, filtered);

          if (target === "origin") {
            this.originStorageLocations = filtered;
            this.isLoadingOriginLocations = false;
          } else {
            this.destinationStorageLocations = filtered;
            this.isLoadingDestinationLocations = false;
          }
        },
        error: (error) => {
          console.error("Failed to fetch storage locations:", error);
          if (target === "origin") {
            this.originStorageLocations = [];
            this.isLoadingOriginLocations = false;
            this.originLocationsErrorMessage =
              "Unable to load storage locations.";
          } else {
            this.destinationStorageLocations = [];
            this.isLoadingDestinationLocations = false;
            this.destinationLocationsErrorMessage =
              "Unable to load storage locations.";
          }
        },
      });
  }

  private loadAdjustmentLocations(storeId: number): void {
    const cached = this.storageLocationsCache.get(storeId);
    if (cached) {
      this.adjustmentStorageLocations = cached;
      if (!this.adjustmentStorageLocationId && cached.length > 0) {
        this.adjustmentStorageLocationId = cached[0].id ?? null;
      }
      return;
    }

    this.isLoadingAdjustmentLocations = true;
    this.adjustmentLocationsErrorMessage = "";

    this.http
      .get<StorageLocationResponse>(
        `${this.apiUrl}/api/stores/${storeId}/storage-locations`
      )
      .subscribe({
        next: (response) => {
          const locations = Array.isArray(response?.data) ? response.data : [];
          const filtered = locations.filter(
            (location) => location?.id && location.is_active !== false
          );
          this.storageLocationsCache.set(storeId, filtered);
          this.adjustmentStorageLocations = filtered;
          if (!this.adjustmentStorageLocationId && filtered.length > 0) {
            this.adjustmentStorageLocationId = filtered[0].id ?? null;
          }
          this.isLoadingAdjustmentLocations = false;
        },
        error: (error) => {
          console.error("Failed to fetch adjustment locations:", error);
          this.adjustmentStorageLocations = [];
          this.isLoadingAdjustmentLocations = false;
          this.adjustmentLocationsErrorMessage =
            "Unable to load storage locations.";
        },
      });
  }

  private loadTransferProductsForStore(storeId: number): void {
    const cached = this.transferProductsByStore.get(storeId);
    if (cached) {
      return;
    }

    const store = this.stores.find((item) => item.id === storeId);
    if (!store) {
      return;
    }

    this.isLoadingTransferProducts = true;
    this.transferProductErrorMessage = "";

    this.http
      .get<PosStoreProductsResponse>(
        `${this.apiUrl}/api/pos/stores/${storeId}/products`
      )
      .subscribe({
        next: (response) => {
          const rows = this.mapStoreProducts(response, store);
          this.transferProductsByStore.set(storeId, rows);
          this.isLoadingTransferProducts = false;
        },
        error: (error) => {
          console.error("Failed to fetch transfer products:", error);
          this.isLoadingTransferProducts = false;
          this.transferProductErrorMessage =
            "Unable to load products for the selected store.";
        },
      });
  }


  private buildStockAdjustmentPayload(
    line: AdjustmentLine,
    movementDate: string
  ): Record<string, any> {
    const delta = this.getAdjustmentDelta(line);
    const quantity = Number(delta) || 0;
    const costPerUnit = Number(line.unitCost) || 0;
    const referenceId = this.parseAdjustmentReferenceId();
    const locationId = this.adjustmentStorageLocationId || 0;
    const storeId = this.adjustmentStoreId || 0;

    return {
      batch_number: line.batchNumber || null,
      cost_per_unit: String(costPerUnit),
      from_location_id: locationId,
      from_store_id: storeId,
      metadata: {
        remarks: this.adjustmentRemarks || "",
        adjustment_store: this.getStoreLabel(this.adjustmentStoreId),
        adjustment_location: this.getStorageLocationLabel(
          this.adjustmentStorageLocations,
          this.adjustmentStorageLocationId
        ),
        reason_code: line.reasonCode,
        count_type: this.adjustmentCountType,
        current_stock: line.currentStock,
        new_count: line.newCount,
      },
      movement_date: movementDate,
      movement_type: "Adjustment",
      posted_by: this.getLoggedInUserId(),
      product_id: line.productId || 0,
      product_variant_id: line.productVariantId || null,
      quantity: String(quantity),
      reference_id: referenceId,
      reference_type: line.reasonCode || "Adjustment",
      serial_number: line.serialNumber || null,
      status: "Pending",
      to_location_id: locationId,
      to_store_id: storeId,
      total_value: String(costPerUnit * quantity),
      uom_id: line.uomId || 0,
    };
  }

  private parseReferenceId(): number {
    const direct = Number(this.transferReferenceId);
    if (Number.isFinite(direct)) {
      return direct;
    }

    const digitsOnly = Number(
      String(this.transferReferenceId).replace(/\D+/g, "")
    );
    return Number.isFinite(digitsOnly) ? digitsOnly : 0;
  }

  private parseAdjustmentReferenceId(): number {
    const direct = Number(this.adjustmentReferenceId);
    if (Number.isFinite(direct)) {
      return direct;
    }

    const digitsOnly = Number(
      String(this.adjustmentReferenceId).replace(/\D+/g, "")
    );
    return Number.isFinite(digitsOnly) ? digitsOnly : 0;
  }

  private getLoggedInUserId(): number {
    const decoded = this.auth.getDecodedToken?.();
    // Prefer the explicit 'user_id' key from the decoded token
    const raw = decoded?.['user_id'] ?? decoded?.['userId'] ?? null;
    const parsed = Number(raw);
    console.log('[Auth] decoded token user_id:', raw, '→ posted_by:', parsed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  private getStoreLabel(storeId: number | null): string {
    if (!storeId) {
      return "Select store";
    }

    return this.stores.find((store) => store.id === storeId)?.name ?? "Store";
  }

  private getStorageLocationLabel(
    locations: StorageLocation[],
    locationId: number | null
  ): string {
    if (!locationId) {
      return "Select location";
    }

    const location = locations.find((item) => item.id === locationId);
    if (!location) {
      return "Select location";
    }

    const labelParts = [location.code, location.name].filter(Boolean);
    return labelParts.join(" - ") || "Storage location";
  }

  private refreshAdjustmentProductsCache(): void {
    this.adjustmentProductsByStore.clear();

    for (const row of this.stockRows) {
      const list = this.adjustmentProductsByStore.get(row.storeId) ?? [];
      list.push(row);
      this.adjustmentProductsByStore.set(row.storeId, list);
    }
  }

  public get defaultCurrencyCode(): string {
    return localStorage.getItem("currency_code") || "SAR";
  }

  public get activeCurrencyCode(): string {
    if (this.selectedStoreId !== "all") {
      const storeRow = this.stockRows.find(
        (r) => r.storeId === this.selectedStoreId && r.currencyCode
      );
      if (storeRow?.currencyCode) {
        return storeRow.currencyCode;
      }
      const store = this.stores.find((s) => s.id === this.selectedStoreId);
      if (store?.currency_code) {
        return store.currency_code;
      }
    }
    const anyRow = this.stockRows.find((r) => r.currencyCode);
    return anyRow?.currencyCode || this.defaultCurrencyCode;
  }

  public formatCurrency(value: number, currencyCode?: string): string {
    const currency = (
      currencyCode ||
      this.activeCurrencyCode ||
      this.defaultCurrencyCode
    )
      .trim()
      .toUpperCase();
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value);
    } catch {
      return `${currency} ${value.toFixed(2)}`;
    }
  }

  public exportToExcel(): void {
    if (this.stockRows.length === 0) {
      this.toasty.warning("No stock items to export.", "Export");
      return;
    }

    try {
      const exportData = this.filteredRows.map((row) => ({
        SKU: row.sku,
        "Item Name": row.itemName,
        Category: row.category,
        Store: row.storeName,
        Location: row.location,
        "In Stock": row.inStock,
        "Unit Value": `${row.currencyCode || this.activeCurrencyCode} ${row.unitValue.toFixed(2)}`,
        "Total Value": `${row.currencyCode || this.activeCurrencyCode} ${(row.inStock * row.unitValue).toFixed(2)}`,
        Status: row.status,
      }));

      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Stock Levels");

      const excelBuffer: any = XLSX.write(workbook, {
        bookType: "xlsx",
        type: "array",
      });
      const blob = new Blob([excelBuffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `stock_levels_${new Date().toISOString().slice(0, 10)}.xlsx`;
      link.click();
      window.URL.revokeObjectURL(url);
      this.toasty.success(
        "Stock levels exported successfully.",
        "Export Complete"
      );
    } catch (err) {
      console.error("Failed to export stock levels:", err);
      this.toasty.error("Failed to export stock levels.", "Export Error");
    }
  }
}
