import { CommonModule, Location } from "@angular/common";
import { Component, OnDestroy, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ItemDetailComponent } from "./components/item-detail/item-detail.component";
import { DimensionComponent } from "./components/dimension/dimension.component";
import { InventoryDetailComponent } from "./components/inventory-detail/inventory-detail.component";
import { PriceComponent } from "./components/price/price.component";
import { ActivatedRoute, Router } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { PackagingComponent } from "./components/packaging/packaging.component";
import { RecipeDetailComponent } from "./components/recipe-detail/recipe-detail.component";
import { AddProductService } from "../../../../core/services/add-product.service";
import { Subscription } from "rxjs";

@Component({
  selector: "app-add-product",
  standalone: true,
  imports: [
    FormsModule,
    CommonModule,
    TranslateModule,
    ItemDetailComponent,
    InventoryDetailComponent,
    RecipeDetailComponent,
    PriceComponent,
    PackagingComponent,
  ],
  templateUrl: "./add-product.component.html",
  styleUrl: "./add-product.component.scss",
})
export class AddProductComponent implements OnInit, OnDestroy {
  private hasVariantsSub?: Subscription;
  private trackInventorySub?: Subscription;
  private completedSteps = new Set<string>();

  public roleTabs: string[] = [
    "Basics",
    "Product Variants",
    "Inventory Details",
    "Prices",
  ];
  public roleActiveTab: string = "Basics";
  public isEditMode = false;
  public isLoading = false;
  readonly stepIcons: Record<string, string> = {
    "Basics": "fa-info-circle",
    "Product Variants": "fa-cubes",
    "Inventory Details": "fa-warehouse",
    "Recipe": "fa-book",
    "Prices": "fa-tag",
  };
  readonly tabMeta: Record<string, { title: string; subtitle: string }> = {
    "Basics": { title: "Basics", subtitle: "Identity, catalog & tax" },
    "Product Variants": { title: "Variants", subtitle: "Attribute matrix" },
    "Inventory Details": { title: "Inventory", subtitle: "Store & location" },
    "Recipe": { title: "Recipe", subtitle: "BOM" },
    "Prices": { title: "Pricing", subtitle: "Base & pack prices" },
  };
  tabTranslationMap: Record<string, string> = {
    "Basics": "Basics",
    "Catalog": "Catalog",
    "Dimensions": "INVENTORY.DIMENSIONS",
    "Inventory Details": "Inventory",
    "Recipe": "Recipe",
    "Tax Info": "Tax",
    "WholeSale & UoM": "INVENTORY.WHOLESALE_UOM",
    "Product Variants": "Variants",
    "Prices": "Pricing",
  };

  constructor(
    private location: Location,
    public addProductService: AddProductService,
    private router: Router,
    private route: ActivatedRoute,
  ) { }

  ngOnInit(): void {
    const navigationState = this.location.getState() as {
      productId?: number;
      organizationId?: number;
    };
    const routePath = this.route.snapshot.routeConfig?.path;
    const isEditRoute = routePath === "edit" || routePath === "edit/:id";
    const productId = Number(this.route.snapshot.paramMap.get("id") || navigationState?.productId || 0);
    this.isEditMode = isEditRoute || productId > 0;
    this.addProductService.reset();
    this.completedSteps.clear();
    if (this.isEditMode) {
      const organizationId = Number(
        this.route.snapshot.queryParamMap.get("organization_id") || navigationState?.organizationId || 0
      );
      if (!productId || !organizationId) {
        void this.router.navigate(["/products/list"]);
        return;
      }
      this.isLoading = true;
      this.addProductService.getProductForEdit(productId, organizationId).subscribe({
        next: response => {
          const product = response?.data || response;
          this.addProductService.hydrateProduct(product);
          this.addProductService.getVariantAxes(productId).subscribe({
            next: axesResponse => {
              const axes = axesResponse?.data || axesResponse || [];
              if (axes.length > 0 && !this.addProductService.getHasVariants()) {
                this.addProductService.setField("has_variants", true);
              }
              this.addProductService.setVariantAttributes(axes.map((axis: any) => axis.name));
              this.addProductService.setVariantAxesData(axes);
              this.isLoading = false;
              this.updateTabs();
            },
            error: () => { this.isLoading = false; this.updateTabs(); },
          });
        },
        error: () => { this.isLoading = false; void this.router.navigate(["/products/list"]); },
      });
    } else {
      this.updateTabs();
    }
    this.hasVariantsSub = this.addProductService
      .getHasVariants$()
      .subscribe(() => this.updateTabs());
    this.trackInventorySub = this.addProductService
      .getTrackInventory$()
      .subscribe(() => this.updateTabs());
  }

  ngOnDestroy(): void {
    this.hasVariantsSub?.unsubscribe();
    this.trackInventorySub?.unsubscribe();
    this.addProductService.reset();
  }

