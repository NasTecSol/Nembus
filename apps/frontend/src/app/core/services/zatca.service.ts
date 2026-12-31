import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { M2mTokenService } from './m2m-token.service';
import { DeviceConfigService } from './device-config.service';



export interface ZatcaDocStatus {
  valid: boolean;
  zatca_doc_status: 'reported' | 'cleared' | 'rejected' | 'pending' | string;
}

export interface ZatcaDocumentItem {
  id: number;
  icv: number;
  zatca_uuid: string;
  entity_type: string;
  entity_id: string;
  organization_id?: number;
  store_id?: number;
  pos_terminal_id?: number;
  device_config_id?: number;
  pih?: string;
  xml_hash?: string;
  signed_xml?: string;
  qr_code_base64?: string;
  zatca_response?: string;
  zatca_status?: ZatcaDocStatus;
  submitted_at: string;
  cleared_at?: string;
  created_at?: string;
  updated_at?: string;
}

export interface ZatcaDocumentsResponse {
  statusCode: number;
  message: string;
  data: {
    documents: ZatcaDocumentItem[];
    page: number;
    limit: number;
    total: number;
    total_pages: number;
    has_next_page: boolean;
  };
}

export interface ZatcaDocumentsQuery {
  page?: number;
  limit?: number;
  store_id?: number;
  pos_terminal_id?: number;
}

export interface ZatcaOnboardRequest {
  organization_id?: number;
  store_id?: number;
  pos_terminal_id?: number;
  device_serial: string;
  device_type?: string;
  otp?: string;
  zatca_env?: 'simulation' | 'production';
  /** Backwards compatibility for the Settings form; new callers should use zatca_env. */
  env?: 'sandbox' | 'simulation' | 'production';

}

export interface ZatcaDeviceConfig {
  id?: number;
  device_serial: string;
  device_type?: string;
  compliance_csid?: string;
  production_csid?: string;
  csid_expiry?: string;
  zatca_env: 'sandbox' | 'simulation' | 'production';
  is_active: boolean;
  onboarded: boolean;
  last_onboarded_at?: string;
  vat_id?: string;
}


export interface ZatcaSetupStatus {
  enabled: boolean;
  device_id?: number;
  device_serial?: string;
  store_id?: number;
  pos_terminal_id?: number;
  env?: 'simulation' | 'production';
  reporting_ready?: boolean;
  is_active?: boolean;
}

export interface ZatcaDeviceItem {
  id?: number;
  organization_id?: number;
  store_id?: number;
  store_name?: string;
  pos_terminal_id?: number;
  terminal_id?: number;
  terminal_name?: string;
  terminal_code?: string;
  device_serial?: string;
  device_type?: string;
  zatca_env?: 'sandbox' | 'simulation' | 'production' | string;
  environment?: string;
  is_active?: boolean;
  is_revoked?: boolean;
  revoked?: boolean;
  organization_zatca_enabled?: boolean;
  reporting_ready?: boolean;
  csid_expiry?: string;
  credential_expiry?: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: any;
}

export interface ZatcaDevicesResponse {
  statusCode?: number;
  message?: string;
  data?: {
    devices: ZatcaDeviceItem[];
    total: number;
  } | ZatcaDeviceItem[];
  devices?: ZatcaDeviceItem[];
  total?: number;
}

@Injectable({
  providedIn: 'root'
})
export class ZatcaService {
  private apiUrl = environment.baseUrl;
  private readonly cloudApiUrl = (environment.cloudBaseUrl || environment.baseUrl || '').replace(/\/$/, '');

  constructor(
    private http: HttpClient,
    private m2mTokenService: M2mTokenService,
    private deviceConfig: DeviceConfigService,
  ) {}

