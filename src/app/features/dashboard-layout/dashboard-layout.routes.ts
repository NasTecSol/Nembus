import { Routes } from "@angular/router";
import { AuthGuard } from "../auth/guards/auth.guard";

export const DASHBOARD_LAYOUT_ROUTES: Routes = [
  {
    path: "",
    loadComponent: () =>
      import("./main-layout/main-layout.component").then(
        (m) => m.MainLayoutComponent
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
          import("../user-roles/user-roles.module").then(
            (m) => m.UserRolesModule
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
          import("../cash-collection/cash-collection.module").then(
            (m) => m.CashCollectionModule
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
        path: "Ui-Modules",
        loadChildren: () =>
          import("../ui-modules/ui-modules.module").then((m) => m.UiModulesModule),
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
