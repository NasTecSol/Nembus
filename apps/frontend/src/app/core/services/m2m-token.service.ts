import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { DeviceConfigService } from './device-config.service';

interface M2mTokenResponse {
  token?: string;
  tenant_id?: string;
  data?: { token?: string; is_active?: boolean };
  is_active?: boolean;
}

@Injectable({ providedIn: 'root' })
export class M2mTokenService {
  private readonly tokenKey = 'pos_m2m_token';
  private readonly tenantKey = 'pos_m2m_tenant_id';
  private readonly pendingByTenant = new Map<string, Promise<string>>();

  readonly localApiUrl = environment.baseUrl.replace(/\/+$/, '');
  private readonly localTokens = new Map<string, string>();
  private readonly pendingLocalTokens = new Map<string, Promise<string>>();

  constructor(
    private http: HttpClient,
    private deviceConfig: DeviceConfigService,
  ) {}

  async ensureLocalToken(tenantId = this.getSelectedTenantId(), refresh = false): Promise<string> {
    tenantId = tenantId.trim();
    if (!tenantId) throw new Error('Select the cloned tenant before preparing local POS access.');
    const pending = this.pendingLocalTokens.get(tenantId);
    if (pending) return pending;
    const cached = this.localTokens.get(tenantId);
    if (cached && !refresh) return cached;
    if (refresh) this.localTokens.delete(tenantId);
    const request = this.requestLocalToken(tenantId);
    this.pendingLocalTokens.set(tenantId, request);
    try { return await request; }
    finally { this.pendingLocalTokens.delete(tenantId); }
  }

  private async requestLocalToken(tenantId: string): Promise<string> {
    const response = await firstValueFrom(this.http.post<M2mTokenResponse>(
      `${this.localApiUrl}/api/m2m/tokens`,
      { client_id: `local-pos-zatca-${tenantId}`, client_name: 'Local POS ZATCA', years: 1 },
      { headers: { 'x-tenant-id': tenantId, 'x-m2m-key': environment.m2mBootstrapSecret } }
    ));
    const token = response?.token || response?.data?.token;
    if (!token || response?.is_active === false || response?.data?.is_active === false) {
      throw new Error('The local POS API did not return an active M2M token.');
    }
    if (this.getSelectedTenantId() !== tenantId) throw new Error('The selected tenant changed. Please retry onboarding.');
    // A separate cache prevents local JWTs from replacing the cloud M2M token.
    this.localTokens.set(tenantId, token);
    return token;
  }

  getToken(tenantId = this.getSelectedTenantId()): string | null {
    if (!tenantId || localStorage.getItem(this.tenantKey) !== tenantId) return null;
    return localStorage.getItem(this.tokenKey);
  }

  async ensureToken(tenantId: string, forceRefresh = false): Promise<string> {
    const normalizedTenantId = tenantId.trim();
    if (!normalizedTenantId) throw new Error('Select an organization before requesting an application token.');

    const existingToken = this.getToken(normalizedTenantId);
    if (existingToken && !forceRefresh) return existingToken;
    const pendingRequest = this.pendingByTenant.get(normalizedTenantId);
    if (pendingRequest) return pendingRequest;

    const request = this.requestToken(normalizedTenantId);
    this.pendingByTenant.set(normalizedTenantId, request);
    try {
      return await request;
    } finally {
      this.pendingByTenant.delete(normalizedTenantId);
    }
  }

  private async requestToken(tenantId: string): Promise<string> {
    const headers = new HttpHeaders({
      'x-tenant-id': tenantId,
      'x-m2m-key': environment.m2mBootstrapSecret,
      'Content-Type': 'application/json'
    });
    const cloudBase = (environment.cloudBaseUrl || environment.baseUrl || '').replace(/\/$/, '');
    const response = await firstValueFrom(this.http.get<M2mTokenResponse | any>(
      `${cloudBase}/api/m2m/tokens`,
      { headers }
    ));

    // The cloud registry lists multiple clients. Never take an inactive entry
    // or a token bound to another tenant simply because it appears first.
    const candidates = Array.isArray(response) ? response : [response?.data || response];
    const registration = candidates.find((candidate: M2mTokenResponse) =>
      typeof candidate?.token === 'string' && candidate.token.trim() !== '' &&
      candidate.is_active !== false &&
      (Array.isArray(response) ? candidate.tenant_id === tenantId :
        !candidate.tenant_id || candidate.tenant_id === tenantId));
    const token = registration?.token;
    if (!token) {
      throw new Error(`No active cloud M2M registration exists for tenant "${tenantId}". Create or activate its registration on the cloud server.`);
    }
    if (this.getSelectedTenantId() !== tenantId) {
      throw new Error('The selected organization changed while its access token was being created. Please select it again.');
    }

    localStorage.setItem(this.tokenKey, token);
    localStorage.setItem(this.tenantKey, tenantId);
    void this.deviceConfig.save();
    return token;
  }

  getSelectedTenantId(): string {
    return localStorage.getItem('last_cloned_tenant') || localStorage.getItem('tenantId') || localStorage.getItem(this.tenantKey) || '';
  }
}
