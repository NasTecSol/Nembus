import { CommonModule } from "@angular/common";
import { HttpClient, HttpParams } from "@angular/common/http";
import { Component, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { environment } from "../../../../../environments/environment";

type ProductStatus = "Active" | "Inactive";
type ProductType = "Physical" | "Digital";
type StockHealthStatus = "Optimal" | "Low Stock" | "Critical";
type AdjustmentAction = "+" | "-";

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
  data?: CatalogProductResponseItem[];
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
  title: string;
  subtitle: string;
  iconClass: string;
}

@Component({
  selector: "app-itemslist",
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: "./itemslist.component.html",
})
export class ItemslistComponent implements OnInit {
  private readonly apiUrl = environment.baseUrl;
  private readonly organizationId = 1;

  constructor(
    private readonly router: Router,
    private readonly http: HttpClient
  ) {}

  public readonly pageSizeOptions: number[] = [20, 50, 100];

  public readonly quickActions: QuickAction[] = [
    {
      title: "Initiate Transfer",
      subtitle: "Move stock between locations",
      iconClass: "fa fa-random",
    },
    {
      title: "Print Barcode",
      subtitle: "Generate labels for this item",
      iconClass: "fa fa-barcode",
    },
    {
      title: "Notify Supplier",
      subtitle: "Send low stock alert",
      iconClass: "fa fa-envelope",
    },
  ];

  public readonly movementTypes: string[] = [
    "Adjustment",
    "Transfer",
    "Cycle Count",
  ];

  public readonly statusOptions: Array<ProductStatus | "All"> = [
    "All",
    "Active",
    "Inactive",
  ];

  public readonly typeOptions: Array<ProductType | "All"> = [
    "All",
    "Physical",
    "Digital",
  ];

  public searchTerm = "";
  public selectedCategory = "All";
  public selectedStatus: ProductStatus | "All" = "All";
  public selectedType: ProductType | "All" = "All";
  public currentPage = 1;
  public limit = 20;
  public isEditMode = false;
  public isLoading = false;
  public errorMessage = "";

  public totalProducts = 0;
  public selectedProduct: ProductRow | null = null;
  public products: ProductRow[] = [];
  public categoryOptions: string[] = ["All"];

  private hasNextPage = false;
  private totalFromApi: number | null = null;
  private readonly categoryIdByName = new Map<string, number>();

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

  ngOnInit(): void {
    this.fetchProducts();
  }

