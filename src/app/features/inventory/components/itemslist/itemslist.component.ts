import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";

type ProductStatus = "Active" | "Inactive";
type ProductType = "Physical" | "Digital";
type StockHealthStatus = "Optimal" | "Low Stock" | "Critical";
type AdjustmentAction = "+" | "-";

interface ProductRow {
  sku: string;
  name: string;
  category: string;
  categoryPath: string;
  manufacturer: string;
  weight: string;
  type: ProductType;
  basePrice: string;
  stock: number | null;
  status: ProductStatus;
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
  imports: [CommonModule, FormsModule],
  templateUrl: "./itemslist.component.html",
})
export class ItemslistComponent {
  constructor(private readonly router: Router) {}

  public readonly totalProducts = 124;
  public readonly pages: number[] = [1, 2, 3, 25];

  public readonly products: ProductRow[] = [
    {
      sku: "NB-9021-X",
      name: "Quantum X1 Processor",
      category: "Electronics",
      categoryPath: "Hardware / Fasteners",
      manufacturer: "Nimbus Industrial",
      weight: "0.45kg",
      type: "Physical",
      basePrice: "$1,249.00",
      stock: 452,
      status: "Active",
    },
    {
      sku: "NB-7732-S",
      name: "Steel Support Beam v3",
      category: "Raw Materials",
      categoryPath: "Construction / Structural",
      manufacturer: "Aster Metals",
      weight: "3.10kg",
      type: "Physical",
      basePrice: "$385.50",
      stock: 1024,
      status: "Active",
    },
    {
      sku: "NB-2201-L",
      name: "Ergo-Flow Office Chair",
      category: "Office Furniture",
      categoryPath: "Office / Seating",
      manufacturer: "Orbit Furnishings",
      weight: "9.80kg",
      type: "Physical",
      basePrice: "$599.00",
      stock: 12,
      status: "Active",
    },
    {
      sku: "NB-0010-D",
      name: "Cloud API Access (Basic)",
      category: "Software",
      categoryPath: "Software / Integrations",
      manufacturer: "Nimbus Software",
      weight: "N/A",
      type: "Digital",
      basePrice: "$19.99 /mo",
      stock: null,
      status: "Inactive",
    },
    {
      sku: "NB-1120-C",
      name: "Industrial Conveyor Belt",
      category: "Hardware",
      categoryPath: "Industrial / Motion",
      manufacturer: "MechWorks",
      weight: "14.60kg",
      type: "Physical",
      basePrice: "$4,100.00",
      stock: 86,
      status: "Active",
    },
  ];

  public readonly summaryCards: SummaryCard[] = [
    {
      label: "TOTAL CATEGORIES",
      value: "12",
      iconClass: "fa fa-tags",
      iconColorClass: "text-[var(--color-selectedobj)]",
      iconBgClass: "bg-[var(--color-selectedobj)]/10",
    },
    {
      label: "LOW STOCK ITEMS",
      value: "4",
      iconClass: "fa fa-exclamation-triangle",
      iconColorClass: "text-[#f59e0b]",
      iconBgClass: "bg-[#fef3c7]",
    },
    {
      label: "INVENTORY VALUE",
      value: "$1.2M",
      iconClass: "fa fa-money",
      iconColorClass: "text-[#f97316]",
      iconBgClass: "bg-[#ffedd5]",
    },
  ];

