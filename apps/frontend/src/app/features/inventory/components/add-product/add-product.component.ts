import { CommonModule, Location } from "@angular/common";
import { Component, OnDestroy, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ItemDetailComponent } from "./components/item-detail/item-detail.component";
import { DimensionComponent } from "./components/dimension/dimension.component";
import { InventoryDetailComponent } from "./components/inventory-detail/inventory-detail.component";
import { PriceComponent } from "./components/price/price.component";
import { Router } from "@angular/router";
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

  public roleTabs: string[] = [
    "Basics",
    "Product Variants",
    "Inventory Details",
    "Prices",
  ];
  public roleActiveTab: string = "Basics";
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
    private router: Router
  ) { }

  ngOnInit(): void {
    this.updateTabs();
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
    const payload = this.addProductService.getPayload() || {};
    const productCreated = this.productCreated;
    const variantsReady = this.variantsConfigured;
    const inventoryOrRecipeReady = payload.track_inventory === false || productCreated;
    const pricingReady = productCreated;
    const states: Record<string, boolean> = {
      "Basics": !!payload.name && !!payload.organization_id && !!payload.base_uom_id && !!payload.tax_category_id && productCreated,
      "Product Variants": variantsReady,
      "Inventory Details": inventoryOrRecipeReady,
      "Recipe": inventoryOrRecipeReady,
      "Prices": pricingReady,
    };
    return this.roleTabs.filter(tab => states[tab]).length;
  }

  get readiness(): number {
    return this.roleTabs.length ? Math.round((this.completedStepCount / this.roleTabs.length) * 100) : 0;
  }

  isStepComplete(tab: string): boolean {
    return this.roleTabs.indexOf(tab) < this.roleTabs.indexOf(this.roleActiveTab);
  }

  markCurrentTabCompleteAndAdvance() {
    const currentIndex = this.roleTabs.indexOf(this.roleActiveTab);
    const nextTab = this.roleTabs[currentIndex + 1];
    if (nextTab) {
      this.roleActiveTab = nextTab;
    }
  }

  onStepComplete(): void {
    if (this.roleActiveTab === "Prices") {
      void this.router.navigate(["/products/list"]);
      return;
    }

    this.markCurrentTabCompleteAndAdvance();
  }

  goBack() {
    this.location.back();
  }
}
