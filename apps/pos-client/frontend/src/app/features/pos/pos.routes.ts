import { Routes } from "@angular/router";

export const POS_ROUTES: Routes = [
  {
    path: "",
    redirectTo: "transactions/list",
    pathMatch: "full",
  },
  {
    path: "transactions",
    children: [
      {
        path: "list",
        loadComponent: () =>
          import("./components/transaction-list/transaction-list.component").then(
            (m) => m.TransactionListComponent
          ),
      },
      {
        // F1-M2 decision (A): the register owns the sale flow; no duplicate backoffice sale UX.
        // `/dashboard` is the register POS home (POS_DASHBOARD_ROUTES path "").
        path: "new",
        redirectTo: "/dashboard",
        pathMatch: "full",
      },
      {
        // F1-M2 decision (B, read-only entry): void receipts are inspected from the real list.
        path: "void",
        redirectTo: "list",
        pathMatch: "full",
      },
    ],
  },
  {
    path: "terminals",
    children: [
      {
        path: "",
        redirectTo: "list",
        pathMatch: "full",
      },
      {
        path: "list",
        loadComponent: () =>
          import("./components/terminal-list/terminal-list.component").then(
            (m) => m.TerminalListComponent
          ),
      },
      {
        path: "new",
        loadComponent: () =>
          import("./components/add-terminal/add-terminal.component").then(
            (m) => m.AddTerminalComponent
          ),
      },
    ],
  },
  {
    path: "invoices",
    children: [
      {
        path: "",
        redirectTo: "list",
        pathMatch: "full",
      },
      {
        path: "list",
        loadComponent: () =>
          import("./components/invoices/invoice-list/invoice-list.component").then(
            (m) => m.InvoiceListComponent
          ),
      },
      {
        path: "create",
        loadComponent: () =>
          import("./components/invoices/create-invoice/create-invoice.component").then(
            (m) => m.CreateInvoiceComponent
          ),
      },
    ],
  },
  {
    path: "reports",
    children: [
      {
        path: "daily",
        loadComponent: () =>
          import("./components/daily-sales/daily-sales.component").then(
            (m) => m.DailySalesComponent
          ),
      },
      {
        path: "cashier",
        loadComponent: () =>
          import("./components/cashier-performance/cashier-performance.component").then(
            (m) => m.CashierPerformanceComponent
          ),
      },
    ],
  },
];
