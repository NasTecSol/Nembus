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
  timezone?: string;
  stores: ProvisionStoreInput[];
  admin_username: string;
  admin_email: string;
  enable_sap: boolean;
  enable_zatca: boolean;
  zatca_mode?: 'disabled' | 'simulation' | 'production';
  enable_zk?: boolean;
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

@Injectable({ providedIn: 'root' })
export class OnboardingService {
  private readonly base =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;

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
}
