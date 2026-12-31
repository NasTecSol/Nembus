import { CommonModule } from "@angular/common";
import { HttpClient, HttpParams } from "@angular/common/http";
import { Component, OnInit, OnDestroy, inject } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { environment } from "../../../../../environments/environment";
import { TranslateModule } from "@ngx-translate/core";
import { Subscription } from "rxjs";
import { StoreService, StoreData } from "../../../../core/services/store.service";
import { ToastyService } from "../../../../core/services/toasty.service";
import { CurrencyService } from "../../../../core/services/currency.service";

type ProductStatus = "Active" | "Inactive";
type StockFilterStatus = "all" | "low" | "non_low";
type ProductType = "Physical" | "Digital";
type StockHealthStatus = "Optimal" | "Low Stock" | "Critical";
type AdjustmentAction = "+" | "-";
type StockUpdateAdjustmentType =
  | "Increment (+)"
  | "Decrement (-)"
  | "Set Exact Quantity";
type StockMovementType = "Stock In" | "Stock Out" | "Transfer" | "Adjustment";
type StockMovementStatus = "Completed" | "In Transit" | "Pending";

type ProductTableColumn = "sku" | "category" | "brand" | "type" | "uom" | "price" | "stock" | "status";

interface CatalogVariant {
  id: number;
  is_active: boolean;
  variant_sku: string;
  variant_name: string;
  variant_attributes?: Record<string, string>;
}

interface CatalogInventory {
  stock_id: number;
  store_id: number;
  store_name?: string;
  reorder_level: number;
  max_stock_level: number;
  quantity_on_hand: number;
  reorder_quantity: number;
  quantity_on_order: number;
  product_variant_id: number;
  quantity_allocated: number;
  quantity_available: number;
  storage_location_id: number;
  storage_location_code: string;
  storage_location_name: string;
  quantity_in_transit?: number;
  metadata?: Record<string, any>;
  product_id?: number;
}

interface CatalogProductResponseItem {
  id: number;
  sku: string;
  name: string;
  description: string;
  is_active: boolean;
  category_id?: number;
  category_name: string;
  brand_name?: string;
  variants?: CatalogVariant[];
  inventory?: CatalogInventory[];
  [key: string]: any;
}

interface CatalogResponse {
  statusCode?: number;
  message?: string;
  data?: CatalogProductResponseItem[] | any;
  total?: number;
  total_count?: number;
  count?: number;
  has_next?: boolean;
  hasNext?: boolean;
  meta?: {
    total?: number;
    has_next?: boolean;
    hasNext?: boolean;
  };
  pagination?: {
    total?: number;
    has_next?: boolean;
    hasNext?: boolean;
  };
}

interface ProductRow {
  id: number;
  sku: string;
  name: string;
  category: string;
  categoryPath: string;
  categoryId: number | null;
  categoryCode?: string;
  brandId?: number | null;
  brandName?: string | null;
  brandCode?: string | null;
  manufacturer: string;
  weight: string;
  type: ProductType;
  basePrice: string;
  basePriceValue: number | null;
  stock: number | null;
  status: ProductStatus;
  description: string;
  variants: CatalogVariant[];
  inventory: CatalogInventory[];
  productTypeRaw?: string;
  isSerialized?: boolean;
  isBatchManaged?: boolean;
  isSellable?: boolean;
  isPurchasable?: boolean;
  allowDecimalQuantity?: boolean;
  trackInventory?: boolean;
  taxCategoryId?: number | null;
  taxCategoryName?: string | null;
  taxRate?: number;
  taxInclusive?: boolean;
  baseUomId?: number;
  baseUomCode?: string;
  baseUomName?: string;
  uomConversions?: any[];
  prices?: any[];
  barcodes?: any[];
}

interface SummaryCard {
  label: string;
  value: string;
  iconClass: string;
  iconColorClass: string;
  iconBgClass: string;
}

interface EditKpiCard {
  title: string;
  value: string;
  subtitle: string;
  badgeText: string;
  badgeClass: string;
  iconClass: string;
  iconColorClass: string;
  iconBgClass: string;
}

interface LocationStockRow {
  stockId: number;
  store: string;
  exactLocation: string;
  onHand: number;
  allocated: number;
  available: number;
  reorderLevel: number;
  status: StockHealthStatus;
}

interface QuickAction {
  id: "transfer" | "barcode" | "supplier";
  title: string;
  subtitle: string;
  iconClass: string;
}

interface StockUpdateForm {
  locationStockId: string;
  adjustmentType: StockUpdateAdjustmentType;
  quantity: number;
  reasonCode: string;
  referenceNumber: string;
  notes: string;
}

interface StockMovementHistoryRow {
  id: string;
  dateTime: string;
  movementType: StockMovementType;
  reference: string;
  fromTo: string;
  location: string;
  quantity: number;
  performedBy: string;
  status: StockMovementStatus;
}

interface StockMovementHistoryResponse {
  data?: any[];
  results?: any[];
  items?: any[];
}

interface InventoryStockUpsertPayload {
  max_stock_level: string;
  metadata: Record<string, any>;
  product_id: number;
  product_variant_id: number | null;
  quantity_allocated: string;
  quantity_available: string;
  quantity_in_transit: string;
  quantity_on_hand: string;
  quantity_on_order: string;
  reorder_level: string;
  reorder_quantity: string;
  storage_location_id: number;
  store_id: number;
}

import { AuthService } from "../../../../core/services/auth.service";

