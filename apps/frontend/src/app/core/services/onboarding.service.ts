import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface TenantProfile {
  code: string;
  label: string;
  description: string;
  module_codes: string[];
  store_types: string[];
  default_integrations?: Record<string, boolean>;
  release_version?: number;
  content_hash?: string;
  // UI envelope summary (theme + localization) surfaced by the master catalog list.
  theme_preset?: string;
  theme_tokens?: Record<string, string>;
  primary_language?: string;
  supported_languages?: string[];
  text_direction?: string;
  default_locale?: string;
  default_currency?: string;
}

export interface SAPStoreMapping {
  warehouse?: string;
  tax_code?: string;
  customer_code?: string;
  series?: string;
}

export interface ProvisionStoreInput {
  name: string;
  code: string;
  store_type: string;
  address?: string;
  terminal_count?: number;
  price_list?: string;
  sap?: SAPStoreMapping;
}

export interface ProvisionTenantRequest {
  tenant_name: string;
  slug: string;
  profile: string;
  organization_name: string;
  organization_code: string;
  tax_id?: string;
  currency_code?: string;
  country_code?: string;
  timezone?: string;
  stores: ProvisionStoreInput[];
  admin_username: string;
  admin_email: string;
  enable_sap: boolean;
  enable_zatca: boolean;
  zatca_mode?: 'disabled' | 'simulation' | 'production';
  enable_zk?: boolean;
  enabled_integrations?: string[];
  policy_preset?: 'strict' | 'standard' | 'relaxed';
}

export interface ProvisionJobStep {
  step_name: string;
  step_order: number;
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped';
  error_message?: string;
  started_at?: string;
  finished_at?: string;
}

export interface ProvisionResult {
  tenant_id: string;
  slug: string;
  database: string;
  organization_id: number;
  admin_user_id: number;
  admin_username: string;
  must_change_password: boolean;
  catalog_version: number;
  catalog_hash: string;
  template: string;
  sap_agent_snippet?: Record<string, unknown>;
}

export interface ProvisionJobStatus {
  job_id: string;
  slug: string;
  template_code: string;
  release_version: number;
  database_name: string;
  status: 'queued' | 'running' | 'active' | 'failed' | 'cancelled';
  current_step: string;
  error_message?: string;
  attempts: number;
  steps: ProvisionJobStep[];
  result?: ProvisionResult;
  one_time_admin_password?: string;
  password_available?: boolean;
  created_at: string;
  updated_at: string;
}

export interface SlugCheckResult {
  slug: string;
  available: boolean;
  reason?: string;
}

export interface CatalogReleaseInfo {
  id: number;
  version: number;
  content_hash: string;
  status: string;
  published_by: string;
  published_at: string;
  already_published?: boolean;
  templates_count: number;
}

export interface CatalogStudioUIConfig {
  theme_preset: string;
  theme_tokens: Record<string, string>;
  sidebar_density: string;
  default_landing_route: Record<string, string>;
  pinned_shortcuts?: string[];
  label_overrides?: Record<string, string>;
  feature_flags?: Record<string, boolean>;
  role_permissions?: Record<string, string[]>;
  enabled_surfaces?: string[];
  // Localization envelope (mirrors tenantcatalog.ProfileUICustomization).
  primary_language?: string;
  supported_languages?: string[];
  text_direction?: string;
  default_locale?: string;
  default_currency?: string;
}

export interface CatalogStudioSubmenu {
  code: string;
  name: string;
  route_path: string;
  surface: string;
  hidden_in_nav?: boolean;
}

export interface CatalogStudioMenu {
  code: string;
  name: string;
  route_path: string;
  surface: string;
  hidden_in_nav?: boolean;
  submenus?: CatalogStudioSubmenu[];
}

export interface CatalogStudioModule {
  code: string;
  name: string;
  surface: string;
  master_only?: boolean;
  hidden_in_nav?: boolean;
  menus: CatalogStudioMenu[];
}

export interface CatalogStudioRole {
  code: string;
  name: string;
  permissions: string[];
}

export interface CatalogProfileDetail {
  code: string;
  label: string;
  description: string;
  module_codes: string[];
  store_types: string[];
  default_integrations: Record<string, boolean>;
  domain_defaults: Record<string, unknown>;
  ui_config: CatalogStudioUIConfig;
  tree: CatalogStudioModule[];
  roles: CatalogStudioRole[];
  permissions: string[];
  release_version: number;
  content_hash: string;
}

