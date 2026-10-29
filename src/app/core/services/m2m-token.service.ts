import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

interface M2mTokenResponse {
  token?: string;
  data?: { token?: string; is_active?: boolean };
  is_active?: boolean;
}

@Injectable({ providedIn: 'root' })
export class M2mTokenService {
  private readonly tokenKey = 'pos_m2m_token';
  private readonly tenantKey = 'pos_m2m_tenant_id';
  private readonly pendingByTenant = new Map<string, Promise<string>>();

  constructor(private http: HttpClient) {}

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
    const response = await firstValueFrom(this.http.post<M2mTokenResponse>(
      `https://nembus.nashrms.com/api/m2m/tokens`,
      {
        client_id: 'pos-App',
        client_name: 'pos-App',
        scopes: ['products:read', 'orders:write'],
        years: 5
      },
      { headers }
    ));

    const token = response?.token || response?.data?.token;
    if (!token || response?.is_active === false || response?.data?.is_active === false) {
      throw new Error('The API did not return an active M2M token.');
    }
    if (this.getSelectedTenantId() !== tenantId) {
      throw new Error('The selected organization changed while its access token was being created. Please select it again.');
    }

    localStorage.setItem(this.tokenKey, token);
    localStorage.setItem(this.tenantKey, tenantId);
    return token;
  }

  getSelectedTenantId(): string {
    return localStorage.getItem('last_cloned_tenant') || localStorage.getItem('tenantId') || '';
  }
}
