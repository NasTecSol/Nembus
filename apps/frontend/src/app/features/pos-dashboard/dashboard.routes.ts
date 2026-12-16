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
    path: "restaurant-tables",
    loadComponent: () =>
      import("./components/restaurant/table-selection/table-selection.component").then(
        (m) => m.TableSelectionComponent
      ),
  },
  {
    path: "restaurant-menu",
    loadComponent: () =>
      import("./components/restaurant/restaurant-menu/restaurant-menu.component").then(
        (m) => m.RestaurantMenuComponent
      ),
  },
  {
    path: "restaurant-checkout",
    loadComponent: () =>
      import("./components/restaurant/restaurant-checkout/restaurant-checkout.component").then(
        (m) => m.RestaurantCheckoutComponent
      ),
  },
  {
    path: "kitchen-orders",
    loadComponent: () =>
      import("../restaurant/components/active-orders/active-orders.component").then(
        (m) => m.ActiveOrdersComponent
      ),
  },
  {
    path: "kitchen-settings",
    loadComponent: () =>
      import("../restaurant/components/kitchen-settings/kitchen-settings.component").then(
        (m) => m.KitchenSettingsComponent
      ),
  },
  {
    path: "active-orders",
    loadComponent: () =>
      import("../restaurant/components/active-orders/active-orders.component").then(
        (m) => m.ActiveOrdersComponent
      ),
  },
  {
    path: "bills",
    loadChildren: () =>
      import("./bills/bills.module").then((m) => m.BillsModule),
  },
  {
    path: "zatca-documents",
    loadComponent: () =>
      import("./components/zatca-documents/zatca-documents.component").then(
        (m) => m.ZatcaDocumentsComponent
      ),
  },
  {
    path: "cashcollection",
    loadChildren: () =>
      import("./cash-collection/cash-collection.module").then(
        (m) => m.CashCollectionModule
      ),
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
  {
        path: "sessions/active",
        loadComponent: () =>
          import("../cashier-sessions/active-sessions/active-sessions.component").then(
            (m) => m.ActiveSessionsComponent
          ),
      },
      {
        path: "sessions/history",
        loadComponent: () =>
          import("../cashier-sessions/session-history/session-history.component").then(
            (m) => m.SessionHistoryComponent
          ),
      },
      // ── Customer Management placeholder pages ─────────────────────────────
      {
        path: "customers",
        loadComponent: () =>
          import("../customers-pos/customer-list/customer-list.component").then(
            (m) => m.CustomerListComponent
          ),
      },
      {
        path: "customers/new",
        loadComponent: () =>
          import("../customers-pos/add-customer-page/add-customer-page.component").then(
            (m) => m.AddCustomerPageComponent
          ),
      },
      {
        path: "customers/history",
        loadComponent: () =>
          import("../customers-pos/customer-history/customer-history.component").then(
            (m) => m.CustomerHistoryComponent
          ),
      },
      {
        path: "fingerprint",
        loadComponent: () =>
          import("./components/fingerprint/fingerprint.component").then(
            (m) => m.FingerprintComponent
          ),
      },
];

