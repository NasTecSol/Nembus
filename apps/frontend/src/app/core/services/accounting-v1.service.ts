import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from './chart-of-accounts.service';

export interface JournalLineInput {
  account_id: number;
  cost_center_id?: number | null;
  debit: number;
  credit: number;
  memo?: string;
}

export interface CreateJournalEntryInput {
  entry_number?: string;
  posting_date?: string;
  reference_type?: string;
  reference_id?: string;
  memo?: string;
  lines: JournalLineInput[];
}

export interface JournalLineOutput {
  id: number;
  journal_id: number;
  account_id: number;
  account_code: string;
  account_name: string;
  account_type: string;
  cost_center_id?: number | null;
  debit: number;
  credit: number;
  memo: string;
}

export interface JournalEntryOutput {
  id: number;
  organization_id: number;
  entry_number: string;
  posting_date: string;
  reference_type: string;
  reference_id: string;
  memo: string;
  created_at: string;
  total_debit: number;
  total_credit: number;
  lines: JournalLineOutput[];
}

export interface ShiftCloseJournalInput {
  shift_id: string;
  store_id?: number | null;
  posting_date?: string;
  cash_total: number;
  card_total: number;
  net_sales: number;
  vat_total: number;
  memo?: string;
}

export interface TrialBalanceRow {
  account_id: number;
  account_code: string;
  account_name: string;
  account_type: string;
  parent_account_id?: number | null;
  is_active: boolean;
  total_debit: number;
  total_credit: number;
  net_balance: number;
}

export interface TrialBalanceOutput {
  organization_id: number;
  date_from: string;
  date_to: string;
  rows: TrialBalanceRow[];
  grand_total_debit: number;
  grand_total_credit: number;
  is_balanced: boolean;
}

export interface CostCenterOutput {
  id: number;
  organization_id: number;
  code: string;
  name: string;
  dimension: string;
  is_active: boolean;
}

@Injectable({ providedIn: 'root' })
export class AccountingV1Service {
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? ''
      : environment.baseUrl;

  constructor(private http: HttpClient) {}

  listJournalEntries(orgId: number, params?: { reference_type?: string; date_from?: string; date_to?: string; limit?: number; offset?: number }): Observable<ApiResponse<JournalEntryOutput[]>> {
    let params_ = new HttpParams();
    if (params) {
      if (params.reference_type) params_ = params_.set('reference_type', params.reference_type);
      if (params.date_from) params_ = params_.set('date_from', params.date_from);
      if (params.date_to) params_ = params_.set('date_to', params.date_to);
      if (params.limit !== undefined) params_ = params_.set('limit', params.limit.toString());
      if (params.offset !== undefined) params_ = params_.set('offset', params.offset.toString());
    }
    return this.http.get<ApiResponse<JournalEntryOutput[]>>(
      `${this.baseUrl}/api/organizations/${orgId}/journal-entries`,
      { params: params_ }
    );
  }

  getJournalEntry(orgId: number, entryId: number): Observable<ApiResponse<JournalEntryOutput>> {
    return this.http.get<ApiResponse<JournalEntryOutput>>(
      `${this.baseUrl}/api/organizations/${orgId}/journal-entries/${entryId}`
    );
  }

  createJournalEntry(orgId: number, payload: CreateJournalEntryInput): Observable<ApiResponse<JournalEntryOutput>> {
    return this.http.post<ApiResponse<JournalEntryOutput>>(
      `${this.baseUrl}/api/organizations/${orgId}/journal-entries`,
      payload
    );
  }

  postShiftCloseJournal(orgId: number, payload: ShiftCloseJournalInput): Observable<ApiResponse<JournalEntryOutput>> {
    return this.http.post<ApiResponse<JournalEntryOutput>>(
      `${this.baseUrl}/api/organizations/${orgId}/journal-entries/from-shift-close`,
      payload
    );
  }

  getTrialBalance(orgId: number, params?: { date_from?: string; date_to?: string }): Observable<ApiResponse<TrialBalanceOutput>> {
    let params_ = new HttpParams();
    if (params) {
      if (params.date_from) params_ = params_.set('date_from', params.date_from);
      if (params.date_to) params_ = params_.set('date_to', params.date_to);
    }
    return this.http.get<ApiResponse<TrialBalanceOutput>>(
      `${this.baseUrl}/api/organizations/${orgId}/accounting/trial-balance`,
      { params: params_ }
    );
  }

  listCostCenters(orgId: number, isActive?: boolean): Observable<ApiResponse<CostCenterOutput[]>> {
    let params_ = new HttpParams();
    if (isActive !== undefined) {
      params_ = params_.set('is_active', String(isActive));
    }
    return this.http.get<ApiResponse<CostCenterOutput[]>>(
      `${this.baseUrl}/api/organizations/${orgId}/cost-centers`,
      { params: params_ }
    );
  }

  createCostCenter(orgId: number, payload: { code: string; name: string; dimension?: string }): Observable<ApiResponse<CostCenterOutput>> {
    return this.http.post<ApiResponse<CostCenterOutput>>(
      `${this.baseUrl}/api/organizations/${orgId}/cost-centers`,
      payload
    );
  }

  updateCostCenter(orgId: number, costCenterId: number, payload: { name?: string; dimension?: string; is_active?: boolean }): Observable<ApiResponse<CostCenterOutput>> {
    return this.http.patch<ApiResponse<CostCenterOutput>>(
      `${this.baseUrl}/api/organizations/${orgId}/cost-centers/${costCenterId}`,
      payload
    );
  }
}