  public get filteredProducts(): ProductRow[] {
    const query = this.searchTerm.trim().toLowerCase();

    return this.products.filter((product) => {
      const matchesSearch =
        query.length === 0 ||
        product.sku.toLowerCase().includes(query) ||
        product.name.toLowerCase().includes(query) ||
        product.category.toLowerCase().includes(query);

      const matchesCategory =
        this.selectedCategory === "All" ||
        product.category === this.selectedCategory;
      const matchesStatus =
        this.selectedStatus === "All" || product.status === this.selectedStatus;
      const matchesType =
        this.selectedType === "All" || product.type === this.selectedType;

      return matchesSearch && matchesCategory && matchesStatus && matchesType;
    });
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
        label: "TOTAL CATEGORIES",
        value: String(categoriesCount),
        iconClass: "fa fa-tags",
        iconColorClass: "text-[var(--color-selectedobj)]",
        iconBgClass: "bg-[var(--color-selectedobj)]/10",
      },
      {
        label: "LOW STOCK ITEMS",
        value: String(lowStockItems),
        iconClass: "fa fa-exclamation-triangle",
        iconColorClass: "text-[#f59e0b]",
        iconBgClass: "bg-[#fef3c7]",
      },
      {
        label: "INVENTORY VALUE",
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
        title: "ON HAND TOTAL",
        value: onHand.toLocaleString(),
        subtitle: "In stock now",
        badgeText: "+0%",
        badgeClass: "text-[var(--color-selectedobj)] bg-[var(--color-selectedobj)]/10",
        iconClass: "fa fa-archive",
        iconColorClass: "text-[var(--color-selectedobj)]",
        iconBgClass: "bg-[var(--color-selectedobj)]/10",
      },
      {
        title: "ALLOCATED (RESERVED)",
        value: allocated.toLocaleString(),
        subtitle: "Reserved",
        badgeText: "Demand",
        badgeClass: "text-[#f59e0b] bg-[#fffbeb]",
        iconClass: "fa fa-random",
        iconColorClass: "text-[#f59e0b]",
        iconBgClass: "bg-[#fef3c7]",
      },
      {
        title: "AVAILABLE TO SELL",
        value: available.toLocaleString(),
        subtitle: "Available",
        badgeText: "Ready",
        badgeClass: "text-[var(--color-selectedobj)] bg-[var(--color-selectedobj)]/10",
        iconClass: "fa fa-check-circle",
        iconColorClass: "text-[var(--color-selectedobj)]",
        iconBgClass: "bg-[var(--color-selectedobj)]/10",
      },
      {
        title: "LOW STOCK LOCATIONS",
        value: lowStockLocations.toString().padStart(2, "0"),
        subtitle: "Alerts",
        badgeText: lowStockLocations > 0 ? "Critical" : "Normal",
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
    if (!this.selectedProduct) {
      return [];
    }

    return this.selectedProduct.inventory.map((row) => {
      const onHand = this.toNumber(row.quantity_on_hand);
      const allocated = this.toNumber(row.quantity_allocated);
      const available = this.toNumber(row.quantity_available);
      const reorderLevel = this.toNumber(row.reorder_level);

      return {
        stockId: this.toNumber(row.stock_id),
        store: row.store_id ? `Store #${row.store_id}` : "Store",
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

  public get storageLocations(): string[] {
    const locations = this.stockByLocationRows.map((row) => row.store);
    const unique = Array.from(new Set(locations));
    return unique.length > 0 ? unique : ["Store #1"];
  }

  public get offset(): number {
    return (this.currentPage - 1) * this.limit;
  }

  public get showingFrom(): number {
    return this.filteredProducts.length === 0 ? 0 : this.offset + 1;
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
    this.searchTerm = "";
    this.selectedCategory = "All";
    this.selectedStatus = "All";
    this.selectedType = "All";
    this.currentPage = 1;
    this.fetchProducts();
  }

  public onCategoryChange(): void {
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
    void this.router.navigate(["/inventory/add-product"]);
  }

  public openEditView(product: ProductRow): void {
    this.selectedProduct = product;
    this.adjustmentForm.storageLocation = this.storageLocations[0] ?? "";
    this.isEditMode = true;
  }

  public backToList(): void {
    this.isEditMode = false;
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

    return `${this.selectedProduct.name} (${this.selectedProduct.sku})`;
  }

  public get selectedProductCategoryPath(): string {
    return this.selectedProduct?.categoryPath ?? "N/A";
  }

  public get selectedProductManufacturer(): string {
    return this.selectedProduct?.manufacturer ?? "N/A";
  }

  public get selectedProductWeight(): string {
    return this.selectedProduct?.weight ?? "N/A";
  }

  public get selectedProductTotalOnHand(): number {
    return this.stockByLocationRows.reduce((sum, row) => sum + row.onHand, 0);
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

  public trackBySku(_index: number, product: ProductRow): string {
    return product.sku;
  }

  public trackByLocation(_index: number, row: LocationStockRow): string {
    return String(row.stockId);
  }

  private fetchProducts(): void {
    this.isLoading = true;
    this.errorMessage = "";

    let params = new HttpParams()
      .set("organization_id", String(this.organizationId))
      .set("limit", String(this.limit))
      .set("offset", String(this.offset));

    const selectedCategoryId =
      this.selectedCategory === "All"
        ? undefined
        : this.categoryIdByName.get(this.selectedCategory);

    if (selectedCategoryId !== undefined) {
      params = params.set("category_id", String(selectedCategoryId));
    }

    this.http
      .get<CatalogResponse>(`${this.apiUrl}/api/products/catalog`, { params })
      .subscribe({
        next: (response) => {
          const items = Array.isArray(response?.data) ? response.data : [];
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

  private mapProduct(item: CatalogProductResponseItem): ProductRow {
    const inventory = Array.isArray(item.inventory) ? item.inventory : [];
    const variants = Array.isArray(item.variants) ? item.variants : [];

    const category = (item.category_name || "Uncategorized").trim();
    const categoryId = this.getCategoryId(item);
    if (categoryId !== null) {
      this.categoryIdByName.set(category, categoryId);
    }

    const basePriceValue = this.getBasePrice(item);
    const stock = inventory.reduce(
      (sum, row) => sum + this.toNumber(row.quantity_available),
      0
    );

    return {
      id: this.toNumber(item.id),
      sku: (item.sku || `SKU-${item.id}`).trim(),
      name: (item.name || "Unnamed Product").trim(),
      category,
      categoryPath: category,
      categoryId,
      manufacturer: (item.brand_name || "N/A").trim(),
      weight: this.extractWeight(variants),
      type: this.inferProductType(item),
      basePrice:
        basePriceValue !== null ? this.formatCurrency(basePriceValue) : "N/A",
      basePriceValue,
      stock: Number.isFinite(stock) ? stock : null,
      status: item.is_active ? "Active" : "Inactive",
      description: item.description || "",
      variants,
      inventory,
    };
  }

  private getCategoryId(item: CatalogProductResponseItem): number | null {
    const raw = item.category_id ?? item["categoryId"] ?? item["categoryID"];
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }

  private getBasePrice(item: CatalogProductResponseItem): number | null {
    const candidates = [
      item["base_price"],
      item["basePrice"],
      item["price"],
      item["selling_price"],
      item["retail_price"],
      item["effective_price"],
    ];

    for (const candidate of candidates) {
      const parsed = Number(candidate);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }

    return null;
  }

  private inferProductType(item: CatalogProductResponseItem): ProductType {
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
      if (row.category) {
        existing.add(row.category);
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
      response.meta?.total,
      response.pagination?.total,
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
    const explicitCandidates = [
      response.has_next,
      response.hasNext,
      response.meta?.has_next,
      response.meta?.hasNext,
      response.pagination?.has_next,
      response.pagination?.hasNext,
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

  private formatCurrency(value: number): string {
    return value.toLocaleString(undefined, {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  private formatCompactCurrency(value: number): string {
    return value.toLocaleString(undefined, {
      style: "currency",
      currency: "USD",
      notation: "compact",
      maximumFractionDigits: 1,
    });
  }
}
