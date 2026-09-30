import { Routes } from "@angular/router";

export const PURCHASE_ORDERS_ROUTES: Routes = [
  {
    path: "",
    redirectTo: "list",
    pathMatch: "full",
  },
  {
    path: "list",
    loadComponent: () =>
      import("./components/po-list/po-list.component").then(
        (m) => m.PoListComponent
      ),
  },
  {
    path: "new",
    loadComponent: () =>
      import("./components/create-po/create-po.component").then(
        (m) => m.CreatePoComponent
      ),
  },
  {
    path: "approve",
    loadComponent: () =>
      import("./components/approve-po/approve-po.component").then(
        (m) => m.ApprovePoComponent
      ),
  },
  {
    path: "procurement",
    loadComponent: () =>
      import("./components/procuremnt-dashboard/procuremnt-dashboard.component").then(
        (m) => m.ProcuremntDashboardComponent
      ),
  },
  {
    path: "detail/:id",
    loadComponent: () =>
      import("./components/po-detail/po-detail.component").then(
        (m) => m.PoDetailComponent
      ),
  },
  {
    path: "quotation",
    loadComponent: () =>
      import("./components/quotations/quotations.component").then(
        (m) => m.QuotationsComponent
      ),
  },
  {
    path: ":id",
    loadComponent: () =>
      import("./components/po-detail/po-detail.component").then(
        (m) => m.PoDetailComponent
      ),
  },
 
];
