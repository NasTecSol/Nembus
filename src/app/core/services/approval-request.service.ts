import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface ApiApprovalRequest {
  id: number;
  organization_id: number;
  domain: string;
  action: string;
  entity_type: string;
  entity_id: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  requested_by: number;
  required_permission: string;
  summary: string;
  payload: Record<string, unknown> | null;
  submission_notes: string | null;
  decision_notes: string | null;
  reviewed_by: number | null;
  reviewed_at: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

function checkResponse(response: any): void {
  if (response?.success === false || Number(response?.statusCode) >= 400)
    throw new Error(response.message || 'Approval request failed.');
}

@Injectable({ providedIn: 'root' })
export class ApprovalRequestService {
  private readonly url = `${environment.baseUrl}/api/approvals`;
  constructor(private readonly http: HttpClient) {}

  list(): Observable<ApiApprovalRequest[]> {
    return this.http.get<unknown>(this.url).pipe(
      map((response) => {
        checkResponse(response);
        const body = response as any;
        const rows = Array.isArray(body) ? body : body?.data;
        if (rows === null && body?.statusCode === 200) return [];
        if (
          !Array.isArray(rows) ||
          rows.some(
            (row) =>
              !Number.isSafeInteger(row?.id) ||
              row.id <= 0 ||
              !['pending', 'approved', 'rejected', 'cancelled'].includes(
                row.status,
              ),
          )
        )
          throw new Error(
            'GET /api/approvals returned an invalid approval list.',
          );
        return rows as ApiApprovalRequest[];
      }),
    );
  }

  decide(
    id: number,
    decision: 'approved' | 'rejected',
    notes: string,
  ): Observable<unknown> {
    const action = decision === 'approved' ? 'approve' : 'reject';
    return this.http
      .post(`${this.url}/${id}/${action}`, { notes: notes.trim() })
      .pipe(
        map((response) => {
          checkResponse(response);
          return response;
        }),
      );
  }
}
