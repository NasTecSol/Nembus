import { Routes } from "@angular/router";
import { ProductPerformanceComponent } from "./components/product-performance/product-performance.component";
import { PurchaseSummaryComponent } from "./components/purchase-summary/purchase-summary.component";
import { SupplierAnalysisComponent } from "./components/supplier-analysis/supplier-analysis.component";
import { StockValuationComponent } from "./components/stock-valuation/stock-valuation.component";
import { InventoryTurnoverComponent } from "./components/inventory-turnover/inventory-turnover.component";
import { ProfitLossComponent } from "./components/profit-loss/profit-loss.component";
import { DiscountAnalysisComponent } from "./components/discount-analysis/discount-analysis.component";
import { ZReportComponent } from "./components/z-report/z-report.component";
import { SalesPeriodReportComponent } from "./components/sales-period-report/sales-period-report.component";

export const REPORTS_ROUTES: Routes = [
  {
    path: "",
    redirectTo: "daily",
    pathMatch: "full",
  },
  {
    path: "daily",
    component: SalesPeriodReportComponent,
    data: { period: "daily" },
  },
  {
    path: "weekly",
    component: SalesPeriodReportComponent,
    data: { period: "weekly" },
  },
  {
    path: "monthly",
    component: SalesPeriodReportComponent,
    data: { period: "monthly" },
  },
  {
    path: "yearly",
    component: SalesPeriodReportComponent,
    data: { period: "yearly" },
  },
  {
    path: "products",
    component: ProductPerformanceComponent,
  },
  {
    path: "summary",
    component: PurchaseSummaryComponent,
  },
  {
    path: "suppliers",
    component: SupplierAnalysisComponent,
  },
  {
    path: "valuation",
    component: StockValuationComponent,
  },
  {
    path: "turnover",
    component: InventoryTurnoverComponent,
  },
  {
    path: "pl",
    component: ProfitLossComponent,
  },
  {
    path: "discounts",
    component: DiscountAnalysisComponent,
  },
  {
    path: "z-report",
    component: ZReportComponent,
  },
  {
    path: "compliance",
    loadComponent: () =>
      import("./components/compliance-reports/compliance-reports.component").then(
        (m) => m.ComplianceReportsComponent
      ),
  },
  {
    path: "sales",
    redirectTo: "daily",
    pathMatch: "full",
  },
  {
    path: "sales/daily",
    redirectTo: "daily",
    pathMatch: "full",
  },
  {
    path: "sales/weekly",
    redirectTo: "weekly",
    pathMatch: "full",
  },
  {
    path: "sales/monthly",
    redirectTo: "monthly",
    pathMatch: "full",
  },
  {
    path: "sales/yearly",
    redirectTo: "yearly",
    pathMatch: "full",
  },
  {
    path: "sales/products",
    redirectTo: "products",
    pathMatch: "full",
  },
  {
    path: "purchases",
    redirectTo: "summary",
    pathMatch: "full",
  },
  {
    path: "purchases/summary",
    redirectTo: "summary",
    pathMatch: "full",
  },
  {
    path: "purchases/suppliers",
    redirectTo: "suppliers",
    pathMatch: "full",
  },
  {
    path: "inventory",
    redirectTo: "valuation",
    pathMatch: "full",
  },
  {
    path: "inventory/valuation",
    redirectTo: "valuation",
    pathMatch: "full",
  },
  {
    path: "inventory/turnover",
    redirectTo: "turnover",
    pathMatch: "full",
  },
  {
    path: "inventory/z-report",
    redirectTo: "z-report",
    pathMatch: "full",
  },
  {
    path: "financial",
    redirectTo: "pl",
    pathMatch: "full",
  },
  {
    path: "financial/pl",
    redirectTo: "pl",
    pathMatch: "full",
  },
  {
    path: "financial/discounts",
    redirectTo: "discounts",
    pathMatch: "full",
  },
  {
    path: "zatca",
    redirectTo: "../zatca/dashboard",
    pathMatch: "full",
  },
  {
    path: "zatca/dashboard",
    redirectTo: "../zatca/dashboard",
    pathMatch: "full",
  },
  {
    path: "zatca/failed-pending",
    redirectTo: "../zatca/failed-pending",
    pathMatch: "full",
  },
  {
    path: "zatca/submission-history",
    redirectTo: "../zatca/submission-history",
    pathMatch: "full",
  },
];
