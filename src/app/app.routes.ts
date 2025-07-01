import { Routes } from "@angular/router";

export const routes: Routes = [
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
