import { Routes } from "@angular/router";
import { ItemslistComponent } from "./components/itemslist/itemslist.component";
import { AddProductComponent } from "./components/add-product/add-product.component";

export const INVENTORY_ROUTES: Routes = [
  {
    path: "",
    component: ItemslistComponent,
  },
  {
    path: "add-product",
    component: AddProductComponent,
  },
];
