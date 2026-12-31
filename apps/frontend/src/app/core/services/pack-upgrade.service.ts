import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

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
  current_integrations?: string[];
  added_integrations?: string[];
  added_accounts: any[];
  backfill_accounts: string[];
  added_tax_categories: any[];
  added_tax_components: any[];
  backfill_tax_categories: string[];
  added_payment_methods: any[];
  added_sap_sync_scopes: any[];
  added_sap_policies: any[];
  added_integration_policies?: any[];
  skipped_customized: any[];
  preserved_historical_rates: any[];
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
  integrations_activated?: string[];
  integration_modules_seeded: number;
  integration_policies_seeded: number;
  accounts_backfilled: number;
  tax_categories_backfilled: number;
  customized_preserved: number;
  historical_rates_preserved: number;
  locale_pack_version: string;
  content_hash: string;
}

interface ApiResponse<T> { code: number; message: string; data: T; }

@Injectable({ providedIn: 'root' })
export class PackUpgradeService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;
  private readonly base = `${this.baseUrl}/api/v1/admin/pack-upgrades`;
  constructor(private http: HttpClient) {}

  preview(body: { locale_pack_code?: string; enabled_integrations?: string[] }): Observable<ApiResponse<PackUpgradePlan>> {
    return this.http.post<ApiResponse<PackUpgradePlan>>(`${this.base}/preview`, body);
  }

  apply(body: { locale_pack_code?: string; enabled_integrations?: string[] }): Observable<ApiResponse<PackUpgradeResult>> {
    return this.http.post<ApiResponse<PackUpgradeResult>>(`${this.base}/apply`, body);
  }
}