export interface CatalogProfilePatch {
  label?: string;
  description?: string;
  store_types?: string[];
  default_integrations?: Record<string, boolean>;
  theme_preset?: string;
  theme_tokens?: Record<string, string>;
  sidebar_density?: string;
  default_landing_route?: Record<string, string>;
  label_overrides?: Record<string, string>;
  feature_flags?: Record<string, boolean>;
  role_permissions?: Record<string, string[]>;
  primary_language?: string;
  supported_languages?: string[];
  text_direction?: string;
  default_locale?: string;
  default_currency?: string;
}

export interface UpgradeDryRunReport {
  slug: string;
  current_version: number;
  target_version: number;
  up_to_date: boolean;
  seeded_unchanged_policies: number;
  customized_skipped_policies: number;
  planned_actions: string[];
}

export interface CatalogRolloutReport {
  slug: string;
  profile: string;
  previous_version: number;
  applied_version: number;
  content_hash: string;
  up_to_date: boolean;
  additive_only: boolean;
  modules_synced: number;
  permissions_synced: number;
  customized_policies_preserved: number;
  applied_by: string;
}

@Injectable({ providedIn: 'root' })
export class OnboardingService {
  private readonly base =environment.baseUrl;
    // !environment.production &&
    // typeof window !== 'undefined' &&
    // (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    //   ? ''
    //   : environment.baseUrl;

  constructor(private http: HttpClient) {}

  async listProfiles(): Promise<TenantProfile[]> {
    const res = await firstValueFrom(
      this.http.get<{ data: TenantProfile[] }>(`${this.base}/api/onboarding/profiles`)
    );
    return res?.data ?? [];
  }

  async checkSlug(slug: string): Promise<SlugCheckResult> {
    const res = await firstValueFrom(
      this.http.get<{ data: SlugCheckResult }>(`${this.base}/api/onboarding/slug-check`, {
        params: { slug },
      })
    );
    return res?.data ?? { slug, available: false, reason: 'Unable to validate slug' };
  }

  async provisionTenant(body: ProvisionTenantRequest): Promise<ProvisionJobStatus> {
    const res = await firstValueFrom(
      this.http.post<{ data: ProvisionJobStatus }>(`${this.base}/api/onboarding/provision`, body)
    );
    return res.data;
  }

  async getJob(jobId: string, revealPassword = false): Promise<ProvisionJobStatus> {
    const res = await firstValueFrom(
      this.http.get<{ data: ProvisionJobStatus }>(`${this.base}/api/onboarding/jobs/${jobId}`, {
        params: revealPassword ? { reveal_password: 'true' } : {},
      })
    );
    return res.data;
  }

  async retryJob(jobId: string): Promise<ProvisionJobStatus> {
    const res = await firstValueFrom(
      this.http.post<{ data: ProvisionJobStatus }>(`${this.base}/api/onboarding/jobs/${jobId}/retry`, {})
    );
    return res.data;
  }

  async resetJob(jobId: string): Promise<void> {
    await firstValueFrom(
      this.http.post(`${this.base}/api/onboarding/jobs/${jobId}/reset`, {})
    );
  }

  async publishCatalog(): Promise<CatalogReleaseInfo> {
    const res = await firstValueFrom(
      this.http.post<{ data: CatalogReleaseInfo }>(`${this.base}/api/onboarding/publish`, {})
    );
    return res.data;
  }

  async listCatalogReleases(): Promise<CatalogReleaseInfo[]> {
    const res = await firstValueFrom(
      this.http.get<{ data: CatalogReleaseInfo[] }>(`${this.base}/api/onboarding/catalog/releases`)
    );
    return res?.data ?? [];
  }

  async getCatalogProfile(code: string): Promise<CatalogProfileDetail> {
    const res = await firstValueFrom(
      this.http.get<{ data: CatalogProfileDetail }>(
        `${this.base}/api/onboarding/catalog/profiles/${encodeURIComponent(code)}`
      )
    );
    return res.data;
  }

  async updateCatalogProfile(code: string, patch: CatalogProfilePatch): Promise<CatalogProfileDetail> {
    const res = await firstValueFrom(
      this.http.put<{ data: CatalogProfileDetail }>(
        `${this.base}/api/onboarding/catalog/profiles/${encodeURIComponent(code)}`,
        patch
      )
    );
    return res.data;
  }

  async upgradeDryRun(slug: string): Promise<UpgradeDryRunReport> {
    const res = await firstValueFrom(
      this.http.get<{ data: UpgradeDryRunReport }>(
        `${this.base}/api/onboarding/upgrade-dry-run/${encodeURIComponent(slug)}`
      )
    );
    return res.data;
  }

  async rolloutCatalog(slug: string): Promise<CatalogRolloutReport> {
    const res = await firstValueFrom(
      this.http.post<{ data: CatalogRolloutReport }>(
        `${this.base}/api/onboarding/catalog/rollout/${encodeURIComponent(slug)}`,
        {}
      )
    );
    return res.data;
  }
}
