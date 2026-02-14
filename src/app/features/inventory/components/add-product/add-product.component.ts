import { CommonModule, Location } from "@angular/common";
import { Component, OnInit, OnDestroy, ChangeDetectorRef } from "@angular/core"; // ✅ add ChangeDetectorRef
import { FormsModule } from "@angular/forms";
import { Subscription } from "rxjs";
import { ItemDetailComponent } from "./components/item-detail/item-detail.component";
import { InventoryDetailComponent } from "./components/inventory-detail/inventory-detail.component";
import { TaxInfoComponent } from "./components/tax-info/tax-info.component";
import { WholesaleComponent } from "./components/wholesale/wholesale.component";
import { PriceComponent } from "./components/price/price.component";
import { TranslateModule } from "@ngx-translate/core";
import { AddProductService } from "../../../../core/services/add-product.service";

@Component({
  selector: "app-add-product",
  imports: [
    FormsModule,
    CommonModule,
    TranslateModule,
    ItemDetailComponent,
    InventoryDetailComponent,
    TaxInfoComponent,
    WholesaleComponent,
    PriceComponent,
  ],
  templateUrl: "./add-product.component.html",
})
export class AddProductComponent implements OnInit, OnDestroy {
  public roleTabs: string[] = [
    "Item Details",
    "Tax Info",
    "Inventory Details",
    "WholeSale & UoM",
    "Prices",
  ];

  public completedTabs: Set<string> = new Set();
  public roleActiveTab: string = "Item Details";
  public hasProductId: boolean = false;

  private productSub!: Subscription;

  tabTranslationMap: any = {
    "Item Details": "INVENTORY.ITEM_DETAILS",
    "Tax Info": "INVENTORY.TAX_INFO",
    "Inventory Details": "INVENTORY.INVENTORY_DETAILS",
    "WholeSale & UoM": "INVENTORY.WHOLESALE_UOM",
    "Prices": "INVENTORY.PRICES",
  };

  public readonly productIdRequiredTabs: Set<string> = new Set([
    "Inventory Details",
    "WholeSale & UoM",
    "Prices",
  ]);

  constructor(
    private location: Location,
    private addProductService: AddProductService,
    private cdr: ChangeDetectorRef // ✅ inject this
  ) {}

  ngOnInit(): void {
    this.completedTabs.add("Item Details");

    this.productSub = this.addProductService.getCreatedProduct$().subscribe(product => {
      this.hasProductId = !!product?.id;
      this.cdr.detectChanges(); // ✅ force update when product arrives
    });
  }

  ngOnDestroy(): void {
    this.productSub?.unsubscribe();
  }

  isTabAccessible(tab: string): boolean {
    const index = this.roleTabs.indexOf(tab);
    if (index === 0) return true;

    const previousTab = this.roleTabs[index - 1];
    if (!this.completedTabs.has(previousTab)) return false;

    if (this.productIdRequiredTabs.has(tab)) {
      return this.hasProductId;
    }

    return true;
  }

  isTabCompleted(tab: string): boolean {
    return this.completedTabs.has(tab) && tab !== this.roleActiveTab;
  }

  setActiveTab(tab: string) {
    if (!this.isTabAccessible(tab)) return;
    this.roleActiveTab = tab;
  }

  markCurrentTabCompleteAndAdvance() {
    this.completedTabs = new Set(this.completedTabs); // new reference
    this.completedTabs.add(this.roleActiveTab);

    const currentIndex = this.roleTabs.indexOf(this.roleActiveTab);
    const nextTab = this.roleTabs[currentIndex + 1];
    if (nextTab) {
      this.roleActiveTab = nextTab;
    }

    this.cdr.detectChanges(); // ✅ force Angular to re-evaluate all tab states
  }

  goBack() {
    this.location.back();
  }
}