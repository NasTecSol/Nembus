import { Routes } from "@angular/router";
import { environment } from "../environments/environment";

const SETUP_AUTH_ROUTES: Routes = [
  {
    path: "auth",
    loadChildren: () =>
      import("./features/auth/auth-routes").then((m) => m.Auth_ROUTES),
  },
];

const LOGIN_ROUTES: Routes = [
  {
    path: "",
    loadChildren: () =>
      import("./features/auth/auth.routes").then((m) => m.AUTH_ROUTES),
  },
];

export const routes: Routes = environment.pos
  ? [
      ...SETUP_AUTH_ROUTES,
      {
        path: "dashboard",
        loadChildren: () =>
          import(
            "./features/pos-dashboard-layout/pos-dashboard-layout.routes"
          ).then((m) => m.POS_DASHBOARD_LAYOUT_ROUTES),
      },
      ...LOGIN_ROUTES,
      {
        path: "**",
        redirectTo: "auth/setup",
      },
    ]
  : [
      ...SETUP_AUTH_ROUTES,
      ...LOGIN_ROUTES,
      {
        path: "",
        loadChildren: () =>
          import("./features/dashboard-layout/dashboard-layout.routes").then(
            (m) => m.DASHBOARD_LAYOUT_ROUTES
          ),
      },
      {
        path: "**",
        redirectTo: "auth/setup",
      },
    ];
