import { Routes } from "@angular/router";
import { AuthGuard } from "../auth/guards/auth.guard";

export const POS_DASHBOARD_LAYOUT_ROUTES: Routes = [
  {
    path: "",
    loadComponent: () =>
      import("./main-layout/pos-main-layout.component").then(
        (m) => m.PosMainLayoutComponent
      ),
    canActivateChild: [AuthGuard],
    children: [
      {
        path: "kitchen-settings",
        loadComponent: () =>
          import("../restaurant/components/kitchen-settings/kitchen-settings.component").then(
            (m) => m.KitchenSettingsComponent
          ),
      },
      {
        path: "",
        loadChildren: () =>
          import("../pos-dashboard/dashboard.routes").then(
            (m) => m.POS_DASHBOARD_ROUTES
          ),
      },
    ],
  },
];