@Component({
  selector: "app-itemslist",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./itemslist.component.html",
})
export class ItemslistComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  private readonly apiUrl = environment.baseUrl;
  private storeSub?: Subscription;
  private productsSub?: Subscription;
  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly searchDebounceMs = 350;
  private readonly lowStockThreshold = 20;

  get organizationId(): number {
    return this.authService.getOrganizationId();
  }

  constructor(
    private readonly router: Router,
    private readonly http: HttpClient,
    private readonly storeService: StoreService,
    private readonly toasty: ToastyService,
    private readonly authService: AuthService
  ) { }

  public readonly pageSizeOptions: number[] = [20, 50, 100, 200, 500];

  public readonly quickActions: QuickAction[] = [
    {
      id: "transfer",
      title: "ITEMS_LIST.QUICK_ACTIONS.TRANSFER",
      subtitle: "ITEMS_LIST.QUICK_ACTIONS.TRANSFER_SUB",
      iconClass: "fa fa-random",
    },
    {
      id: "barcode",
      title: "ITEMS_LIST.QUICK_ACTIONS.BARCODE",
      subtitle: "ITEMS_LIST.QUICK_ACTIONS.BARCODE_SUB",
      iconClass: "fa fa-barcode",
    },
    {
      id: "supplier",
      title: "ITEMS_LIST.QUICK_ACTIONS.SUPPLIER",
      subtitle: "ITEMS_LIST.QUICK_ACTIONS.SUPPLIER_SUB",
      iconClass: "fa fa-envelope",
    },
  ];

  public readonly movementTypes: string[] = [
    "Adjustment",
    "Transfer",
    "Cycle Count",
  ];
  public readonly stockUpdateAdjustmentTypes: StockUpdateAdjustmentType[] = [
    "Increment (+)",
    "Decrement (-)",
    "Set Exact Quantity",
  ];
  public readonly stockUpdateReasonCodes: string[] = [
    "Purchase Restock",
    "Sales Return",
    "Cycle Count Adjustment",
    "Manual Correction",
    "Damaged Goods",
  ];

  public readonly stockStatusOptions: Array<{ value: StockFilterStatus; label: string }> = [
    { value: "all", label: "ITEMS_LIST.FILTER_ALL" },
    { value: "low", label: "ITEMS_LIST.FILTER_LOW_STOCK" },
    { value: "non_low", label: "ITEMS_LIST.FILTER_NON_LOW_STOCK" },
  ];

  public readonly typeOptions: Array<ProductType | "All"> = [
    "All",
    "Physical",
    "Digital",
  ];

  public searchTerm = "";
  public selectedCategory = "All";
  public selectedStockStatus: StockFilterStatus = "all";
  public selectedType: ProductType | "All" = "All";
  public isColumnPickerOpen = false;
  public readonly productTableColumns: Array<{ key: ProductTableColumn; label: string }> = [
    { key: "sku", label: "SKU" },
    { key: "category", label: "Category" },
    { key: "brand", label: "Brand" },
    { key: "type", label: "Type" },
    { key: "uom", label: "Base UOM" },
    { key: "price", label: "Base price" },
    { key: "stock", label: "Stock" },
    { key: "status", label: "Status" },
  ];
  public visibleProductColumns: Record<ProductTableColumn, boolean> = {
    sku: true, category: true, brand: true, type: true, uom: true, price: true, stock: true, status: true,
  };
  public currentPage = 1;
  public limit = 100;
  public isEditMode = false;
  public isLoading = false;
  public errorMessage = "";
  public isUpdateStockModalOpen = false;
  public isHistoryModalOpen = false;
  public isUpdatingStock = false;
  public stockUpdateErrorMessage = "";
  public selectedVariantId: number | null = null;
  public selectedStockId: number | null = null;
  
  // Tab & Barcode Printing State
  public selectedDetailTab: 'inventory' | 'pricing' | 'barcodes' | 'general' | 'conversions' = 'general';
  public isBarcodePrintModalOpen = false;
  public barcodePrintQty = 1;
  public barcodePrintSelectedValue = '';
  public barcodePrintIncludePrice = true;
  public barcodePrintIncludeName = true;

  // Edit forms states
  public activePriceLists: any[] = [];
  public activeUoms: any[] = [];
  public newBarcodeValue = "";
  public newBarcodeType = "EAN13";
  public newBarcodeIsPrimary = false;
  public newBarcodeUomId: number | null = null;
  
  public newPriceValue: number | null = null;
  public newPriceListId: number | null = null;
  public newPriceUomId: number | null = null;
  public newPriceMinQuantity = 1;
  public newPriceValidFrom = "";
  public newPriceValidTo = "";
  
  public editingPriceId: number | null = null;
  public editingPriceValue: number | null = null;

  // UOM Conversion state
  public newConversionFromUomId: number | null = null;
  public newConversionToUomId: number | null = null;
  public newConversionFactor: number | null = null;
  public newConversionIsDefault = false;
  public isAddingConversion = false;
  public conversionErrorMessage = "";

  public editingConversionId: number | null = null;
  public editingConversionFactor: number | null = null;
  public editingConversionIsDefault = false;
  public isUpdatingConversion = false;

  private _totalProducts = 0;
  public get totalProducts(): number {
    return this._totalProducts;
  }
  public set totalProducts(val: number) {
    this._totalProducts = val;
  }
  public selectedProduct: ProductRow | null = null;
  public products: ProductRow[] = [];
  public categoryOptions: string[] = ["All"];

  private hasNextPage = false;
  private totalFromApi: number | null = null;
  private readonly categoryIdByName = new Map<string, number>();
  private readonly categoryNameById = new Map<number, string>();

  public adjustmentForm: {
    movementType: string;
    storageLocation: string;
    quantity: number;
    action: AdjustmentAction;
    notes: string;
  } = {
      movementType: "Adjustment",
      storageLocation: "",
      quantity: 0,
      action: "-",
      notes: "",
    };
  public stockUpdateForm: StockUpdateForm = this.createDefaultStockUpdateForm();
  public selectedHistoryMovementType: StockMovementType | "All Movements" =
    "All Movements";
  public selectedHistoryLocation = "All Locations";
  public historyStartDate = "";
  public historyEndDate = "";
  public isHistoryLoading = false;
  private historyRows: StockMovementHistoryRow[] = [];
  private storeNameMap = new Map<number, string>();

  ngOnInit(): void {
    this.fetchStores();
    this.fetchCategories();
    this.storeSub = this.storeService.storeData$.subscribe((store) => {
      if (store?.id && store?.name && !this.storeNameMap.has(store.id)) {
        this.storeNameMap.set(store.id, store.name);
      }
      this.currentPage = 1;
      this.fetchProducts(store);
    });
    this.fetchActivePriceLists();
    this.fetchActiveUoms();
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
    this.productsSub?.unsubscribe();
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
    }
  }

  public onSearchTermChange(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
    }
    this.searchDebounceTimer = setTimeout(() => {
      this.currentPage = 1;
      this.fetchProducts();
    }, this.searchDebounceMs);
  }

  private fetchStores(): void {
    this.http.get<any>(`${environment.baseUrl}/api/stores`).subscribe({
      next: (response) => {
        const stores = Array.isArray(response?.data)
          ? response.data
          : Array.isArray(response?.stores)
            ? response.stores
            : Array.isArray(response)
              ? response
              : [];
        const nextMap = new Map<number, string>();
        for (const s of stores) {
          const id = Number(s?.id);
          if (Number.isFinite(id) && id > 0 && s?.name) {
            nextMap.set(id, String(s.name));
          }
        }
        this.storeNameMap = nextMap;
      },
      error: (error) => {
        console.warn("Failed to fetch stores for name lookup:", error);
      },
    });
  }

  private getStoreId(): number | null {
    try {
      const storeDataStr = localStorage.getItem("store_data");
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        if (storeData && storeData.id) {
          return Number(storeData.id);
        }
      }
    } catch (e) {
      console.error("Error parsing store_data from localStorage:", e);
    }
    const storeId = localStorage.getItem("store_id");
    return storeId ? Number(storeId) : null;
  }

  public getSelectedCategoryId(): number | undefined {
    if (!this.selectedCategory || this.selectedCategory === "All" || this.selectedCategory === "0") {
      return undefined;
    }
    const asNum = Number(this.selectedCategory);
    if (Number.isFinite(asNum) && asNum > 0) {
      return asNum;
    }
    return this.categoryIdByName.get(this.selectedCategory);
  }

  private fetchCategories(): void {
    this.http.get<any>(`${this.apiUrl}/api/pos/categories`).subscribe({
      next: (res) => {
        let list: any[] = [];
        if (res?.data && Array.isArray(res.data)) {
          list = res.data;
        } else if (Array.isArray(res)) {
          list = res;
        } else if (res?.categories && Array.isArray(res.categories)) {
          list = res.categories;
        }

        list.forEach((cat) => {
          const name = (cat.category_name || cat.name || "").trim();
          const id = Number(cat.category_id ?? cat.id);
          if (name && Number.isFinite(id) && id > 0) {
            this.categoryIdByName.set(name, id);
            this.categoryNameById.set(id, name);
          }
          if (cat.parent_category_name && cat.parent_category_id) {
            const parentName = String(cat.parent_category_name).trim();
            const parentId = Number(cat.parent_category_id);
            if (parentName && Number.isFinite(parentId) && parentId > 0) {
              this.categoryIdByName.set(parentName, parentId);
              this.categoryNameById.set(parentId, parentName);
            }
          }
        });

        const names = Array.from(this.categoryIdByName.keys()).sort();
        const currentOptionsWithoutAll = this.categoryOptions.filter(c => c !== "All");
        const combined = new Set([...currentOptionsWithoutAll, ...names]);
        this.categoryOptions = ["All", ...Array.from(combined).sort()];
      },
      error: (err) => {
        console.warn("Could not prefetch categories:", err);
      }
    });
  }

  public get allFilteredProducts(): ProductRow[] {
    const query = this.searchTerm.trim().toLowerCase();
    const serverSearch = query.length > 0;
    const selectedCategoryId = this.getSelectedCategoryId();

    return this.products.filter((product) => {
      const matchesSearch =
        serverSearch ||
        query.length === 0 ||
        product.sku.toLowerCase().includes(query) ||
        product.name.toLowerCase().includes(query) ||
        product.category.toLowerCase().includes(query);

      const matchesCategory =
        this.selectedCategory === "All" ||
        (selectedCategoryId !== undefined &&
          product.categoryId !== null &&
          product.categoryId === selectedCategoryId) ||
        product.category === this.selectedCategory;

      const matchesType =
        this.selectedType === "All" || product.type === this.selectedType;

      const matchesStock =
        this.selectedStockStatus === "all" ||
        !serverSearch ||
        (this.selectedStockStatus === "low" && this.isLowStock(product)) ||
        (this.selectedStockStatus === "non_low" && !this.isLowStock(product));

      return matchesSearch && matchesCategory && matchesType && matchesStock;
    });
  }

  public get filteredProducts(): ProductRow[] {
    return this.allFilteredProducts;
  }

  public get summaryCards(): SummaryCard[] {
    const categoriesCount = new Set(this.products.map((p) => p.category)).size;
    const lowStockItems = this.products.filter((product) =>
      this.isLowStock(product)
    ).length;

    const inventoryValue = this.products.reduce((total, product) => {
      if (product.basePriceValue === null || product.stock === null) {
        return total;
      }
      return total + product.basePriceValue * product.stock;
    }, 0);

    return [
      {
        label: "ITEMS_LIST.SUMMARY.TOTAL_CATEGORIES",
        value: String(categoriesCount),
        iconClass: "fa fa-tags",
        iconColorClass: "text-[var(--color-selectedobj)]",
        iconBgClass: "bg-[var(--color-selectedobj)]/10",
      },
      {
        label: "ITEMS_LIST.SUMMARY.LOW_STOCK_ITEMS",
        value: String(lowStockItems),
        iconClass: "fa fa-exclamation-triangle",
        iconColorClass: "text-[#f59e0b]",
        iconBgClass: "bg-[#fef3c7]",
      },
      {
        label: "ITEMS_LIST.SUMMARY.INVENTORY_VALUE",
        value: inventoryValue > 0 ? this.formatCompactCurrency(inventoryValue) : "N/A",
        iconClass: "fa fa-money",
        iconColorClass: "text-[#f97316]",
        iconBgClass: "bg-[#ffedd5]",
      },
    ];
  }

  public get editKpis(): EditKpiCard[] {
    const rows = this.stockByLocationRows;
    const onHand = rows.reduce((sum, row) => sum + row.onHand, 0);
    const allocated = rows.reduce((sum, row) => sum + row.allocated, 0);
    const available = rows.reduce((sum, row) => sum + row.available, 0);
    const lowStockLocations = rows.filter((row) => row.status !== "Optimal").length;

    return [
      {
        title: "ITEMS_LIST.KPI.ON_HAND_TOTAL",
        value: onHand.toLocaleString(),
        subtitle: "ITEMS_LIST.KPI.ON_HAND_SUB",
        badgeText: "+0%",
        badgeClass: "text-[var(--color-selectedobj)] bg-[var(--color-selectedobj)]/10",
        iconClass: "fa fa-archive",
        iconColorClass: "text-[var(--color-selectedobj)]",
        iconBgClass: "bg-[var(--color-selectedobj)]/10",
      },
      {
        title: "ITEMS_LIST.KPI.ALLOCATED",
        value: allocated.toLocaleString(),
        subtitle: "ITEMS_LIST.KPI.ALLOCATED_SUB",
        badgeText: "ITEMS_LIST.KPI.BADGE_DEMAND",
        badgeClass: "text-[#f59e0b] bg-[#fffbeb]",
        iconClass: "fa fa-random",
        iconColorClass: "text-[#f59e0b]",
        iconBgClass: "bg-[#fef3c7]",
      },
      {
        title: "ITEMS_LIST.KPI.AVAILABLE",
        value: available.toLocaleString(),
        subtitle: "ITEMS_LIST.KPI.AVAILABLE_SUB",
        badgeText: "ITEMS_LIST.KPI.BADGE_READY",
        badgeClass: "text-[var(--color-selectedobj)] bg-[var(--color-selectedobj)]/10",
        iconClass: "fa fa-check-circle",
        iconColorClass: "text-[var(--color-selectedobj)]",
        iconBgClass: "bg-[var(--color-selectedobj)]/10",
      },
      {
        title: "ITEMS_LIST.KPI.LOW_STOCK_LOCATIONS",
        value: lowStockLocations.toString().padStart(2, "0"),
        subtitle: "ITEMS_LIST.KPI.LOW_STOCK_SUB",
        badgeText: lowStockLocations > 0 ? "ITEMS_LIST.KPI.BADGE_CRITICAL" : "ITEMS_LIST.KPI.BADGE_NORMAL",
        badgeClass:
          lowStockLocations > 0
            ? "text-[#ef4444] bg-[#fef2f2]"
            : "text-[var(--color-selectedobj)] bg-[var(--color-selectedobj)]/10",
        iconClass: "fa fa-exclamation-circle",
        iconColorClass: lowStockLocations > 0 ? "text-[#ef4444]" : "text-[var(--color-selectedobj)]",
        iconBgClass: lowStockLocations > 0 ? "bg-[#fef2f2]" : "bg-[var(--color-selectedobj)]/10",
      },
    ];
  }

  public get stockByLocationRows(): LocationStockRow[] {
    return this.getSelectedVariantInventoryRows().map((row) => {
      const onHand = this.toNumber(row.quantity_on_hand);
      const allocated = this.toNumber(row.quantity_allocated);
      const available = this.toNumber(row.quantity_available);
      const reorderLevel = this.toNumber(row.reorder_level);
      const storeId = this.toNumber(row.store_id);
      const storeName =
        row.store_name ||
        (storeId ? this.storeNameMap.get(storeId) : undefined) ||
        (storeId ? `Store #${storeId}` : "Store");

      return {
        stockId: this.toNumber(row.stock_id),
        store: storeName,
        exactLocation:
          row.storage_location_name ||
          row.storage_location_code ||
          "N/A",
        onHand,
        allocated,
        available,
        reorderLevel,
        status: this.computeStockHealth(available, reorderLevel),
      };
    });
  }

  public get hasVariants(): boolean {
    return !!this.selectedProduct && this.selectedProduct.variants.length > 0;
  }

  public get selectedVariantName(): string {
    if (!this.selectedProduct || !this.hasVariants) {
      return "Default Variant";
    }

    return (
      this.selectedProduct.variants.find(
        (variant) => variant.id === this.selectedVariantId
      )?.variant_name ?? this.selectedProduct.variants[0]?.variant_name ?? "Variant"
    );
  }

  public get storageLocations(): string[] {
    const locations = this.stockByLocationRows.map((row) => row.store);
    const unique = Array.from(new Set(locations));
    return unique.length > 0 ? unique : ["Store #1"];
  }

  public get stockLocationOptions(): Array<{ value: string; label: string }> {
    const options = this.stockByLocationRows.map((row) => ({
      value: String(row.stockId),
      label: `${row.store} -> ${row.exactLocation}`,
    }));

    return options.length > 0
      ? options
      : [{ value: "default", label: "Default Location" }];
  }

  public get selectedStockLocationLabel(): string {
    if (!this.selectedStockId) {
      return "N/A";
    }

    return (
      this.stockLocationOptions.find(
        (option) => this.toNumber(option.value) === this.selectedStockId
      )?.label ?? "N/A"
    );
  }

  public get canSubmitStockUpdate(): boolean {
    return (
      !!this.getSelectedInventoryForUpdate() &&
      this.stockUpdateForm.quantity >= 0 &&
      !this.isUpdatingStock
    );
  }

  public get historyMovementTypeOptions(): Array<StockMovementType | "All Movements"> {
    const unique = new Set<StockMovementType>();
    this.historyRows.forEach((row) => unique.add(row.movementType));
    return ["All Movements", ...Array.from(unique)];
  }

  public get historyLocationOptions(): string[] {
    const unique = new Set<string>();
    this.historyRows.forEach((row) => unique.add(row.location));
    return ["All Locations", ...Array.from(unique)];
  }

  public get filteredHistoryRows(): StockMovementHistoryRow[] {
    return this.historyRows.filter((row) => {
      const matchesType =
        this.selectedHistoryMovementType === "All Movements" ||
        row.movementType === this.selectedHistoryMovementType;
      const matchesLocation =
        this.selectedHistoryLocation === "All Locations" ||
        row.location === this.selectedHistoryLocation;

      return matchesType && matchesLocation;
    });
  }

  public get offset(): number {
    return (this.currentPage - 1) * this.limit;
  }

  public get showingFrom(): number {
    const filteredLength = this.filteredProducts.length;
    return filteredLength === 0 ? 0 : this.offset + 1;
  }

  public get showingTo(): number {
    return this.offset + this.filteredProducts.length;
  }

  public get totalPages(): number {
    if (this.totalFromApi !== null) {
      return Math.max(1, Math.ceil(this.totalFromApi / this.limit));
    }

    return this.hasNextPage ? this.currentPage + 1 : this.currentPage;
  }

  public get canGoNext(): boolean {
    if (this.totalFromApi !== null) {
      return this.currentPage < this.totalPages;
    }
    return this.hasNextPage;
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

  public clearFilters(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }
    this.searchTerm = "";
    this.selectedCategory = "All";
    this.selectedStockStatus = "all";
    this.selectedType = "All";
    this.currentPage = 1;
    this.fetchProducts();
  }

  public onCategoryChange(): void {
    this.currentPage = 1;
    this.fetchProducts();
  }

  public onStockStatusChange(): void {
    this.currentPage = 1;
    this.fetchProducts();
  }

  public onPageSizeChange(): void {
    this.currentPage = 1;
    this.fetchProducts();
  }

  public goToPreviousPage(): void {
    if (this.currentPage > 1) {
      this.currentPage -= 1;
      this.fetchProducts();
    }
  }

  public goToNextPage(): void {
    if (this.canGoNext) {
      this.currentPage += 1;
      this.fetchProducts();
    }
  }

  public setPage(page: number): void {
    if (page === this.currentPage || page < 1) {
      return;
    }

    this.currentPage = page;
    this.fetchProducts();
  }

  public goToAddProduct(): void {
    void this.router.navigate(["/products/new"]);
  }

  public isColumnVisible(column: ProductTableColumn): boolean {
    return this.visibleProductColumns[column];
  }

  public toggleProductColumn(column: ProductTableColumn): void {
    this.visibleProductColumns[column] = !this.visibleProductColumns[column];
  }

  public get selectedProductColumnCount(): number {
    return this.productTableColumns.filter(column => this.visibleProductColumns[column.key]).length;
  }

  public showAllProductColumns(): void {
    for (const column of this.productTableColumns) {
      this.visibleProductColumns[column.key] = true;
    }
  }

  public get visibleProductColumnCount(): number {
    return this.selectedProductColumnCount + 2;
  }

  public goToEditProduct(product: ProductRow): void {
    if (!product?.id || !this.organizationId) {
      this.toasty.error("Unable to open this product for editing.");
      return;
    }

    void this.router.navigate(["/products/edit"], {
      state: {
        productId: product.id,
        organizationId: this.organizationId,
      },
    });
  }

  public openEditView(product: ProductRow): void {
    this.selectedProduct = product;
    this.selectedVariantId = product.variants[0]?.id ?? null;
    this.syncSelectedStockId();
    this.adjustmentForm.storageLocation = this.storageLocations[0] ?? "";
    this.stockUpdateForm = this.createDefaultStockUpdateForm();
    this.stockUpdateErrorMessage = "";
    this.newBarcodeUomId = product.baseUomId ?? null;
    this.newPriceUomId = product.baseUomId ? Number(product.baseUomId) : null;
    this.newConversionFromUomId = null;
    this.newConversionToUomId = product.baseUomId ?? null;
    this.newConversionFactor = null;
    this.newConversionIsDefault = false;
    this.conversionErrorMessage = "";
    this.fetchProductUomConversions(product.id);
    this.isEditMode = true;
  }

  public backToList(): void {
    this.isUpdateStockModalOpen = false;
    this.isHistoryModalOpen = false;
    this.stockUpdateErrorMessage = "";
    this.selectedStockId = null;
    this.selectedVariantId = null;
    this.isEditMode = false;
  }

  public onVariantChange(): void {
    this.syncSelectedStockId();
    this.stockUpdateForm = this.createDefaultStockUpdateForm();
  }

  public selectStockRow(row: LocationStockRow): void {
    this.selectedStockId = row.stockId;
    this.stockUpdateForm.locationStockId = String(row.stockId);
  }

  public openUpdateStockModal(): void {
    this.syncSelectedStockId();
    this.stockUpdateForm = this.createDefaultStockUpdateForm();
    this.isHistoryModalOpen = false;
    this.stockUpdateErrorMessage = "";
    this.isUpdateStockModalOpen = true;
  }

  public closeUpdateStockModal(): void {
    this.stockUpdateErrorMessage = "";
    this.isUpdateStockModalOpen = false;
  }

  public openHistoryModal(): void {
    if (!this.selectedProduct) {
      return;
    }

    this.selectedHistoryMovementType = "All Movements";
    this.selectedHistoryLocation = "All Locations";
    this.setDefaultHistoryDateRange();
    this.isUpdateStockModalOpen = false;
    this.isHistoryModalOpen = true;
    this.applyHistoryFilters();
  }

  public closeHistoryModal(): void {
    this.isHistoryModalOpen = false;
  }

  public resetHistoryFilters(): void {
    this.selectedHistoryMovementType = "All Movements";
    this.selectedHistoryLocation = "All Locations";
    this.setDefaultHistoryDateRange();
    this.applyHistoryFilters();
  }

  public applyHistoryFilters(): void {
    if (!this.selectedProduct) {
      return;
    }

    const { start, end } = this.resolveHistoryDateRange();
    this.historyStartDate = this.formatDateInputValue(start);
    this.historyEndDate = this.formatDateInputValue(end);

    const startIso = this.formatUtcIso(start, "start");
    const endIso = this.formatUtcIso(end, "end");
    this.fetchHistoryRows(startIso, endIso);
  }

  public confirmStockUpdate(): void {
    if (!this.selectedProduct || this.isUpdatingStock) {
      return;
    }

    const targetInventory = this.getSelectedInventoryForUpdate();

    if (!targetInventory) {
      this.isUpdateStockModalOpen = false;
      return;
    }

    const quantityOnHand = Math.max(0, this.toNumber(this.stockUpdateForm.quantity));
    const previousOnHand = this.toNumber(targetInventory.quantity_on_hand);
    const payload = this.buildInventoryUpsertPayload(targetInventory, quantityOnHand);

    this.isUpdatingStock = true;
    this.stockUpdateErrorMessage = "";

    this.http
      .patch(`${this.apiUrl}/api/inventory-stock/upsert`, payload)
      .subscribe({
        next: () => {
          targetInventory.quantity_on_hand = quantityOnHand;
          this.selectedProduct!.stock = this.selectedProduct!.inventory.reduce(
            (sum, row) => sum + this.toNumber(row.quantity_on_hand),
            0
          );

          const quantityDelta = quantityOnHand - previousOnHand;
          this.historyRows = [
            {
              id: `manual-${Date.now()}`,
              dateTime: this.formatDateTime(new Date()),
              movementType: "Adjustment",
              reference:
                this.stockUpdateForm.referenceNumber.trim() || "MANUAL-ADJUSTMENT",
              fromTo: this.stockUpdateForm.reasonCode,
              location: this.selectedStockLocationLabel,
              quantity: quantityDelta,
              performedBy: "Current User",
              status: "Completed",
            },
            ...this.historyRows,
          ];

          this.isUpdatingStock = false;
          this.isUpdateStockModalOpen = false;
          this.stockUpdateForm = this.createDefaultStockUpdateForm();
          this.fetchProducts();
        },
        error: (error) => {
          console.error("Failed to upsert inventory stock:", error);
          this.stockUpdateErrorMessage = "Unable to update stock. Please try again.";
          this.isUpdatingStock = false;
        },
      });
  }

  public onQuickAction(actionId: QuickAction["id"]): void {
    if (actionId === "transfer") {
      void this.router.navigate(["/inventory/overview/levels"], {
        queryParams: { view: "transfer-step-1" },
      });
    } else if (actionId === "barcode") {
      this.openBarcodePrintModal();
    }
  }

  public openBarcodePrintModal(): void {
    if (!this.selectedProduct) return;
    this.isBarcodePrintModalOpen = true;
    this.barcodePrintQty = 1;
    this.barcodePrintIncludePrice = true;
    this.barcodePrintIncludeName = true;
    
    const barcodes = this.selectedVariantBarcodes.length > 0
      ? this.selectedVariantBarcodes
      : (this.selectedProduct.barcodes || []);
    const primary = barcodes.find((b: any) => b.is_primary) || barcodes[0];
    this.barcodePrintSelectedValue = primary ? primary.barcode : this.selectedProduct.sku;
  }

  public closeBarcodePrintModal(): void {
    this.isBarcodePrintModalOpen = false;
  }

  public printBarcodeLabels(): void {
    const printWindow = window.open("", "_blank", "width=800,height=600");
    if (!printWindow) {
      alert("Please allow popups to print barcodes.");
      return;
    }

    const productName = this.selectedProduct?.name || "";
    const barcodeVal = this.barcodePrintSelectedValue;

    // Resolve accurate price for the selected barcode/variant
    let printPriceValue: number | null = null;
    const matchedBarcode = (this.selectedProduct?.barcodes || []).find(
      (b: any) => b.barcode === barcodeVal
    );

    const prices = this.selectedProduct?.prices || [];
    if (matchedBarcode && matchedBarcode.product_variant_id) {
      const variantPrice = prices.find(
        (p: any) => p.is_active && this.toNumber(p.product_variant_id) === this.toNumber(matchedBarcode.product_variant_id)
      );
      if (variantPrice && Number.isFinite(Number(variantPrice.price))) {
        printPriceValue = Number(variantPrice.price);
      }
    }

    if (printPriceValue === null && this.selectedVariantPrices?.length > 0) {
      const activePrice = this.selectedVariantPrices.find((p: any) => p.is_active && Number(p.price) > 0) || this.selectedVariantPrices.find((p: any) => p.is_active);
      if (activePrice && Number.isFinite(Number(activePrice.price))) {
        printPriceValue = Number(activePrice.price);
      }
    }

    if (printPriceValue === null && this.selectedProduct?.basePriceValue != null) {
      printPriceValue = this.selectedProduct.basePriceValue;
    }

    const prodCurrency = this.getProductCurrency(this.selectedProduct);
    const priceText = printPriceValue !== null ? this.formatCurrency(printPriceValue, prodCurrency) : (this.selectedProduct?.basePrice || "");

    let labelHtml = "";
    for (let i = 0; i < this.barcodePrintQty; i++) {
      labelHtml += `
        <div class="barcode-label">
          ${this.barcodePrintIncludeName ? `<div class="product-name">${productName}</div>` : ""}
          <svg class="barcode-svg" data-value="${barcodeVal}"></svg>
          ${this.barcodePrintIncludePrice ? `<div class="product-price">${priceText}</div>` : ""}
        </div>
      `;
    }

    printWindow.document.write(`
      <html>
        <head>
          <title>Print Barcode Labels - ${productName}</title>
          <script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.5/dist/JsBarcode.all.min.js"></script>
          <style>
            @page {
              margin: 0;
            }
            body {
              font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
              margin: 0;
              padding: 10px;
              background: #fff;
              display: flex;
              flex-wrap: wrap;
              gap: 15px;
              justify-content: center;
            }
            .barcode-label {
              width: 200px;
              border: 1px dashed #ccc;
              padding: 10px;
              text-align: center;
              box-sizing: border-box;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              background: white;
            }
            .product-name {
              font-size: 11px;
              font-weight: bold;
              margin-bottom: 4px;
              white-space: nowrap;
              overflow: hidden;
              text-overflow: ellipsis;
              width: 100%;
            }
            .product-price {
              font-size: 12px;
              font-weight: bold;
              margin-top: 4px;
            }
            .barcode-svg {
              max-width: 100%;
              height: auto;
            }
            @media print {
              .barcode-label {
                page-break-inside: avoid;
                border: none;
              }
            }
          </style>
        </head>
        <body>
          ${labelHtml}
          <script>
            window.onload = function() {
              const svgs = document.querySelectorAll('.barcode-svg');
              svgs.forEach(svg => {
                const val = svg.getAttribute('data-value');
                try {
                  JsBarcode(svg, val, {
                    format: 'CODE128',
                    width: 1.5,
                    height: 45,
                    fontSize: 10,
                    margin: 2
                  });
                } catch(e) {
                  console.error(e);
                }
              });
              setTimeout(function() {
                window.print();
                window.close();
              }, 300);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
    this.closeBarcodePrintModal();
  }

  public setAdjustmentAction(action: AdjustmentAction): void {
    this.adjustmentForm.action = action;
  }

  public submitAdjustment(): void {
    this.adjustmentForm.quantity = 0;
    this.adjustmentForm.notes = "";
  }

  public get selectedProductTitle(): string {
    if (!this.selectedProduct) {
      return "Product Details";
    }
    if (this.hasVariants && this.selectedVariantId !== null) {
      const activeVariant = this.selectedProduct.variants.find(
        (v) => v.id === this.selectedVariantId
      );
      if (activeVariant) {
        return `${activeVariant.variant_name} (${activeVariant.variant_sku})`;
      }
    }
    return `${this.selectedProduct.name} (${this.selectedProduct.sku})`;
  }

  public get selectedProductCategoryPath(): string {
    return this.selectedProduct?.categoryPath ?? "N/A";
  }

  public get selectedProductManufacturer(): string {
    return this.selectedProduct?.manufacturer ?? "N/A";
  }

  public get selectedProductWeight(): string {
    if (!this.selectedProduct) return "N/A";
    if (this.hasVariants && this.selectedVariantId !== null) {
      const activeVariant = this.selectedProduct.variants.find(
        (v) => v.id === this.selectedVariantId
      );
      if (activeVariant) {
        const attrs = activeVariant.variant_attributes ?? {};
        const weightCandidate =
          attrs["Weight"] ||
          attrs["weight"] ||
          attrs["Quantity"] ||
          attrs["quantity"];
        if (typeof weightCandidate === "string" && weightCandidate.trim().length > 0) {
          return weightCandidate.trim();
        }
      }
    }
    return this.selectedProduct?.weight ?? "N/A";
  }

  public get selectedProductTotalOnHand(): number {
    return this.stockByLocationRows.reduce((sum, row) => sum + row.onHand, 0);
  }

  public get selectedVariantPrices(): any[] {
    if (!this.selectedProduct) return [];
    const all = this.selectedProduct.prices || [];
    if (this.selectedVariantId === null) {
      return all;
    }
    const filtered = all.filter(
      (p) => this.toNumber(p.product_variant_id) === this.selectedVariantId
    );
    return filtered.length > 0 ? filtered : all;
  }

  public get selectedVariantBarcodes(): any[] {
    if (!this.selectedProduct) return [];
    const all = this.selectedProduct.barcodes || [];
    if (this.selectedVariantId === null) {
      return all;
    }
    const filtered = all.filter(
      (b) => this.toNumber(b.product_variant_id) === this.selectedVariantId
    );
    return filtered.length > 0 ? filtered : all;
  }

  public isLowStock(product: ProductRow): boolean {
    if (product.stock !== null && product.stock <= 20) {
      return true;
    }

    return product.inventory.some((row) => {
      const available = this.toNumber(row.quantity_available);
      const reorder = this.toNumber(row.reorder_level);
      return reorder > 0 && available <= reorder;
    });
  }

  public getLocationStatusClass(status: StockHealthStatus): string {
    if (status === "Critical") {
      return "bg-[#fef2f2] text-[#ef4444]";
    }
    if (status === "Low Stock") {
      return "bg-[#fffbeb] text-[#f59e0b]";
    }
    return "bg-[var(--color-selectedobj)]/10 text-[var(--color-selectedobj)]";
  }

  public getLocationStatusDotClass(status: StockHealthStatus): string {
    if (status === "Critical") {
      return "bg-[#ef4444]";
    }
    if (status === "Low Stock") {
      return "bg-[#f59e0b]";
    }
    return "bg-[var(--color-selectedobj)]";
  }

  public getHistoryTypeClass(type: StockMovementType): string {
    if (type === "Stock In") {
      return "bg-[#ecfdf3] text-[#027a48]";
    }
    if (type === "Stock Out") {
      return "bg-[#fef2f2] text-[#b42318]";
    }
    if (type === "Transfer") {
      return "bg-[#eff8ff] text-[#175cd3]";
    }
    return "bg-[#f5f8ff] text-[#444ce7]";
  }

  public getHistoryQuantityClass(quantity: number): string {
    return quantity >= 0 ? "text-[#039855]" : "text-[#d92d20]";
  }

  public getHistoryStatusDotClass(status: StockMovementStatus): string {
    if (status === "In Transit") {
      return "bg-[#f59e0b]";
    }
    if (status === "Pending") {
      return "bg-[#475467]";
    }
    return "bg-[#12b76a]";
  }

  public getHistoryStatusClass(status: StockMovementStatus): string {
    if (status === "In Transit") {
      return "text-[#b54708]";
    }
    if (status === "Pending") {
      return "text-[#475467]";
    }
    return "text-[#027a48]";
  }

  public formatSignedQuantity(quantity: number): string {
    return quantity >= 0 ? `+${quantity}` : String(quantity);
  }

  public trackBySku(_index: number, product: ProductRow): string {
    return product.sku;
  }

  public trackByLocation(_index: number, row: LocationStockRow): string {
    return String(row.stockId);
  }

  public trackByHistoryRow(_index: number, row: StockMovementHistoryRow): string {
    return row.id;
  }

  private fetchProducts(currentStore?: StoreData | null): void {
    this.productsSub?.unsubscribe();
    this.isLoading = true;
    this.errorMessage = "";

    const selectedCategoryId = this.getSelectedCategoryId();
    const searchQuery = this.searchTerm.trim();

    let params = new HttpParams()
      .set("organization_id", String(this.organizationId))
      .set("limit", String(this.limit))
      .set("offset", String(this.offset))
      .set("page", String(this.currentPage));

    const isStockFiltered =
      this.selectedStockStatus !== "all" && searchQuery.length === 0;
    let url: string;
    if (searchQuery.length > 0) {
      url = `${this.apiUrl}/api/products/master-catalog/search`;
      params = params.set("q", searchQuery);
      if (selectedCategoryId !== undefined) {
        params = params.set("category_id", String(selectedCategoryId));
      }
    } else if (isStockFiltered) {
      url = `${this.apiUrl}/api/products/master-catalog/stock`;
      params = params
        .set("low_stock_threshold", this.lowStockThreshold)
        .set("stock_status", this.selectedStockStatus);
      if (selectedCategoryId !== undefined) {
        params = params.set("category_id", selectedCategoryId);
      }
    } else if (selectedCategoryId !== undefined) {
      url = `${this.apiUrl}/api/products/master-catalog/category/${selectedCategoryId}`;
    } else {
      url = `${this.apiUrl}/api/products/master-catalog`;
    }

    this.productsSub = this.http
      .get<CatalogResponse>(url, { params })
      .subscribe({
        next: (response) => {
          let items: CatalogProductResponseItem[] = [];
          if (response?.data) {
            if (Array.isArray(response.data)) {
              items = response.data;
            } else if (response.data && Array.isArray((response.data as any).data)) {
              items = (response.data as any).data;
            } else if (response.data && Array.isArray((response.data as any).products)) {
              items = (response.data as any).products;
            } else if (response.data && Array.isArray((response.data as any).items)) {
              items = (response.data as any).items;
            }
          } else if (Array.isArray(response)) {
            items = response;
          } else if (Array.isArray((response as any).products)) {
            items = (response as any).products;
          } else if (Array.isArray((response as any).items)) {
            items = (response as any).items;
          }

          this.products = items.map((item) => this.mapProduct(item));
          this.updateCategoryOptions(this.products);

          this.totalFromApi = this.extractTotal(response);
          this.hasNextPage = this.extractHasNext(response, this.products.length);

          this.totalProducts =
            this.totalFromApi ??
            (this.offset + this.products.length + (this.hasNextPage ? this.limit : 0));

          if (this.selectedProduct) {
            const updated = this.products.find(
              (product) => product.id === this.selectedProduct?.id
            );
            if (updated) {
              this.selectedProduct = updated;
            }
          }

          this.isLoading = false;
        },
        error: (error) => {
          console.error("❌ Failed to fetch catalog products:", error);
          this.products = [];
          this.totalProducts = 0;
          this.totalFromApi = null;
          this.hasNextPage = false;
          this.errorMessage = "Unable to load products. Please try again.";
          this.isLoading = false;
        },
      });
  }

  private mapProduct(item: any): ProductRow {
    let inventory = Array.isArray(item.inventory) ? item.inventory : [];
    if (inventory.length === 0 && (item.quantity_on_hand !== undefined || item.quantity_available !== undefined)) {
      inventory = [{
        stock_id: 1,
        store_id: item.store_id || 1,
        reorder_level: this.toNumber(item.reorder_level) || 0,
        max_stock_level: 0,
        quantity_on_hand: this.toNumber(item.quantity_on_hand) || 0,
        reorder_quantity: 0,
        quantity_on_order: 0,
        product_variant_id: null as any,
        quantity_allocated: this.toNumber(item.quantity_allocated) || 0,
        quantity_available: this.toNumber(item.quantity_available) || 0,
        storage_location_id: 1,
        storage_location_code: "DEFAULT",
        storage_location_name: "Default Location",
        product_id: this.toNumber(item.product_id || item.id)
      }];
    }
    const variants = Array.isArray(item.variants ?? item.product_variants) ? (item.variants ?? item.product_variants) : [];

    const category = (item.category_name || item.categoryName || "Uncategorized").trim();
    const categoryId = this.getCategoryId(item);
    if (categoryId !== null && category && category !== "Uncategorized") {
      this.categoryIdByName.set(category, categoryId);
      this.categoryNameById.set(categoryId, category);
    }

    let basePriceValue = this.getBasePrice(item);
    if (basePriceValue === null && item.effective_price !== undefined) {
      basePriceValue = this.toNumber(item.effective_price);
    }

    let stock = 0;
    if (inventory.length > 0) {
      stock = inventory.reduce(
        (sum: number, row: any) => sum + this.toNumber(row.quantity_on_hand),
        0
      );
    } else {
      stock = this.toNumber(item.quantity_on_hand) ?? this.toNumber(item.quantity_available) ?? 0;
    }

    const itemId = this.toNumber(item.id ?? item.product_id ?? item.productId);

    const prodCurrency = this.getProductCurrency(item);

    return {
      id: itemId,
      sku: (item.sku || `SKU-${itemId}`).trim(),
      name: (item.name || item.product_name || "Unnamed Product").trim(),
      category,
      categoryPath: category,
      categoryId,
      categoryCode: item.category_code,
      brandId: item.brand_id,
      brandName: item.brand_name,
      brandCode: item.brand_code,
      manufacturer: (item.brand_name || item.brandName || "N/A").trim(),
      weight: this.extractWeight(variants),
      type: this.inferProductType(item),
      basePrice:
        basePriceValue !== null ? this.formatCurrency(basePriceValue, prodCurrency) : "N/A",
      basePriceValue,
      stock: Number.isFinite(stock) ? stock : null,
      status: (item.is_active ?? true) ? "Active" : "Inactive",
      description: item.description || "",
      variants,
      inventory,
      productTypeRaw: item.product_type,
      isSerialized: item.is_serialized,
      isBatchManaged: item.is_batch_managed,
      isSellable: item.is_sellable,
      isPurchasable: item.is_purchasable,
      allowDecimalQuantity: item.allow_decimal_quantity,
      trackInventory: item.track_inventory,
      taxCategoryId: item.tax_category_id,
      taxCategoryName: item.tax_category_name,
      taxRate: this.toNumber(item.tax_rate),
      taxInclusive: item.tax_inclusive,
      baseUomId: item.base_uom_id,
      baseUomCode: item.base_uom_code,
      baseUomName: item.base_uom_name,
      uomConversions: Array.isArray(item.uom_conversions)
        ? item.uom_conversions
        : (Array.isArray(item.product_uom_conversions)
          ? item.product_uom_conversions
          : (Array.isArray(item.uomConversions) ? item.uomConversions : [])),
      prices: Array.isArray(item.prices) ? item.prices : [],
      barcodes: Array.isArray(item.barcodes) ? item.barcodes : []
    };
  }

  private getCategoryId(item: any): number | null {
    const raw = item.category_id ?? item["categoryId"] ?? item["categoryID"];
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }

  private getBasePrice(item: any): number | null {
    // 1. Check active prices array first (e.g. Retail, Standard or any active price list entry)
    if (Array.isArray(item.prices) && item.prices.length > 0) {
      const activePrices = item.prices.filter((p: any) => p.is_active);
      const retailPriceObj = activePrices.find(
        (p: any) => String(p.price_list_code || p.price_list_name || '').toUpperCase().includes('RETAIL')
      ) || activePrices.find(
        (p: any) => String(p.price_list_code || p.price_list_name || '').toUpperCase().includes('STANDARD')
      ) || activePrices.find(
        (p: any) => Number(p.price) > 0
      ) || activePrices[0];

      if (retailPriceObj && Number.isFinite(Number(retailPriceObj.price))) {
        return Number(retailPriceObj.price);
      }
    }

    // 2. Check effective_price, selling_price, retail_price
    const priceCandidates = [
      item["effective_price"],
      item["retail_price"],
      item["selling_price"],
      item["price"],
      item["base_price"],
      item["basePrice"],
    ];

    for (const candidate of priceCandidates) {
      if (candidate !== undefined && candidate !== null && candidate !== "") {
        const parsed = Number(candidate);
        if (Number.isFinite(parsed) && parsed > 0) {
          return parsed;
        }
      }
    }

    // 3. Fallback to any valid numeric value including 0
    for (const candidate of priceCandidates) {
      if (candidate !== undefined && candidate !== null && candidate !== "") {
        const parsed = Number(candidate);
        if (Number.isFinite(parsed)) {
          return parsed;
        }
      }
    }

    return null;
  }

  private inferProductType(item: any): ProductType {
    const rawType = String(item["product_type"] || "").toLowerCase();
    return rawType.includes("digital") ? "Digital" : "Physical";
  }

  private extractWeight(variants: CatalogVariant[]): string {
    for (const variant of variants) {
      const attrs = variant.variant_attributes ?? {};
      const weightCandidate =
        attrs["Weight"] ||
        attrs["weight"] ||
        attrs["Quantity"] ||
        attrs["quantity"];
      if (typeof weightCandidate === "string" && weightCandidate.trim().length > 0) {
        return weightCandidate.trim();
      }
    }

    return "N/A";
  }

  private updateCategoryOptions(rows: ProductRow[]): void {
    const existing = new Set(this.categoryOptions.filter((name) => name !== "All"));
    rows.forEach((row) => {
      if (row.category && row.category !== "Uncategorized") {
        existing.add(row.category);
        if (row.categoryId !== null && !this.categoryIdByName.has(row.category)) {
          this.categoryIdByName.set(row.category, row.categoryId);
          this.categoryNameById.set(row.categoryId, row.category);
        }
      }
    });

    this.categoryOptions = ["All", ...Array.from(existing).sort()];
    if (!this.categoryOptions.includes(this.selectedCategory)) {
      this.selectedCategory = "All";
    }
  }

  private extractTotal(response: CatalogResponse): number | null {
    const candidates = [
      response.total,
      response.total_count,
      response.count,
      (response as any)?.total_products,
      (response as any)?.totalProducts,
      response.meta?.total,
      (response.meta as any)?.total_count,
      (response.meta as any)?.count,
      response.pagination?.total,
      (response.pagination as any)?.total_count,
      (response.pagination as any)?.count,
      (response.data as any)?.total_count,
      (response.data as any)?.total,
      (response.data as any)?.count,
      (response.data as any)?.totalProducts,
      (response.data as any)?.total_products,
      (response.data as any)?.pagination?.total,
      (response.data as any)?.meta?.total,
    ];

    for (const candidate of candidates) {
      const parsed = Number(candidate);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }

    return null;
  }

  private extractHasNext(response: CatalogResponse, currentLength: number): boolean {
    const totalPages =
      (response.data as any)?.total_pages ||
      (response.data as any)?.totalPages ||
      (response as any)?.total_pages ||
      (response as any)?.totalPages ||
      (response.meta as any)?.total_pages ||
      (response.pagination as any)?.total_pages ||
      (response.data as any)?.pagination?.total_pages ||
      (response.data as any)?.meta?.total_pages;

    if (totalPages) {
      return this.currentPage < totalPages;
    }

    const explicitCandidates = [
      response.has_next,
      response.hasNext,
      (response as any)?.has_next_page,
      (response as any)?.hasNextPage,
      response.meta?.has_next,
      response.meta?.hasNext,
      (response.meta as any)?.has_next_page,
      (response.meta as any)?.hasNextPage,
      response.pagination?.has_next,
      response.pagination?.hasNext,
      (response.pagination as any)?.has_next_page,
      (response.pagination as any)?.hasNextPage,
      (response.data as any)?.has_next,
      (response.data as any)?.hasNext,
      (response.data as any)?.has_next_page,
      (response.data as any)?.hasNextPage,
      (response.data as any)?.pagination?.has_next,
      (response.data as any)?.meta?.has_next,
    ];

    for (const candidate of explicitCandidates) {
      if (typeof candidate === "boolean") {
        return candidate;
      }
    }

    if (this.totalFromApi !== null) {
      return this.offset + currentLength < this.totalFromApi;
    }

    return currentLength >= this.limit;
  }

  private computeStockHealth(
    available: number,
    reorderLevel: number
  ): StockHealthStatus {
    if (reorderLevel <= 0) {
      return "Optimal";
    }

    if (available <= reorderLevel * 0.4) {
      return "Critical";
    }

    if (available <= reorderLevel) {
      return "Low Stock";
    }

    return "Optimal";
  }

  private toNumber(value: any): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private getProductCurrency(item: any): string {
    if (item.currency_code) {
      return item.currency_code;
    }
    const packages = item.package_n_price ?? item.packages;
    if (Array.isArray(packages) && packages.length > 0 && packages[0].currency_code) {
      return packages[0].currency_code;
    }
    return this.currencyService.code;
  }

  private formatCurrency(value: number, currencyCode?: string): string {
    const currency = currencyCode || this.currencyService.code;
    try {
      return value.toLocaleString(undefined, {
        style: "currency",
        currency: currency.toUpperCase(),
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    } catch (e) {
      return `${currency.toUpperCase()} ${value.toFixed(2)}`;
    }
  }

  private formatCompactCurrency(value: number, currencyCode?: string): string {
    const currency = currencyCode || this.currencyService.code;
    try {
      return value.toLocaleString(undefined, {
        style: "currency",
        currency: currency.toUpperCase(),
        notation: "compact",
        maximumFractionDigits: 1,
      });
    } catch (e) {
      return `${currency.toUpperCase()} ${value.toFixed(1)}`;
    }
  }

  private createDefaultStockUpdateForm(): StockUpdateForm {
    const stockId = this.selectedStockId ?? this.stockByLocationRows[0]?.stockId ?? null;
    const selectedInventory = this.getSelectedVariantInventoryRows().find(
      (row) => this.toNumber(row.stock_id) === stockId
    );

    return {
      locationStockId: stockId ? String(stockId) : "default",
      adjustmentType: "Set Exact Quantity",
      quantity: this.toNumber(selectedInventory?.quantity_on_hand),
      reasonCode: this.stockUpdateReasonCodes[0],
      referenceNumber: "",
      notes: "",
    };
  }

  private getSelectedVariantInventoryRows(): CatalogInventory[] {
    if (!this.selectedProduct) {
      return [];
    }

    const allRows = this.selectedProduct.inventory ?? [];
    if (this.selectedVariantId === null) {
      return allRows;
    }

    const filtered = allRows.filter(
      (row) => this.toNumber(row.product_variant_id) === this.selectedVariantId
    );

    return filtered.length > 0 ? filtered : allRows;
  }

  private syncSelectedStockId(): void {
    const rows = this.getSelectedVariantInventoryRows();
    const firstStockId = this.toNumber(rows[0]?.stock_id);
    this.selectedStockId = firstStockId > 0 ? firstStockId : null;
  }

  private getSelectedInventoryForUpdate(): CatalogInventory | null {
    const rows = this.getSelectedVariantInventoryRows();
    if (rows.length === 0) {
      return null;
    }

    const selectedStockId =
      this.toNumber(this.stockUpdateForm.locationStockId) || this.selectedStockId;
    const selectedRow = rows.find(
      (row) => this.toNumber(row.stock_id) === selectedStockId
    );

    if (selectedRow) {
      return selectedRow;
    }

    return rows[0];
  }

  private buildInventoryUpsertPayload(
    inventory: CatalogInventory,
    quantityOnHand: number
  ): InventoryStockUpsertPayload {
    const variantId = this.toNumber(inventory.product_variant_id);

    return {
      max_stock_level: String(this.toNumber(inventory.max_stock_level)),
      metadata:
        inventory.metadata && typeof inventory.metadata === "object"
          ? inventory.metadata
          : {},
      product_id: this.toNumber(inventory.product_id) || this.selectedProduct?.id || 0,
      product_variant_id: variantId > 0 ? variantId : null,
      quantity_allocated: String(this.toNumber(inventory.quantity_allocated)),
      quantity_available: String(this.toNumber(inventory.quantity_available)),
      quantity_in_transit: String(this.toNumber(inventory.quantity_in_transit)),
      quantity_on_hand: String(quantityOnHand),
      quantity_on_order: String(this.toNumber(inventory.quantity_on_order)),
      reorder_level: String(this.toNumber(inventory.reorder_level)),
      reorder_quantity: String(this.toNumber(inventory.reorder_quantity)),
      storage_location_id: this.toNumber(inventory.storage_location_id),
      store_id: this.toNumber(inventory.store_id),
    };
  }

  private setDefaultHistoryDateRange(): void {
    const { start, end } = this.getDefaultHistoryRange();
    this.historyStartDate = this.formatDateInputValue(start);
    this.historyEndDate = this.formatDateInputValue(end);
  }

  private getDefaultHistoryRange(): { start: Date; end: Date } {
    const today = new Date();
    const end = new Date(Date.UTC(
      today.getFullYear(),
      today.getMonth(),
      today.getDate()
    ));
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - 30);
    return { start, end };
  }

  private resolveHistoryDateRange(): { start: Date; end: Date } {
    const defaults = this.getDefaultHistoryRange();
    const parsedStart = this.parseDateInputValue(this.historyStartDate) ?? defaults.start;
    const parsedEnd = this.parseDateInputValue(this.historyEndDate) ?? defaults.end;

    if (parsedStart.getTime() <= parsedEnd.getTime()) {
      return { start: parsedStart, end: parsedEnd };
    }

    return { start: parsedEnd, end: parsedStart };
  }

  private parseDateInputValue(value: string): Date | null {
    if (!value) {
      return null;
    }

    const parts = value.split("-").map((part) => Number(part));
    if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) {
      return null;
    }

    const [year, month, day] = parts;
    return new Date(Date.UTC(year, month - 1, day));
  }

  private formatDateInputValue(date: Date): string {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  private formatUtcIso(date: Date, boundary: "start" | "end"): string {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    const time = boundary === "start" ? "00:00:00" : "23:59:59";
    return `${year}-${month}-${day}T${time}Z`;
  }

  private fetchHistoryRows(startDateIso: string, endDateIso: string): void {
    if (!this.selectedProduct) {
      return;
    }

    this.isHistoryLoading = true;
    this.historyRows = [];

    let params = new HttpParams()
      .set("start_date", startDateIso)
      .set("end_date", endDateIso);

    this.http
      .get<StockMovementHistoryResponse>(
        `${this.apiUrl}/api/stock-movements/product/${this.selectedProduct.id}/daterange`,
        { params }
      )
      .subscribe({
        next: (response) => {
          this.historyRows = this.mapHistoryRows(response);
          this.isHistoryLoading = false;
        },
        error: (error) => {
          console.error("Failed to fetch stock movement history:", error);
          this.historyRows = [];
          this.isHistoryLoading = false;
        },
      });
  }

  private mapHistoryRows(
    response: StockMovementHistoryResponse | StockMovementHistoryRow[]
  ): StockMovementHistoryRow[] {
    const data = Array.isArray(response)
      ? response
      : Array.isArray(response?.data)
        ? response.data
        : Array.isArray(response?.results)
          ? response.results
          : Array.isArray(response?.items)
            ? response.items
            : [];

    return data.map((item, index) => this.mapHistoryRow(item, index));
  }

  private mapHistoryRow(item: any, index: number): StockMovementHistoryRow {
    const rawType =
      item?.movement_type ??
      item?.movementType ??
      item?.type ??
      item?.movement ??
      "";
    const rawStatus = item?.status ?? item?.movement_status ?? item?.state ?? "";

    const fromStore = this.pickFirstString([
      item?.from_store_name,
      item?.fromStoreName,
      item?.origin_store,
      item?.from_store,
      item?.from_store_id ? `Store #${item.from_store_id}` : "",
    ]);

    const toStore = this.pickFirstString([
      item?.to_store_name,
      item?.toStoreName,
      item?.destination_store,
      item?.to_store,
      item?.to_store_id ? `Store #${item.to_store_id}` : "",
    ]);

    const fallbackFromTo =
      fromStore || toStore ? `${fromStore || "N/A"} -> ${toStore || "N/A"}` : "N/A";

    const fromTo = this.pickFirstString([
      item?.from_to,
      item?.fromTo,
      item?.from_to_label,
      item?.reference_type,
      fallbackFromTo,
    ]);

    const location = this.pickFirstString([
      item?.location,
      item?.location_name,
      item?.storage_location_name,
      item?.storageLocationName,
      item?.store_name,
      item?.storeName,
      fromStore,
      toStore,
      "N/A",
    ]);

    const reference = this.pickFirstString([
      item?.reference,
      item?.reference_id,
      item?.referenceId,
      item?.reference_no,
      item?.reference_number,
      "N/A",
    ]);

    const performedBy = this.pickFirstString([
      item?.performed_by,
      item?.performedBy,
      item?.posted_by_name,
      item?.postedByName,
      item?.posted_by,
      item?.postedBy,
      "N/A",
    ]);

    const dateValue =
      item?.movement_date ??
      item?.date_time ??
      item?.dateTime ??
      item?.created_at ??
      item?.createdAt ??
      item?.timestamp ??
      "";

    const idCandidate =
      item?.id ??
      item?.movement_id ??
      item?.movementId ??
      item?.uuid ??
      `${this.selectedProduct?.id ?? "product"}-${index}`;

    return {
      id: String(idCandidate),
      dateTime: this.formatHistoryDateTime(dateValue),
      movementType: this.normalizeMovementType(String(rawType)),
      reference,
      fromTo,
      location,
      quantity: this.toNumber(item?.quantity ?? item?.qty ?? item?.movement_quantity),
      performedBy,
      status: this.normalizeMovementStatus(String(rawStatus)),
    };
  }

  private normalizeMovementType(value: string): StockMovementType {
    const normalized = value.trim().toLowerCase();
    if (normalized.includes("transfer")) {
      return "Transfer";
    }
    if (normalized.includes("out") || normalized.includes("decrement")) {
      return "Stock Out";
    }
    if (normalized.includes("in") || normalized.includes("increment")) {
      return "Stock In";
    }
    if (normalized.includes("adjust") || normalized.includes("set")) {
      return "Adjustment";
    }
    return "Adjustment";
  }

  private normalizeMovementStatus(value: string): StockMovementStatus {
    const normalized = value.trim().toLowerCase();
    if (normalized.includes("transit")) {
      return "In Transit";
    }
    if (normalized.includes("pending")) {
      return "Pending";
    }
    return "Completed";
  }

  private formatHistoryDateTime(value: any): string {
    if (!value) {
      return "N/A";
    }

    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return String(value);
    }

    return this.formatDateTime(parsed);
  }

  private pickFirstString(values: unknown[]): string {
    for (const value of values) {
      if (value === null || value === undefined) {
        continue;
      }
      const normalized = String(value).trim();
      if (normalized.length > 0) {
        return normalized;
      }
    }
    return "";
  }

  private getHistoryTypeFromAdjustment(
    adjustmentType: StockUpdateAdjustmentType
  ): StockMovementType {
    if (adjustmentType === "Decrement (-)") {
      return "Stock Out";
    }
    if (adjustmentType === "Set Exact Quantity") {
      return "Adjustment";
    }
    return "Stock In";
  }

  private formatDateTime(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");
    return `${year}-${month}-${day} ${hour}:${minute}`;
  }

  public fetchActivePriceLists(): void {
    this.http.get<any>(`${this.apiUrl}/api/price-lists/active`).subscribe({
      next: (res) => {
        this.activePriceLists = Array.isArray(res) ? res : (res?.data || []);
        if (this.activePriceLists.length > 0 && !this.newPriceListId) {
          this.newPriceListId = this.activePriceLists[0].id;
        }
      },
      error: (err) => console.error("Error fetching active price lists:", err)
    });
  }

  public fetchActiveUoms(): void {
    this.http.get<any>(`${this.apiUrl}/api/uoms`).subscribe({
      next: (res) => {
        this.activeUoms = Array.isArray(res) ? res : (res?.data || []);
        if (!this.newPriceUomId) {
          const baseId = this.selectedProduct?.baseUomId ? Number(this.selectedProduct.baseUomId) : null;
          const firstId = this.activeUoms[0]?.id ? Number(this.activeUoms[0].id) : null;
          this.newPriceUomId = baseId ?? firstId;
        }
      },
      error: (err) => console.error("Error fetching active UOMs:", err)
    });
  }

  public addBarcode(): void {
    if (!this.selectedProduct || !this.newBarcodeValue.trim()) return;

    const uomId = this.newBarcodeUomId
      ? Number(this.newBarcodeUomId)
      : (this.selectedProduct.baseUomId ? Number(this.selectedProduct.baseUomId) : (this.activeUoms[0]?.id ? Number(this.activeUoms[0].id) : null));

    const payload: any = {
      barcode: this.newBarcodeValue.trim(),
      barcode_type: this.newBarcodeType,
      is_primary: this.newBarcodeIsPrimary,
      metadata: {},
      product_id: this.selectedProduct.id,
      product_variant_id: this.selectedVariantId,
      uom_id: uomId
    };

    this.http.post(`${this.apiUrl}/api/product-barcodes`, payload).subscribe({
      next: () => {
        this.newBarcodeValue = "";
        this.newBarcodeIsPrimary = false;
        this.newBarcodeUomId = this.selectedProduct?.baseUomId ?? null;
        this.toasty.success("Barcode registered successfully");
        this.fetchProducts();
      },
      error: (err) => {
        console.error("Failed to add barcode:", err);
        const errMsg = err?.error?.message || err?.error?.detail || "Failed to add barcode. Please try again.";
        this.toasty.error(errMsg);
      }
    });
  }

  public deleteBarcode(id: number): void {
    if (!confirm("Are you sure you want to delete this barcode?")) return;

    this.http.delete(`${this.apiUrl}/api/product-barcodes/${id}`).subscribe({
      next: () => {
        this.fetchProducts();
      },
      error: (err) => {
        console.error("Failed to delete barcode:", err);
        alert("Failed to delete barcode. Please try again.");
      }
    });
  }

  public startEditPrice(priceItem: any): void {
    this.editingPriceId = priceItem.id;
    this.editingPriceValue = priceItem.price;
  }

  public cancelEditPrice(): void {
    this.editingPriceId = null;
    this.editingPriceValue = null;
  }

  public saveEditPrice(priceItem: any): void {
    if (this.editingPriceValue === null || this.editingPriceValue < 0) return;

    const payload = {
      price: String(this.editingPriceValue),
      price_list_id: priceItem.price_list_id,
      uom_id: priceItem.uom_id ?? null,
      uom_code: priceItem.uom_code,
      min_quantity: priceItem.min_quantity != null ? String(priceItem.min_quantity) : "1",
      valid_from: priceItem.valid_from ? new Date(priceItem.valid_from).toISOString() : null,
      valid_to: priceItem.valid_to ? new Date(priceItem.valid_to).toISOString() : null,
      is_active: priceItem.is_active,
      product_id: priceItem.product_id,
      product_variant_id: priceItem.product_variant_id
    };

    this.http.put(`${this.apiUrl}/api/product-prices/${priceItem.id}`, payload).subscribe({
      next: () => {
        this.cancelEditPrice();
        this.fetchProducts();
      },
      error: (err) => {
        console.error("Failed to update price:", err);
        alert("Failed to update price. Please try again.");
      }
    });
  }

  public deletePrice(id: number): void {
    if (!confirm("Are you sure you want to delete this price list entry?")) return;

    this.http.delete(`${this.apiUrl}/api/product-prices/${id}`).subscribe({
      next: () => {
        this.fetchProducts();
      },
      error: (err) => {
        console.error("Failed to delete price:", err);
        alert("Failed to delete price. Please try again.");
      }
    });
  }

  public addPrice(): void {
    if (!this.selectedProduct || this.newPriceValue === null || this.newPriceValue < 0 || !this.newPriceListId) return;

    const uomId = this.newPriceUomId
      ? Number(this.newPriceUomId)
      : (this.selectedProduct.baseUomId ? Number(this.selectedProduct.baseUomId) : (this.activeUoms[0]?.id ? Number(this.activeUoms[0].id) : null));
    const payload = {
      is_active: true,
      metadata: {},
      min_quantity: Number(this.newPriceMinQuantity ?? 1),
      price: Number(this.newPriceValue),
      price_list_id: Number(this.newPriceListId),
      product_id: this.selectedProduct.id,
      product_variant_id: this.selectedVariantId,
      uom_id: uomId,
      valid_from: this.newPriceValidFrom ? new Date(this.newPriceValidFrom).toISOString() : null,
      valid_to: this.newPriceValidTo ? new Date(this.newPriceValidTo).toISOString() : null
    };

    this.http.post(`${this.apiUrl}/api/product-prices`, payload).subscribe({
      next: () => {
        this.newPriceValue = null;
        this.newPriceMinQuantity = 1;
        this.newPriceValidFrom = "";
        this.newPriceValidTo = "";
        this.fetchProducts();
      },
      error: (err) => {
        console.error("Failed to add price:", err);
        alert("Failed to add price. Please try again.");
      }
    });
  }

  public getUomName(uomId?: number | null): string {
    if (!uomId) return "";
    const found = this.activeUoms.find((u: any) => Number(u.id) === Number(uomId));
    return found ? (found.name || found.uom_name || found.code || "") : "";
  }

  public getUomCode(uomId?: number | null): string {
    if (!uomId) return "";
    const found = this.activeUoms.find((u: any) => Number(u.id) === Number(uomId));
    return found ? (found.code || found.uom_code || "") : "";
  }

  public fetchProductUomConversions(productId: number): void {
    this.http.get<any>(`${this.apiUrl}/api/products/${productId}/uom-conversions`).subscribe({
      next: (res) => {
        const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
        if (this.selectedProduct && this.selectedProduct.id === productId) {
          this.selectedProduct.uomConversions = list;
        }
      },
      error: (err) => {
        console.warn("Could not fetch standalone product uom-conversions:", err);
      }
    });
  }

  public addUomConversion(): void {
    if (!this.selectedProduct) return;

    if (!this.newConversionFromUomId || !this.newConversionToUomId) {
      this.conversionErrorMessage = "Please select both From UOM and To UOM.";
      return;
    }

    if (Number(this.newConversionFromUomId) === Number(this.newConversionToUomId)) {
      this.conversionErrorMessage = "From UOM and To UOM cannot be the same.";
      return;
    }

    if (this.newConversionFactor === null || this.newConversionFactor === undefined || Number(this.newConversionFactor) <= 0) {
      this.conversionErrorMessage = "Please enter a valid conversion factor greater than 0.";
      return;
    }

    this.conversionErrorMessage = "";
    this.isAddingConversion = true;

    const payload = {
      conversion_factor: Number(this.newConversionFactor).toFixed(4),
      from_uom_id: Number(this.newConversionFromUomId),
      is_default: Boolean(this.newConversionIsDefault),
      metadata: {},
      to_uom_id: Number(this.newConversionToUomId)
    };

    const productId = this.selectedProduct.id;
    this.http.post(`${this.apiUrl}/api/products/${productId}/uom-conversions`, payload).subscribe({
      next: () => {
        this.isAddingConversion = false;
        this.newConversionFromUomId = null;
        this.newConversionFactor = null;
        this.newConversionIsDefault = false;
        this.conversionErrorMessage = "";
        this.toasty.success("UOM conversion added successfully");
        this.fetchProducts();
        this.fetchProductUomConversions(productId);
      },
      error: (err) => {
        this.isAddingConversion = false;
        console.error("Failed to add UOM conversion:", err);
        const errMsg = err?.error?.message || err?.error?.detail || "Failed to add UOM conversion. Please try again.";
        this.conversionErrorMessage = errMsg;
        this.toasty.error(errMsg);
      }
    });
  }

  public startEditConversion(conv: any): void {
    this.editingConversionId = conv.id || conv.uom_conversion_id;
    this.editingConversionFactor = conv.conversion_factor ? Number(conv.conversion_factor) : null;
    this.editingConversionIsDefault = Boolean(conv.is_default);
  }

  public cancelEditConversion(): void {
    this.editingConversionId = null;
    this.editingConversionFactor = null;
    this.editingConversionIsDefault = false;
  }

  public saveEditConversion(conv: any): void {
    const convId = conv.id || conv.uom_conversion_id;
    if (!convId || this.editingConversionFactor === null || Number(this.editingConversionFactor) <= 0) {
      this.toasty.warning("Please enter a valid conversion factor greater than 0.");
      return;
    }

    const payload = {
      conversion_factor: Number(this.editingConversionFactor).toFixed(4),
      is_default: Boolean(this.editingConversionIsDefault),
      metadata: conv.metadata && typeof conv.metadata === "object" ? conv.metadata : {}
    };

    this.isUpdatingConversion = true;
    this.http.put(`${this.apiUrl}/api/uom-conversions/${convId}`, payload).subscribe({
      next: () => {
        this.isUpdatingConversion = false;
        this.cancelEditConversion();
        this.toasty.success("UOM conversion updated successfully");
        this.fetchProducts();
        if (this.selectedProduct) {
          this.fetchProductUomConversions(this.selectedProduct.id);
        }
      },
      error: (err) => {
        this.isUpdatingConversion = false;
        console.error("Failed to update UOM conversion:", err);
        const errMsg = err?.error?.message || err?.error?.detail || "Failed to update UOM conversion. Please try again.";
        this.toasty.error(errMsg);
      }
    });
  }

  public deleteUomConversion(conv: any): void {
    if (!this.selectedProduct || !conv) return;
    const convId = conv.id || conv.uom_conversion_id;
    if (!convId) return;

    if (!confirm("Are you sure you want to delete this UOM conversion?")) return;

    const productId = this.selectedProduct.id;
    this.http.delete(`${this.apiUrl}/api/uom-conversions/${convId}`).subscribe({
      next: () => {
        this.toasty.success("UOM conversion deleted successfully");
        this.fetchProducts();
        this.fetchProductUomConversions(productId);
      },
      error: (err) => {
        console.error("Failed to delete UOM conversion:", err);
        const errMsg = err?.error?.message || err?.error?.detail || "Failed to delete UOM conversion. Please try again.";
        this.toasty.error(errMsg);
      }
    });
  }
}
