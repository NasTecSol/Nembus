import { CommonModule, Location } from "@angular/common";
import { Component } from "@angular/core";
import { Router } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { CheckIconComponent } from "../../../../shared/icons/check.component";
import { ItemDetailComponent } from "../add-product/components/item-detail/item-detail.component";
import { DimensionComponent } from "../add-product/components/dimension/dimension.component";
import { InventoryDetailComponent } from "../add-product/components/inventory-detail/inventory-detail.component";
import { TaxInfoComponent } from "../add-product/components/tax-info/tax-info.component";
import { WholesaleComponent } from "../add-product/components/wholesale/wholesale.component";
import { PriceComponent } from "../add-product/components/price/price.component";

@Component({
  selector: "app-product-detail",
  imports: [
    CommonModule,
    TranslateModule,
    CheckIconComponent,
  ],
  templateUrl: "./product-detail.component.html",
})
export class ProductDetailComponent {
  public tabs: string[] = [
    "Item Details",
    "Dimensions",
    "Inventory Details",
    "Tax Info",
    "WholeSale & UoM",
    "Pricing",
  ];
  public activeTab: string = "Item Details";
  public product: any;
  constructor(private router: Router, private location: Location) {
    // Try to get navigation state data here
    const nav = this.router.getCurrentNavigation();
    this.product = nav?.extras?.state?.["data"];
    console.log("Data from navigation state:", this.product);
  }
  setActiveTab(tab: string) {
    this.activeTab = tab;
  }
  goBack() {
    this.location.back();
  }
}
