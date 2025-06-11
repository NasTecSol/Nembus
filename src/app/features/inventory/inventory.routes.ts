import { Routes } from "@angular/router";
import { InventoryHomeComponent } from "./components/inventory-home/inventory-home.component";
import { AddProductComponent } from "./components/add-product/add-product.component";
import { ProductDetailComponent } from "./components/product-detail/product-detail.component";

export const INVENTORY_ROUTES: Routes = [
  {
    path: "",
    component: InventoryHomeComponent,
  },
  {
    path: "add-product",
    component: AddProductComponent,
  },
  {
    path: "product-detail/:id",
    component: ProductDetailComponent,
  },
];
