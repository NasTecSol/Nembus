import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface ZatcaDocument {
  id: number;
  icv?: number;
  zatca_uuid?: string;
  entity_type?: string;
  entity_id?: number | string;
  store_id?: number;
  pos_terminal_id?: number;
  signed_xml?: string;
  xml_hash?: string;
  pih?: string;
  qr_code_base64?: string;
  zatca_response?: string | Record<string, unknown>;
  zatca_status?: { valid?: boolean; zatca_doc_status?: string };
  submitted_at?: string;
  cleared_at?: string;
  created_at?: string;
  updated_at?: string;
}

export interface ZatcaDocumentPage {
  documents: ZatcaDocument[];
  page: number;
  limit: number;
  total: number;
  total_pages: number;
  has_next_page: boolean;
}

@Injectable({ providedIn: 'root' })
export class ZatcaDocumentsService {
  private readonly apiUrl = environment.baseUrl;

  constructor(private http: HttpClient) {}

  async getDocuments(page: number, limit: number): Promise<ZatcaDocumentPage> {
    const token = localStorage.getItem('token');
    const tenantId = localStorage.getItem('last_cloned_tenant') || localStorage.getItem('tenantId');
    const storeId = Number(localStorage.getItem('store_id'));
    const terminalId = Number(localStorage.getItem('terminal_id'));
    if (!token) throw new Error('Your POS login token is missing. Sign in again and retry.');
    if (!tenantId) throw new Error('The active organization is missing. Select your organization and retry.');
    if (!Number.isInteger(storeId) || storeId <= 0) throw new Error('No store is assigned to this POS session.');
    if (!Number.isInteger(terminalId) || terminalId <= 0) throw new Error('No terminal is assigned to this POS session.');

    const params = new HttpParams()
      .set('page', String(Math.max(1, page)))
      .set('limit', String(Math.max(1, Math.min(50, limit))))
      .set('store_id', String(storeId))
      .set('pos_terminal_id', String(terminalId));
    const response = await firstValueFrom(this.http.get<any>(`${this.apiUrl}/api/zatca/documents`, {
      params,
      headers: {
        Authorization: `Bearer ${token}`,
        'x-tenant-id': tenantId,
      },
    }));
    const payload = response?.data ?? response;
    const docs = Array.isArray(payload?.documents) ? payload.documents : Array.isArray(payload) ? payload : [];
    return {
      documents: docs,
      page: Number(payload?.page) || page,
      limit: Number(payload?.limit) || limit,
      total: Number(payload?.total) || 0,
      total_pages: Number(payload?.total_pages) || 1,
      has_next_page: Boolean(payload?.has_next_page),
    };
  }
}
