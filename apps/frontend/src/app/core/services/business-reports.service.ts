import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from './chart-of-accounts.service';

export type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface SalesSummaryKPIs {
  gross_sales: number;
  discount_total: number;
  net_sales: number;
  tax_total: number;
  transaction_count: number;
  average_basket: number;
  prior_period_delta_pct: number | null;
}

export interface SalesTaxComponent {
  code: string;
  name: string;
  amount: number;
}

export interface PaymentMethodTotal {
  method: string;
  amount: number;
  count: number;
}

export interface SalesSummaryBucket {
  bucket: string;
  label: string;
  gross_sales: number;
  discount_total: number;
  net_sales: number;
  tax_total: number;
  transaction_count: number;
}

export interface SalesSummaryReport {
  period: string;
  date_from: string;
  date_to: string;
  store_id?: number;
  currency_code: string;
  kpis: SalesSummaryKPIs;
  tax_components: SalesTaxComponent[];
  payment_method_breakdown: PaymentMethodTotal[];
  series: SalesSummaryBucket[];
}

export interface ProfitLossSummary {
  money_in_net_sales: number;
  product_cost_cogs: number;
  gross_profit: number;
  gross_margin_pct: number;
  operating_expenses: number;
  net_profit: number;
  net_margin_pct: number;
  prior_period_net_profit: number;
  delta_pct: number | null;
  currency_code: string;
}

export interface ProfitLossAccountRow {
  account_id: number;
  account_code: string;
  account_name: string;
  name_ar?: string;
  system_role_key?: string;
  account_type: string;
  labels?: Record<string, string>;
  amount: number;
}

export interface ProfitLossAccountantView {
  revenue: ProfitLossAccountRow[];
  cogs: ProfitLossAccountRow[];
  operating_expenses: ProfitLossAccountRow[];
  total_revenue: number;
  total_cogs: number;
  total_operating_expenses: number;
  net_profit: number;
}

export interface ProfitLossReport {
  period: string;
  date_from: string;
  date_to: string;
  store_id?: number;
  currency_code: string;
  layman_summary: ProfitLossSummary;
  accountant_breakdown: ProfitLossAccountantView;
}

export interface ReportRangeFilter {
  period: ReportPeriod;
  date_from?: string;
  date_to?: string;
  store_id?: number;
}

export interface ProductMarginRow {
  product_id: number;
  sku: string;
  barcode: string;
  product_name: string;
  category_name: string;
  units_sold: number;
  net_revenue: number;
  cogs_total: number;
  gross_profit: number;
  gross_margin_pct: number;
  discount_total: number;
  on_hand_qty: number;
  margin_tier: 'high' | 'healthy' | 'low' | 'loss' | string;
}

export interface ProductMarginSummary {
  units_sold: number;
  net_revenue: number;
  cogs_total: number;
  gross_profit: number;
  gross_margin_pct: number;
  discount_total: number;
}

export interface ProductMarginReport {
  period: string;
  date_from: string;
  date_to: string;
  store_id?: number;
  category_id?: number;
  currency_code: string;
  summary: ProductMarginSummary;
  items: ProductMarginRow[];
  top_profit_products: ProductMarginRow[];
  low_margin_alerts: ProductMarginRow[];
  slow_movers: ProductMarginRow[];
}

export interface ProductMarginFilter extends ReportRangeFilter {
  category_id?: number;
}

export interface InventoryTurnoverRow {
  product_id: number;
  sku: string;
  product_name: string;
  category_name: string;
  units_sold: number;
  cogs: number;
  avg_on_hand_qty: number;
  on_hand_qty: number;
  inventory_value: number;
  turnover_ratio: number;
  days_of_inventory: number | null;
}

export interface InventoryTurnoverReport {
  period: string;
  date_from: string;
  date_to: string;
  store_id?: number;
  currency_code: string;
  items: InventoryTurnoverRow[];
  summary: Record<string, number>;
}

