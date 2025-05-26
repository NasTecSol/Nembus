import { Routes } from "@angular/router";
import { StoreslistComponent } from "./components/storeslist/storeslist.component";
import { AddStoreComponent } from "./components/add-store/add-store.component";


export const STORES_ROUTES: Routes = [
  {
    path: "",
    component: StoreslistComponent,
  },
  {
    path: "add-store",
    component: AddStoreComponent,
  },
];