  private updateTabs(): void {
    const hasVariants = this.addProductService.getHasVariants();
    const trackInventory = this.addProductService.getTrackInventory();

    const tabs: string[] = ["Basics"];

    if (hasVariants) {
      tabs.push("Product Variants");
    }

    if (trackInventory) {
      tabs.push("Inventory Details");
    } else {
      tabs.push("Recipe");
    }

    tabs.push("Prices");

    this.roleTabs = tabs;

    if (!this.roleTabs.includes(this.roleActiveTab)) {
      this.roleActiveTab = this.roleTabs[0];
    }
  }

  setActiveTab(tab: string) {
    this.roleActiveTab = tab;
  }

  get variantsEnabled(): boolean {
    return this.addProductService.getHasVariants();
  }

  get inventoryTrackingEnabled(): boolean {
    return this.addProductService.getTrackInventory();
  }

  get sellableEnabled(): boolean {
    return !!this.addProductService.getPayload()?.is_sellable;
  }

  get purchasableEnabled(): boolean {
    return !!this.addProductService.getPayload()?.is_purchasable;
  }

  setVariantsEnabled(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.addProductService.setField("has_variants", checked);
    if (checked) {
      this.addProductService.setField("barcode", "");
    }
  }

  setInventoryTrackingEnabled(event: Event): void {
    this.addProductService.setField("track_inventory", (event.target as HTMLInputElement).checked);
  }

  setSellableEnabled(event: Event): void {
    this.addProductService.setField("is_sellable", (event.target as HTMLInputElement).checked);
  }

  setPurchasableEnabled(event: Event): void {
    this.addProductService.setField("is_purchasable", (event.target as HTMLInputElement).checked);
  }

  get previousStepTitle(): string {
    const currentIndex = this.roleTabs.indexOf(this.roleActiveTab);
    const previous = this.roleTabs[currentIndex - 1];
    return previous ? (this.tabMeta[previous]?.title || previous) : "previous step";
  }

  get nextStepTitle(): string {
    const currentIndex = this.roleTabs.indexOf(this.roleActiveTab);
    const next = this.roleTabs[currentIndex + 1];
    return next ? (this.tabMeta[next]?.title || next) : "next step";
  }

  goToPreviousStep(): void {
    const currentIndex = this.roleTabs.indexOf(this.roleActiveTab);
    const previous = this.roleTabs[currentIndex - 1];
    if (previous) {
      this.roleActiveTab = previous;
    }
  }

  get productName(): string {
    const name = this.addProductService.getPayload()?.name;
    return typeof name === "string" && name.trim() ? name.trim() : "Untitled product";
  }

  get productSku(): string {
    const sku = this.addProductService.getPayload()?.sku;
    return typeof sku === "string" ? sku.trim() : "";
  }

  get hasBaseUom(): boolean {
    return !!this.addProductService.getPayload()?.base_uom_id;
  }

  get productCreated(): boolean {
    return !!this.addProductService.getCreatedProduct();
  }

  get variantsConfigured(): boolean {
    return !this.addProductService.getHasVariants()
      || (this.addProductService.getCreatedProductVariants() || []).length > 0;
  }

  get completedStepCount(): number {
    return this.roleTabs.filter(tab => this.isStepComplete(tab)).length;
  }

  get readiness(): number {
    return this.roleTabs.length ? Math.round((this.completedStepCount / this.roleTabs.length) * 100) : 0;
  }

  isStepComplete(tab: string): boolean {
    const payload = this.addProductService.getPayload() || {};
    switch (tab) {
      case "Basics":
        return (
          !!payload.name?.trim() &&
          !!payload.sku?.trim() &&
          !!payload.organization_id &&
          (this.productCreated || this.completedSteps.has("Basics"))
        );
      case "Product Variants":
        return (
          (this.addProductService.getCreatedProductVariants() || []).length > 0 ||
          (this.completedSteps.has("Product Variants") && this.productCreated)
        );
      case "Inventory Details":
        return this.completedSteps.has("Inventory Details");
      case "Recipe":
        return this.completedSteps.has("Recipe");
      case "Prices":
        return this.completedSteps.has("Prices");
      default:
        return false;
    }
  }

  markCurrentTabCompleteAndAdvance() {
    this.completedSteps.add(this.roleActiveTab);
    const currentIndex = this.roleTabs.indexOf(this.roleActiveTab);
    const nextTab = this.roleTabs[currentIndex + 1];
    if (nextTab) {
      this.roleActiveTab = nextTab;
    }
  }

  onStepComplete(): void {
    this.completedSteps.add(this.roleActiveTab);
    if (this.roleActiveTab === "Prices") {
      this.addProductService.reset();
      void this.router.navigate(["/products/list"]);
      return;
    }

    this.markCurrentTabCompleteAndAdvance();
  }

  goBack() {
    this.location.back();
  }
}