export interface DiscountReportRow {
  date: string;
  transaction_count: number;
  gross_sales: number;
  discount_total: number;
  discount_pct: number;
  net_sales: number;
}

export interface DiscountReport {
  period: string;
  date_from: string;
  date_to: string;
  store_id?: number;
  currency_code: string;
  summary: Record<string, number>;
  items: DiscountReportRow[];
}

export interface PurchaseSummaryRow {
  supplier_id: number;
  supplier_name: string;
  po_count: number;
  subtotal: number;
  tax_total: number;
  total_amount: number;
}

export interface PurchasesSummaryReport {
  period: string;
  date_from: string;
  date_to: string;
  store_id?: number;
  currency_code: string;
  summary: Record<string, number>;
  items: PurchaseSummaryRow[];
}

export interface SupplierSummaryRow {
  supplier_id: number;
  supplier_code: string;
  supplier_name: string;
  po_count: number;
  total_purchased: number;
  tax_total: number;
  outstanding_balance: number;
  currency_code: string;
}

export interface SuppliersSummaryReport {
  period: string;
  date_from: string;
  date_to: string;
  store_id?: number;
  currency_code: string;
  summary: Record<string, number>;
  items: SupplierSummaryRow[];
}

@Injectable({ providedIn: 'root' })
export class BusinessReportsService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    window.location.port !== '9876'
      ? ''
      : environment.baseUrl;

  private readonly root = `${this.baseUrl}/api/v1/reports`;

  constructor(private http: HttpClient) {}

  private rangeParams(filter: ReportRangeFilter): HttpParams {
    let params = new HttpParams().set('period', filter.period);
    if (filter.date_from) params = params.set('date_from', filter.date_from);
    if (filter.date_to) params = params.set('date_to', filter.date_to);
    if (filter.store_id && filter.store_id > 0) {
      params = params.set('store_id', String(filter.store_id));
    }
    return params;
  }

  getSalesSummary(filter: ReportRangeFilter): Observable<ApiResponse<SalesSummaryReport>> {
    return this.http.get<ApiResponse<SalesSummaryReport>>(`${this.root}/sales-summary`, {
      params: this.rangeParams(filter),
    });
  }

  getProfitLossSummary(filter: ReportRangeFilter): Observable<ApiResponse<ProfitLossReport>> {
    return this.http.get<ApiResponse<ProfitLossReport>>(`${this.root}/profit-loss-summary`, {
      params: this.rangeParams(filter),
    });
  }

  getProductMargins(filter: ProductMarginFilter): Observable<ApiResponse<ProductMarginReport>> {
    let params = this.rangeParams(filter);
    if (filter.category_id && filter.category_id > 0) {
      params = params.set('category_id', String(filter.category_id));
    }
    return this.http.get<ApiResponse<ProductMarginReport>>(`${this.root}/product-margins`, { params });
  }

  getInventoryTurnover(filter: ReportRangeFilter): Observable<ApiResponse<InventoryTurnoverReport>> {
    return this.http.get<ApiResponse<InventoryTurnoverReport>>(`${this.root}/inventory-turnover`, {
      params: this.rangeParams(filter),
    });
  }

  getDiscounts(filter: ReportRangeFilter): Observable<ApiResponse<DiscountReport>> {
    return this.http.get<ApiResponse<DiscountReport>>(`${this.root}/discounts`, {
      params: this.rangeParams(filter),
    });
  }

  getPurchasesSummary(filter: ReportRangeFilter): Observable<ApiResponse<PurchasesSummaryReport>> {
    return this.http.get<ApiResponse<PurchasesSummaryReport>>(`${this.root}/purchases-summary`, {
      params: this.rangeParams(filter),
    });
  }

  getSuppliersSummary(filter: ReportRangeFilter): Observable<ApiResponse<SuppliersSummaryReport>> {
    return this.http.get<ApiResponse<SuppliersSummaryReport>>(`${this.root}/suppliers-summary`, {
      params: this.rangeParams(filter),
    });
  }
}
