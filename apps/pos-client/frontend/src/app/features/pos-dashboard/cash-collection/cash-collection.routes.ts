import { Routes } from "@angular/router";

export const CASH_COLLECTION_ROUTES: Routes = [
  {
    path: "",
    loadComponent: () =>
      import("./components/detail/detail.component").then(
        (m) => m.DetailComponent
      ),
  },
  {
    path: "detail",
    loadComponent: () =>
      import("./components/detail/detail.component").then(
        (m) => m.DetailComponent
      ),
  },
];
