import { Routes } from "@angular/router";
import { environment } from "../environments/environment";

export const routes: Routes = environment.pos
  ? [
      {
        path: "",
        loadChildren: () =>
          import("./features/auth/auth.routes").then((m) => m.AUTH_ROUTES),
      },
      {
        path: "dashboard",
        loadChildren: () =>
          import(
            "./features/pos-dashboard-layout/pos-dashboard-layout.routes"
          ).then((m) => m.POS_DASHBOARD_LAYOUT_ROUTES),
      },
    ]
  : [
      {
        path: "",
        loadChildren: () =>
          import("./features/auth/auth.routes").then((m) => m.AUTH_ROUTES),
      },
      {
        path: "",
        loadChildren: () =>
          import("./features/dashboard-layout/dashboard-layout.routes").then(
            (m) => m.DASHBOARD_LAYOUT_ROUTES
          ),
      },
    ];
