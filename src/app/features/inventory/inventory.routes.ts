import { Routes } from "@angular/router";
import { ItemslistComponent } from "./components/itemslist/itemslist.component";

export const INVENTORY_ROUTES: Routes = [
  {
    path: "",
    component: ItemslistComponent,
  },
];
