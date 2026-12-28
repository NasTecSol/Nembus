import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from './chart-of-accounts.service';

export interface PackUpgradeRequest {
  organization_id?: number;
  locale_pack_code?: string;
}

export interface LocaleChartOfAccountTemplate {
  key: string;
  code: string;
  name: string;
  labels?: Record<string, string>;
  type: string;
  parent_code?: string;
  parent_system_role_key?: string;
  system_role_key?: string;
}

export interface LocaleTaxComponentTemplate {
  key: string;
  code: string;
  name: string;
  rate: number;
  gl_role_key?: string;
  compliance_code?: string;
}

export interface LocaleTaxCategoryTemplate {
  key: string;
  code: string;
  name: string;
  tax_rate: number;
  is_inclusive: boolean;
  gl_role_key?: string;
  compliance_code?: string;
  exemption_reason?: string;
  components?: LocaleTaxComponentTemplate[];
}

export interface LocalePaymentMethodTemplate {
  key: string;
  code: string;
  name: string;
  method_kind: string;
  instrument_type?: string;
  provider?: string;
  clearing_gl_role_key?: string;
  is_enabled_by_default?: boolean;
  gateway_disabled_by_default?: boolean;
}

export interface SAPSyncScopeTemplate {
  domain: string;
  direction: string;
  mode: string;
  quarantine_policy: string;
  is_enabled: boolean;
  auto_post: boolean;
  approval_required: boolean;
}

export interface SAPPointer {
  key: string;
  domain: string;
  name: string;
  description?: string;
  value_type?: string;
  default_value?: unknown;
  override_level?: string;
}

export interface TaxComponentAddition {
  tax_code: string;
  sequence: number;
  component: LocaleTaxComponentTemplate;
}

export interface PackUpgradeSkip {
  kind: string;
  code: string;
  name?: string;
  reason: string;
}

export interface PackUpgradePlan {
  organization_id: number;
  locale_pack_code: string;
  locale_pack_name: string;
  country_code: string;
  current_version: string;
  latest_version: string;
  current_content_hash: string;
  latest_content_hash: string;
  up_to_date: boolean;
  sap_entitled: boolean;
  added_accounts: LocaleChartOfAccountTemplate[];
  backfill_accounts: string[];
  added_tax_categories: LocaleTaxCategoryTemplate[];
  added_tax_components: TaxComponentAddition[];
  backfill_tax_categories: string[];
  added_payment_methods: LocalePaymentMethodTemplate[];
  added_sap_sync_scopes: SAPSyncScopeTemplate[];
  added_sap_policies: SAPPointer[];
  skipped_customized: PackUpgradeSkip[];
  preserved_historical_rates: PackUpgradeSkip[];
}

export interface PackUpgradeResult {
  plan: PackUpgradePlan;
  applied: boolean;
  accounts_inserted: number;
  tax_categories_inserted: number;
  tax_components_inserted: number;
  payment_methods_inserted: number;
  sap_sync_scopes_inserted: number;
  sap_policies_inserted: number;
  accounts_backfilled: number;
  tax_categories_backfilled: number;
  customized_preserved: number;
  historical_rates_preserved: number;
  locale_pack_version: string;
  content_hash: string;
}

@Injectable({ providedIn: 'root' })
export class PackUpgradeService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;

  private readonly root = `${this.baseUrl}/api/v1/admin/pack-upgrades`;

  constructor(private http: HttpClient) {}

  preview(req: PackUpgradeRequest = {}): Observable<ApiResponse<PackUpgradePlan>> {
    return this.http.post<ApiResponse<PackUpgradePlan>>(`${this.root}/preview`, req);
  }

  apply(req: PackUpgradeRequest = {}): Observable<ApiResponse<PackUpgradeResult>> {
    return this.http.post<ApiResponse<PackUpgradeResult>>(`${this.root}/apply`, req);
  }
}
