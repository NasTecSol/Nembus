import { Routes } from "@angular/router";
import { environment } from "../environments/environment";

const SETUP_AUTH_ROUTES: Routes = [
  {
    path: "auth",
    loadChildren: () =>
      import("./features/auth/auth-routes").then((m) => m.Auth_ROUTES),
  },
];

const PUBLIC_ROUTES: Routes = [
  {
    path: "public/quotation/:id",
    loadComponent: () =>
      import(
        "./features/purchase-orders/components/public-quotation/public-quotation.component"
      ).then((m) => m.PublicQuotationComponent),
  },
  {
    path: "customer-display",
    loadComponent: () =>
      import(
        "./features/customer-display/customer-display.component"
      ).then((m) => m.CustomerDisplayComponent),
  },
  {
    path: "kitchen-display",
    loadComponent: () =>
      import(
        "./features/restaurant/components/active-orders/active-orders.component"
      ).then((m) => m.ActiveOrdersComponent),
  },
  {
    path: "order-receipt",
    loadComponent: () =>
      import(
        "./features/order-receipt/order-receipt.component"
      ).then((m) => m.OrderReceiptComponent),
  },
];

export const routes: Routes = environment.pos
  ? [
      ...SETUP_AUTH_ROUTES,
      ...PUBLIC_ROUTES,
      {
        path: "dashboard",
        loadChildren: () =>
          import(
            "./features/pos-dashboard-layout/pos-dashboard-layout.routes"
          ).then((m) => m.POS_DASHBOARD_LAYOUT_ROUTES),
      },
      {
        path: "backoffice",
        loadChildren: () =>
          import("./features/dashboard-layout/dashboard-layout.routes").then(
            (m) => m.DASHBOARD_LAYOUT_ROUTES
          ),
      },
      {
        path: "",
        pathMatch: "full",
        redirectTo: "auth/login",
      },
      {
        path: "**",
        redirectTo: "auth/login",
      },
    ]
  : [
      ...SETUP_AUTH_ROUTES,
      ...PUBLIC_ROUTES,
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
        path: "",
        pathMatch: "full",
        redirectTo: "auth/login",
      },
      {
        path: "**",
        redirectTo: "auth/login",
      },
    ];
