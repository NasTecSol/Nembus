import { Routes } from "@angular/router";

export const POS_DASHBOARD_ROUTES: Routes = [
  {
    path: "",
    loadComponent: () =>
      import("./components/dashboard-home/dashboard-home.component").then(
        (m) => m.DashboardHomeComponent
      ),
  },
  {
    path: "items-grid",
    loadComponent: () =>
      import("./components/itemsgrid/itemsgrid.component").then(
        (m) => m.ItemsgridComponent
      ),
  },
  {
    path: "items-list",
    loadComponent: () =>
      import("./components/itemslist/itemslist.component").then(
        (m) => m.ItemslistComponent
      ),
  },
  {
    path: "bills",
    loadChildren: () =>
      import("./bills/bills.module").then((m) => m.BillsModule),
  },
  {
    path: "checkout",
    loadComponent: () =>
      import("./components/checkout/checkout.component").then(
        (m) => m.CheckoutComponent
      ),
  },
  {
    path: "pos",
    loadComponent: () =>
      import("./components/home/home.component").then(
        (m) => m.HomeComponent
      ),
  },
];