  async getSetupStatus(organizationId: number, serial?: string): Promise<ZatcaSetupStatus> {
    const token = this.m2mTokenService.getToken();
    if (!token) throw new Error('Organization access token is missing. Select the organization again.');
    const params: Record<string, string> = { organization_id: String(organizationId) };
    if (serial?.trim()) params['device_serial'] = serial.trim();
    const response = await firstValueFrom(this.http.get<{ data: ZatcaSetupStatus }>(
      `${this.cloudApiUrl}/api/zatca/status`,
      { params, headers: { Authorization: `Bearer ${token}` } }
    ));
    if (typeof response?.data?.enabled !== 'boolean') {
      throw new Error('The cloud API did not return the organization ZATCA setting.');
    }
    if (serial?.trim() && (!Number.isInteger(response?.data?.device_id) || Number(response.data.device_id) <= 0)) {
      throw new Error('The API did not return a device registration status. Please retry or contact support.');
    }
    return response.data;
  }

  /**
   * Check if running inside Wails desktop environment
   */
  public isWails(): boolean {
    return !!((window as any).go?.main?.App);
  }

  /**

   * Onboard POS terminal with ZATCA Phase 2 (FATOORA portal)
   */
  async onboard(req: ZatcaOnboardRequest): Promise<{ success: boolean; pending?: boolean; data?: ZatcaDeviceConfig; message?: string }> {
    try {
      const url = `${this.m2mTokenService.localApiUrl}/api/zatca/onboard`;
      const zatcaEnv: 'simulation' = 'simulation';
      // Production onboarding is intentionally disabled for now:
      // const zatcaEnv = req.zatca_env || (req.env === 'sandbox' ? 'simulation' : req.env) || 'simulation';
      const tenantId = this.m2mTokenService.getSelectedTenantId();
      let token = await this.m2mTokenService.ensureLocalToken(tenantId);
      const requestBody = {
        ...(req.organization_id !== undefined ? { organization_id: req.organization_id } : {}),
        ...(req.store_id !== undefined ? { store_id: req.store_id } : {}),
        ...(req.pos_terminal_id !== undefined ? { pos_terminal_id: req.pos_terminal_id } : {}),
        device_serial: req.device_serial,
        device_type: req.device_type || 'pos',
        otp: req.otp?.trim() || '',
        zatca_env: zatcaEnv
      };
      const send = () => firstValueFrom(this.http.post<any>(url, requestBody, {
        headers: { Authorization: `Bearer ${token}`, 'x-tenant-id': tenantId }
      }));
      let response: any;
      try { response = await send(); }
      catch (err: any) {
        if (err?.status !== 401) throw err;
        token = await this.m2mTokenService.ensureLocalToken(tenantId, true);
        response = await send();
      }
      if (this.m2mTokenService.getSelectedTenantId() !== tenantId) {
        throw new Error('The selected tenant changed. Please retry onboarding.');
      }

      const payload = response?.data || response;
      if (payload?.reporting_ready !== true || !Number.isInteger(payload?.id) || payload.id <= 0) {
        throw new Error('Onboarding has not confirmed that reporting credentials are ready. Please retry onboarding.');
      }
      const deviceConfig: ZatcaDeviceConfig = {
        id: payload.id,

        device_serial: req.device_serial,
        device_type: req.device_type || 'pos',
        compliance_csid: payload?.compliance_csid,
        production_csid: payload?.production_csid,
        csid_expiry: payload?.csid_expiry,
        zatca_env: zatcaEnv,
        is_active: true,
        onboarded: true,
        last_onboarded_at: new Date().toISOString()
      };

      this.saveSettings(deviceConfig);
      return { success: true, data: deviceConfig, message: response?.message || 'Device onboarded successfully' };
    } catch (err: any) {

      console.warn('ZATCA onboarding request failed:', err);
      const progress = err?.error?.data;
      const pending = Number(progress?.device_id || progress?.id) > 0 &&
        progress?.reporting_ready === false && !!progress?.completion_endpoint;
      if (pending) localStorage.removeItem('zatca_settings');
      return {
        success: false,
        pending,
        message: pending
          ? 'Device registration is saved, but onboarding is incomplete. Select Resume onboarding to retry the remaining steps. No new OTP is needed. ' + (err?.error?.message || '')
          : err?.error?.message || err?.message || 'ZATCA onboarding failed. Please verify OTP and network.'

      };
    }
  }

