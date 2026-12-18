import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { catchError, map, Observable, of } from 'rxjs';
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
  private readonly baseUrl =
    !environment.production &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    window.location.port !== '9876'
      ? ''
      : environment.baseUrl;
  private readonly url = `${this.baseUrl}/api/approvals`;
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

  getUserName(id: number): Observable<string> {
    return this.http
      .get<unknown>(`${this.baseUrl}/api/users/${id}`)
      .pipe(
        map((response) => {
          const body = response as any;
          const user = body?.data?.user ?? body?.data ?? body?.user ?? body;
          const fullName = [user?.first_name, user?.last_name]
            .filter(Boolean)
            .join(' ')
            .trim();
          return fullName || user?.name || user?.username || `User #${id}`;
        }),
        catchError(() => of(`User #${id}`)),
      );
  }
}
