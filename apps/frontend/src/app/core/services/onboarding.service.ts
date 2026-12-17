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
}

export interface ProvisionStoreInput {
  name: string;
  code: string;
  store_type: string;
}

export interface ProvisionTenantRequest {
  tenant_name: string;
  slug: string;
  profile: string;
  organization_name: string;
  organization_code: string;
  stores: ProvisionStoreInput[];
  admin_username: string;
  admin_email: string;
  admin_password: string;
  enable_sap: boolean;
  enable_zatca: boolean;
}

@Injectable({ providedIn: 'root' })
export class OnboardingService {
  private readonly base = environment.baseUrl;

  constructor(private http: HttpClient) {}

  async listProfiles(): Promise<TenantProfile[]> {
    const res = await firstValueFrom(
      this.http.get<{ data: TenantProfile[] }>(`${this.base}/api/onboarding/profiles`)
    );
    return res?.data ?? [];
  }

  async provisionTenant(body: ProvisionTenantRequest): Promise<unknown> {
    const res = await firstValueFrom(
      this.http.post(`${this.base}/api/onboarding/provision`, body)
    );
    return res;
  }
}