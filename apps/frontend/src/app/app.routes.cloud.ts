import { Routes } from "@angular/router";

const CLOUD_AUTH_ROUTES: Routes = [
  {
    path: "auth",
    loadChildren: () =>
      import("./features/auth/auth-routes.cloud").then((m) => m.CLOUD_AUTH_ROUTES),
  },
];

const CLOUD_PUBLIC_ROUTES: Routes = [
  {
    path: "public/quotation/:id",
    loadComponent: () =>
      import(
        "./features/purchase-orders/components/public-quotation/public-quotation.component"
      ).then((m) => m.PublicQuotationComponent),
  },
];

export const CLOUD_ROUTES: Routes = [
  ...CLOUD_AUTH_ROUTES,
  ...CLOUD_PUBLIC_ROUTES,
  {
    path: "",
    pathMatch: "full",
    redirectTo: "auth/login",
  },
  {
    path: "",
    loadChildren: () =>
      import("./features/dashboard-layout/dashboard-layout.routes").then(
        (m) => m.DASHBOARD_LAYOUT_ROUTES
      ),
  },
  {
    path: "**",
    redirectTo: "auth/login",
  },
];
