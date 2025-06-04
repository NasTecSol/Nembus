import { Routes } from "@angular/router";
import { SupplierListComponent } from "./components/supplier-list/supplier-list.component";
import { AddSupplierComponent } from "./components/add-supplier/add-supplier.component";

export const SUPPLIERS_ROUTES: Routes = [
  {
    path: "",
    component: SupplierListComponent,
  },
  {
    path: "add-supplier",
    component: AddSupplierComponent,
  },
];
