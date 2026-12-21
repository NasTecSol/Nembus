import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface StorefrontApp {
  id: number;
  name: string;
  api_key_prefix: string;
  scopes: string[];
  allowed_origins: string[];
  is_active: boolean;
  last_used_at?: string | null;
  created_at?: string | null;
}

export interface StorefrontAppListResponse {
  apps: StorefrontApp[];
  total: number;
}

export interface StorefrontAppCreateResponse {
  app: StorefrontApp;
  api_key: string;
  warning: string;
}

export interface StorefrontAppRevokeResponse {
  status: string;
  app: StorefrontApp;
}

export interface StorefrontAppPurgeResponse {
  status: string;
  id: number;
}

@Injectable({ providedIn: 'root' })
export class StorefrontAppsService {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;

  constructor(private readonly http: HttpClient) {}

  list(): Observable<StorefrontAppListResponse> {
    return this.http.get<StorefrontAppListResponse>(
      `${this.baseUrl}/api/admin/storefront-apps`
    );
  }

  create(input: { name: string; scopes: string[]; allowed_origins: string[] }): Observable<StorefrontAppCreateResponse> {
    return this.http.post<StorefrontAppCreateResponse>(
      `${this.baseUrl}/api/admin/storefront-apps`,
      input
    );
  }

  revoke(id: number): Observable<StorefrontAppRevokeResponse> {
    return this.http.delete<StorefrontAppRevokeResponse>(
      `${this.baseUrl}/api/admin/storefront-apps/${id}`
    );
  }

  purge(id: number): Observable<StorefrontAppPurgeResponse> {
    return this.http.delete<StorefrontAppPurgeResponse>(
      `${this.baseUrl}/api/admin/storefront-apps/${id}?purge=true`
    );
  }
}