  public readonly editKpis: EditKpiCard[] = [
    {
      title: "ON HAND TOTAL",
      value: "14,250",
      subtitle: "In stock now",
      badgeText: "+5.2%",
      badgeClass: "text-[var(--color-selectedobj)] bg-[var(--color-selectedobj)]/10",
      iconClass: "fa fa-archive",
      iconColorClass: "text-[var(--color-selectedobj)]",
      iconBgClass: "bg-[var(--color-selectedobj)]/10",
    },
    {
      title: "ALLOCATED (RESERVED)",
      value: "2,100",
      subtitle: "High Demand",
      badgeText: "Demand",
      badgeClass: "text-[#f59e0b] bg-[#fffbeb]",
      iconClass: "fa fa-random",
      iconColorClass: "text-[#f59e0b]",
      iconBgClass: "bg-[#fef3c7]",
    },
    {
      title: "AVAILABLE TO SELL",
      value: "12,150",
      subtitle: "Available",
      badgeText: "Ready",
      badgeClass: "text-[var(--color-selectedobj)] bg-[var(--color-selectedobj)]/10",
      iconClass: "fa fa-check-circle",
      iconColorClass: "text-[var(--color-selectedobj)]",
      iconBgClass: "bg-[var(--color-selectedobj)]/10",
    },
    {
      title: "LOW STOCK LOCATIONS",
      value: "02",
      subtitle: "Alerts",
      badgeText: "Critical",
      badgeClass: "text-[#ef4444] bg-[#fef2f2]",
      iconClass: "fa fa-exclamation-circle",
      iconColorClass: "text-[#ef4444]",
      iconBgClass: "bg-[#fef2f2]",
    },
  ];

  public readonly stockByLocationRows: LocationStockRow[] = [
    {
      store: "Central DC - Houston",
      exactLocation: "Aisle 14, Bin B-22",
      onHand: 8400,
      allocated: 1200,
      available: 7200,
      reorderLevel: 1000,
      status: "Optimal",
    },
    {
      store: "Regional Hub - Chicago",
      exactLocation: "Zone G, Rack 04",
      onHand: 3150,
      allocated: 800,
      available: 2350,
      reorderLevel: 500,
      status: "Optimal",
    },
    {
      store: "Satellite - Phoenix",
      exactLocation: "Front Shelf 01",
      onHand: 400,
      allocated: 50,
      available: 350,
      reorderLevel: 500,
      status: "Low Stock",
    },
    {
      store: "Store #402 - Miami",
      exactLocation: "Showroom Bins",
      onHand: 85,
      allocated: 25,
      available: 60,
      reorderLevel: 250,
      status: "Critical",
    },
    {
      store: "Quality Control Lab",
      exactLocation: "Testing Table 04",
      onHand: 215,
      allocated: 25,
      available: 190,
      reorderLevel: 50,
      status: "Optimal",
    },
  ];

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
  public readonly storageLocations: string[] = [
    "Central DC - Houston",
    "Regional Hub - Chicago",
    "Store #402 - Miami",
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
  public isEditMode = false;
  public selectedProduct: ProductRow | null = null;

  public adjustmentForm: {
    movementType: string;
    storageLocation: string;
    quantity: number;
    action: AdjustmentAction;
    notes: string;
  } = {
    movementType: "Adjustment",
    storageLocation: "Central DC - Houston",
    quantity: 0,
    action: "-",
    notes: "",
  };

  public get categoryOptions(): string[] {
    return ["All", ...new Set(this.products.map((product) => product.category))];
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

  public get showingFrom(): number {
    return this.filteredProducts.length === 0 ? 0 : 1;
  }

  public get showingTo(): number {
    return this.filteredProducts.length;
  }

  public clearFilters(): void {
    this.searchTerm = "";
    this.selectedCategory = "All";
    this.selectedStatus = "All";
    this.selectedType = "All";
    this.currentPage = 1;
  }

  public goToPreviousPage(): void {
    if (this.currentPage > 1) {
      this.currentPage -= 1;
    }
  }

  public goToNextPage(): void {
    const lastPage = this.pages[this.pages.length - 1];
    if (this.currentPage < lastPage) {
      this.currentPage += 1;
    }
  }

  public setPage(page: number): void {
    this.currentPage = page;
  }

  public goToAddProduct(): void {
    void this.router.navigate(["/products/new"]);
  }

  public openEditView(product: ProductRow): void {
    this.selectedProduct = product;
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
    return this.selectedProduct?.categoryPath ?? "Hardware / Fasteners";
  }

  public get selectedProductManufacturer(): string {
    return this.selectedProduct?.manufacturer ?? "Nimbus Industrial";
  }

  public get selectedProductWeight(): string {
    return this.selectedProduct?.weight ?? "0.45kg";
  }

  public isLowStock(product: ProductRow): boolean {
    return product.stock !== null && product.stock <= 20;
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
    return `${row.store}-${row.exactLocation}`;
  }
}