  /**
   * Fetch current ZATCA status and feature toggle from server
   */
  async getStatus(): Promise<{ enabled: boolean; env: string; vat_id?: string; base_url?: string } | null> {
    try {
      const url = `${this.apiUrl}/api/zatca/status`;
      const response: any = await firstValueFrom(

        this.http.get<any>(url)

      );
      return response?.data || response;
    } catch (err) {
      console.warn('Failed to fetch ZATCA status from server:', err);
      return { enabled: true, env: 'sandbox', vat_id: '300000000000003' };
    }
  }

  /**
   * Read saved ZATCA device config from local storage
   */
  getSettings(): ZatcaDeviceConfig | null {
    try {
      const raw = localStorage.getItem('zatca_settings');
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  /**
   * Save ZATCA device config to local storage
   */
  saveSettings(cfg: ZatcaDeviceConfig): void {
    localStorage.setItem('zatca_settings', JSON.stringify(cfg));
    void this.deviceConfig.save();
  }

  /**
   * Check if ZATCA is already onboarded on this hardware
   */
  isConfigured(): boolean {
    const cfg = this.getSettings();
    return !!(cfg && cfg.onboarded && cfg.is_active);
  }

  /**
   * Fetch paginated saved ZATCA documents (GET /api/zatca/documents)
   */
  async getDocuments(query?: ZatcaDocumentsQuery): Promise<ZatcaDocumentsResponse> {
    const url = `${this.apiUrl}/api/zatca/documents`;
    let params = new HttpParams();
    if (query?.page) {
      params = params.set('page', query.page.toString());
    }
    if (query?.limit) {
      params = params.set('limit', query.limit.toString());
    }
    if (query?.store_id !== undefined && query?.store_id !== null) {
      params = params.set('store_id', query.store_id.toString());
    }
    if (query?.pos_terminal_id !== undefined && query?.pos_terminal_id !== null) {
      params = params.set('pos_terminal_id', query.pos_terminal_id.toString());
    }

    return firstValueFrom(
      this.http.get<ZatcaDocumentsResponse>(url, {
        headers: this.getHeaders(),
        params,
      })
    );
  }

  /**
   * Re-submit an existing sales order ZATCA document (POST /api/zatca/orders/{id}/submit)
   */
  async submitSalesOrderDocument(orderId: string): Promise<void> {
    const url = `${this.apiUrl}/api/zatca/orders/${encodeURIComponent(orderId)}/submit`;
    await firstValueFrom(this.http.post(url, null, { headers: this.getHeaders() }));
  }

  /**
   * Re-submit a legacy POS transaction ZATCA document (POST /api/zatca/transactions/{id}/submit)
   */
  async submitPosTransactionDocument(transactionId: string): Promise<void> {
    const url = `${this.apiUrl}/api/zatca/transactions/${encodeURIComponent(transactionId)}/submit`;
    await firstValueFrom(this.http.post(url, null, { headers: this.getHeaders() }));
  }

  /**
   * Fetch registered ZATCA devices by store and optional terminal (GET /api/zatca/devices)
   */
  async getDevices(storeId: number, posTerminalId?: number): Promise<ZatcaDeviceItem[]> {
    const url = `${this.apiUrl}/api/zatca/devices`;
    let params = new HttpParams().set('store_id', storeId.toString());
    if (posTerminalId !== undefined && posTerminalId !== null) {
      params = params.set('pos_terminal_id', posTerminalId.toString());
    }

    try {
      const res = await firstValueFrom(
        this.http.get<any>(url, {
          headers: this.getHeaders(),
          params,
        })
      );

      if (res && res.data && Array.isArray(res.data.devices)) {
        return res.data.devices;
      }
      if (res && Array.isArray(res.data)) {
        return res.data;
      }
      if (res && Array.isArray(res.devices)) {
        return res.devices;
      }
      if (Array.isArray(res)) {
        return res;
      }
      return [];
    } catch (err) {
      console.error(`Error loading ZATCA devices for store ${storeId}:`, err);
      return [];
    }
  }

  private getHeaders(): HttpHeaders {
    const tenantId = localStorage.getItem('tenantId') || '';
    const token = localStorage.getItem('token') || localStorage.getItem('authToken') || '';

    return new HttpHeaders({
      'Content-Type': 'application/json',
      'x-tenant-id': tenantId,
      Authorization: `Bearer ${token}`,
    });
  }
}
