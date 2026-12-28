import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from './chart-of-accounts.service';

export interface ComplianceReportInfo {
  code: string;
  name: string;
  name_local?: string;
  country_code: string;
  regime: string;
  endpoint: string;
  supports_csv: boolean;
}

export interface AvailableComplianceReports {
  organization_id: number;
  country_code: string;
  currency: string;
  regime?: string;
  reports: ComplianceReportInfo[];
}

export interface ComplianceDateRange {
  date_from?: string;
  date_to?: string;
}

export interface ComplianceVATBucket {
  code: string;
  label_en: string;
  label_ar: string;
  sales_net: number;
  sales_tax: number;
  purchases_net: number;
  purchases_tax: number;
}

export interface ComplianceVATReturn {
  organization_id: number;
  country_code: string;
  regime: string;
  currency: string;
  date_from?: string;
  date_to?: string;
  buckets: ComplianceVATBucket[];
  total_sales_net: number;
  total_sales_tax: number;
  total_purchases_net: number;
  total_purchases_tax: number;
  net_vat_payable: number;
}

export interface BilingualFinancialLine {
  account_id: number;
  account_code: string;
  account_type: string;
  system_role_key?: string;
  name_en: string;
  name_ar: string;
  labels: Record<string, string>;
  debit: number;
  credit: number;
  balance: number;
}

export interface BilingualTrialBalance {
  rows: BilingualFinancialLine[];
  total_debit: number;
  total_credit: number;
  balanced: boolean;
}

export interface BilingualFinancialSection {
  key: string;
  label_en: string;
  label_ar: string;
  lines: BilingualFinancialLine[];
  total: number;
}

export interface BilingualBalanceSheet {
  sections: BilingualFinancialSection[];
  total_assets: number;
  total_liabilities: number;
  total_equity: number;
  total_revenue: number;
  total_expense: number;
  net_income: number;
  total_liabilities_and_equity: number;
  balanced: boolean;
}

export interface BilingualFinancialReport {
  organization_id: number;
  country_code: string;
  regime: string;
  currency: string;
  date_from?: string;
  date_to?: string;
  trial_balance: BilingualTrialBalance;
  balance_sheet: BilingualBalanceSheet;
}

export interface FBRTaxCodeSummary {
  code: string;
  taxable_value: number;
  tax_amount: number;
}

export interface FBRSalesTaxReconciliation {
  organization_id: number;
  country_code: string;
  regime: string;
  currency: string;
  date_from?: string;
  date_to?: string;
  output_taxable_value: number;
  output_tax: number;
  input_taxable_value: number;
  input_tax: number;
  further_taxable_value: number;
  further_tax: number;
  wht_deducted: number;
  net_sales_tax_payable: number;
  output_by_code: FBRTaxCodeSummary[];
  input_by_code: FBRTaxCodeSummary[];
}

export interface ProvincialTaxLine {
  code: string;
  authority: string;
  taxable_value: number;
  tax_amount: number;
}

export interface ProvincialTaxBreakdown {
  organization_id: number;
  country_code: string;
  regime: string;
  currency: string;
  date_from?: string;
  date_to?: string;
  lines: ProvincialTaxLine[];
  total_taxable_value: number;
  total_tax: number;
}

export interface WHTLedgerEntry {
  date: string;
  party_name: string;
  source: string;
  document_number: string;
  component_code: string;
  component_name: string;
  gl_role_key?: string;
  rate_percent: number;
  base_amount: number;
  tax_amount: number;
}

export interface WHTComponentTotal {
  component_code: string;
  component_name: string;
  gl_role_key?: string;
  rate_percent: number;
  base_amount: number;
  tax_amount: number;
  entry_count: number;
}

export interface WHTDeductionLedger {
  organization_id: number;
  country_code: string;
  regime: string;
  currency: string;
  date_from?: string;
  date_to?: string;
  entries: WHTLedgerEntry[];
  totals_by_component: WHTComponentTotal[];
  total_tax: number;
}

@Injectable({ providedIn: 'root' })
export class ComplianceReportsService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;

  private readonly root = `${this.baseUrl}/api/v1/reports/compliance`;

  constructor(private http: HttpClient) {}

  private params(range: ComplianceDateRange): HttpParams {
    let params = new HttpParams();
    if (range.date_from) params = params.set('date_from', range.date_from);
    if (range.date_to) params = params.set('date_to', range.date_to);
    return params;
  }

  available(): Observable<ApiResponse<AvailableComplianceReports>> {
    return this.http.get<ApiResponse<AvailableComplianceReports>>(`${this.root}/available`);
  }

  vatReturn(range: ComplianceDateRange): Observable<ApiResponse<ComplianceVATReturn>> {
    return this.http.get<ApiResponse<ComplianceVATReturn>>(`${this.root}/vat-return`, {
      params: this.params(range),
    });
  }

  bilingualFinancials(range: ComplianceDateRange): Observable<ApiResponse<BilingualFinancialReport>> {
    return this.http.get<ApiResponse<BilingualFinancialReport>>(`${this.root}/bilingual-financials`, {
      params: this.params(range),
    });
  }

  fbrSalesTax(range: ComplianceDateRange): Observable<ApiResponse<FBRSalesTaxReconciliation>> {
    return this.http.get<ApiResponse<FBRSalesTaxReconciliation>>(`${this.root}/fbr-sales-tax`, {
      params: this.params(range),
    });
  }

  provincialTax(range: ComplianceDateRange): Observable<ApiResponse<ProvincialTaxBreakdown>> {
    return this.http.get<ApiResponse<ProvincialTaxBreakdown>>(`${this.root}/provincial-tax`, {
      params: this.params(range),
    });
  }

  whtLedger(range: ComplianceDateRange): Observable<ApiResponse<WHTDeductionLedger>> {
    return this.http.get<ApiResponse<WHTDeductionLedger>>(`${this.root}/wht-ledger`, {
      params: this.params(range),
    });
  }

  /** Fetch a report by catalog code, returning its typed payload. */
  loadByCode(
    code: string,
    range: ComplianceDateRange
  ): Observable<
    ApiResponse<
      | ComplianceVATReturn
      | BilingualFinancialReport
      | FBRSalesTaxReconciliation
      | ProvincialTaxBreakdown
      | WHTDeductionLedger
    >
  > {
    switch (code) {
      case 'sa_vat_return':
        return this.vatReturn(range);
      case 'sa_bilingual_financials':
        return this.bilingualFinancials(range);
      case 'pk_fbr_sales_tax':
        return this.fbrSalesTax(range);
      case 'pk_provincial_tax':
        return this.provincialTax(range);
      case 'pk_wht_ledger':
        return this.whtLedger(range);
      default:
        throw new Error(`Unsupported compliance report code: ${code}`);
    }
  }
}
