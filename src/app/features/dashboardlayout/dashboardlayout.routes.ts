import { Routes } from "@angular/router";
import { AuthGuard } from "../auth/guards/auth.guard";

export const DASHLAYOUT_ROUTES: Routes = [
  {
    path: "",
    loadComponent: () =>
      import("./dashboardlayout/dashboardlayout.component").then(
        (m) => m.DashboardlayoutComponent
      ),
    canActivateChild: [AuthGuard],
    children: [
      {
        path: "dashboard",
        loadChildren: () =>
          import("../dashboard/dashboard.module").then(
            (m) => m.DashboardModule
          ),
      },
      {
        path: "users",
        loadChildren: () =>
          import("../userroles/userroles.module").then(
            (m) => m.UserrolesModule
          ),
      },
      {
        path: "inventory",
        loadChildren: () =>
          import("../inventory/inventory.module").then(
            (m) => m.InventoryModule
          ),
      },
      {
        path: "wholesale",
        loadChildren: () =>
          import("../wholesale/wholesale.module").then(
            (m) => m.WholesaleModule
          ),
      },
      {
        path: "stores",
        loadChildren: () =>
          import("../stores/stores.module").then((m) => m.StoresModule),
      },
      {
        path: "cash-collection",
        loadChildren: () =>
          import("../cashcollection/cashcollection.module").then(
            (m) => m.CashcollectionModule
          ),
      },
      {
        path: "purchasing",
        loadChildren: () =>
          import("../purchasing/purchasing.module").then(
            (m) => m.PurchasingModule
          ),
      },
      {
        path: "promotions",
        loadChildren: () =>
          import("../promotion/promotion.module").then(
            (m) => m.PromotionModule
          ),
      },
      {
        path: "reports",
        loadChildren: () =>
          import("../reports/reports.module").then((m) => m.ReportsModule),
      },
      {
        path: "suppliers",
        loadChildren: () =>
          import("../suppliers/suppliers.module").then((m) => m.SuppliersModule),
      },
      {
        path: "settings",
        loadChildren: () =>
          import("../settings/settings.module").then((m)=>m.SettingsModule)
      },
      // other child modules...
    ],
  },
];
