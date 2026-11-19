import { TranslateService } from '@ngx-translate/core';
import { registerLocaleData } from '@angular/common';
import arabicLocale from '@angular/common/locales/ar';
import {
  ApprovalTranslatePipe,
  approvalTranslationKey,
} from './approval-translate.pipe';
import { Component, DestroyRef, inject, Input, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, forkJoin, map, Observable, of, switchMap } from 'rxjs';
import {
  ApprovalRequestService,
  ApiApprovalRequest,
} from '../../../../core/services/approval-request.service';
import { AuthService } from '../../../../core/services/auth.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  ApprovalPreviewService,
  ApprovalRequest,
  ApprovalView,
  RequestStatus,
} from './approval-preview.service';

registerLocaleData(arabicLocale);

function toUtcIso(value: string | null | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed) return '';
  const iso = trimmed.replace(' ', 'T');
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}Z`;
}

@Component({
  selector: 'app-approval-workspace',
  standalone: true,
  imports: [ApprovalTranslatePipe, CommonModule, FormsModule, RouterLink],
  templateUrl: './approval-workspace.component.html',
  styleUrl: './approval-workspace.component.scss',
})
export class ApprovalWorkspaceComponent implements OnInit {
  private readonly api = inject(ApprovalRequestService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly userNames = new Map<number, string>();
  liveRequests: ApprovalRequest[] = [];
  usingFallback = false;
  loading = false;
  saving = false;
  loadError = '';
  @Input() view: ApprovalView = 'pending';
  search = '';
  domainFilter = '';
  statusFilter = '';
  executionFilter = '';
  selected: ApprovalRequest | null = null;
  note = '';
  error = '';
  notice = '';
  noticeParams: Record<string, string> = {};
  readonly statuses: RequestStatus[] = [
    'pending',
    'approved',
    'rejected',
    'cancelled',
  ];
  constructor(
    public readonly preview: ApprovalPreviewService,
    private readonly translate: TranslateService,
  ) {}
  ngOnInit(): void {
    this.loadRequests();
  }
  get isPreview(): boolean {
    return this.usingFallback;
  }
  get currentUser(): string {
    if (this.isPreview) return this.preview.currentUser;
    const user = this.auth.getDecodedToken();
    return (
      user?.name || user?.full_name || user?.username || user?.email || '—'
    );
  }
  get domains(): string[] {
    return [...new Set(this.entries.map((request) => request.domain))];
  }
  private readonly allDomains: { domain: string; label?: string; icon: string }[] = [
    { domain: 'catalog', label: 'APPROVALS.CATALOG', icon: 'fa-tags' },
    { domain: 'sap_invoice', label: 'APPROVALS.SAP_INVOICE', icon: 'fa-file-invoice' },
    { domain: 'Transfer Requests', icon: 'fa-exchange-alt' },
    { domain: 'Purchase Orders', icon: 'fa-shopping-cart' },
    { domain: 'Goods Receipts', icon: 'fa-box-open' },
    { domain: 'Price Changes', icon: 'fa-tags' },
    { domain: 'Oversell Invoices', icon: 'fa-file-invoice' },
  ];
  get domainCards(): { domain: string; label: string; count: number; icon: string }[] {
    const counts = new Map<string, number>(
      this.allDomains.map((item) => [item.domain, 0]),
    );
    for (const row of this.entries) {
      counts.set(row.domain, (counts.get(row.domain) ?? 0) + 1);
    }
    const meta = new Map(this.allDomains.map((item) => [item.domain, item]));
    return [...counts.entries()].map(([domain, count]) => ({
      domain,
      label: meta.get(domain)?.label ?? domain,
      count,
      icon: meta.get(domain)?.icon ?? 'fa-layer-group',
    }));
  }
  selectDomain(domain: string): void {
    this.domainFilter = this.domainFilter === domain ? '' : domain;
  }
  selectMetric(status?: RequestStatus): void {
    if (!status) {
      this.domainFilter = '';
      this.statusFilter = '';
      return;
    }
    this.statusFilter = this.statusFilter === status ? '' : status;
  }
  isMetricActive(status?: RequestStatus): boolean {
    return status
      ? this.statusFilter === status
      : !this.domainFilter && !this.statusFilter;
  }
  isOwnRequest(request: ApprovalRequest): boolean {
    if (!request.apiId) return request.requester === this.preview.currentUser;
    const user = this.auth.getDecodedToken();
    const id = user?.user_id ?? user?.id ?? user?.sub;
    return id != null && String(id) === String(request.requesterId);
  }
  loadRequests(): void {
    if (this.loading || this.saving) return;
    this.loading = true;
    this.loadError = '';
    this.usingFallback = false;
    this.liveRequests = [];
    this.api
      .list()
      .pipe(
        switchMap((rows) =>
          this.resolveUserNames(rows).pipe(map(() => rows)),
        ),
        takeUntilDestroyed(this.destroyRef),
        finalize(() => (this.loading = false)),
      )
      .subscribe({
        next: (rows) => {
          this.usingFallback = rows.length === 0;
          this.liveRequests = rows.map((row) => this.mapRequest(row));
        },
        error: (error) =>
          (this.loadError =
            error?.error?.message || error?.message || 'APPROVALS.LOAD_FAILED'),
      });
  }
  private mapRequest(row: ApiApprovalRequest): ApprovalRequest {
    const domains: Record<string, string> = {
      goods_receipt_note: 'Goods Receipts',
      goods_receipt_notes: 'Goods Receipts',
      purchase_order: 'Purchase Orders',
      purchase_orders: 'Purchase Orders',
      transfer_request: 'Transfer Requests',
      price_change: 'Price Changes',
      oversell_invoice: 'Oversell Invoices',
    };
    const display = (value: unknown): string =>
      value == null
        ? '—'
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value);
    return {
      apiId: row.id,
      requesterId: row.requested_by,
      reviewerId: row.reviewed_by ?? undefined,
      id: String(row.id),
      title: row.summary || `${row.action} ${row.entity_type}`,
      domain: domains[row.domain] || row.domain,
      reference: `${row.entity_type} #${row.entity_id}`,
      requester:
        this.userNames.get(row.requested_by) ?? `User #${row.requested_by}`,
      location: display(row.metadata?.['location']),
      submitted: toUtcIso(row.created_at),
      priority: row.metadata?.['priority'] === 'High' ? 'High' : 'Normal',
      status: row.status,
      execution: 'not_applied',
      policy: '—',
      reviewerRole: row.required_permission || '—',
      reason: row.submission_notes || '—',
      changes: Object.entries(row.payload || {}).map(([label, value]) => ({
        label,
        current: '—',
        proposed: display(value),
      })),
      reviewer:
        row.reviewed_by == null
          ? undefined
          : (this.userNames.get(row.reviewed_by) ?? `User #${row.reviewed_by}`),
      decided: row.reviewed_at ? toUtcIso(row.reviewed_at) : undefined,
      decisionNote: row.decision_notes || undefined,
    };
  }
  private resolveUserNames(rows: ApiApprovalRequest[]): Observable<void> {
    const ids = [
      ...new Set(
        rows
          .flatMap((row) => [row.requested_by, row.reviewed_by])
          .filter(
            (id): id is number =>
              typeof id === 'number' && !this.userNames.has(id),
          ),
      ),
    ];
    if (!ids.length) return of(undefined);
    return forkJoin(
      ids.map((id) =>
        this.api.getUserName(id).pipe(map((name) => [id, name] as const)),
      ),
    ).pipe(
      map((entries) => {
        for (const [id, name] of entries) this.userNames.set(id, name);
      }),
    );
  }
  get locale(): string {
    return this.translate.currentLang?.startsWith('ar') ? 'ar' : 'en';
  }
  private localized(value: string): string {
    return this.translate.instant(approvalTranslationKey(value));
  }
  get title(): string {
    return this.view === 'pending'
      ? 'Pending Approval'
      : this.view === 'requests'
        ? 'My Requests'
        : 'Approval History';
  }
  get subtitle(): string {
    return this.view === 'pending'
      ? 'Review proposed changes before they reach your live operations.'
      : this.view === 'requests'
        ? 'Track your proposals, reviewer feedback, and application status.'
        : 'Explore past decisions and the outcome of approved changes.';
  }
  get entries(): ApprovalRequest[] {
    return (this.isPreview ? this.preview.requests : this.liveRequests).filter(
      (request) =>
        this.view === 'pending'
          ? request.status === 'pending'
          : this.view === 'requests'
            ? this.isOwnRequest(request)
            : request.status !== 'pending',
    );
  }
  get filteredEntries(): ApprovalRequest[] {
    const query = this.search.trim().toLowerCase();
    return this.entries.filter(
      (request) =>
        (!query ||
          `${request.id} ${this.localized(request.title)} ${request.reference} ${request.title} ${request.requester}`
            .toLowerCase()
            .includes(query)) &&
        (!this.domainFilter || request.domain === this.domainFilter) &&
        (!this.statusFilter || request.status === this.statusFilter) &&
        (!this.executionFilter || request.execution === this.executionFilter),
    );
  }
  get metrics(): {
    label: string;
    value: number;
    caption: string;
    icon: string;
    tone: string;
    status?: RequestStatus;
  }[] {
    const rows = this.entries;
    if (this.view === 'pending')
      return [
        {
          label: 'Awaiting review',
          value: rows.length,
          caption: 'Proposals awaiting a decision',
          icon: 'fa-clock',
          tone: 'blue',
        },
        {
          label: 'APPROVALS.SUBMITTED_TODAY',
          value: rows.filter((row) => this.isToday(row.submitted)).length,
          caption: 'APPROVALS.REQUESTS_CREATED_TODAY',
          icon: 'fa-calendar-day',
          tone: 'amber',
        },
        {
          label: 'Domains represented',
          value: new Set(rows.map((row) => row.domain)).size,
          caption: 'Across inventory, purchasing, and sales',
          icon: 'fa-layer-group',
          tone: 'purple',
        },
      ];
    return [
      {
        label:
          this.view === 'requests' ? 'My proposals' : 'Completed decisions',
        value: rows.length,
        caption:
          this.view === 'requests'
            ? 'Submitted by you'
            : 'Approved, rejected, or withdrawn',
        icon: 'fa-file-alt',
        tone: 'blue',
      },
      {
        label: this.view === 'requests' ? 'Awaiting review' : 'Approved',
        value: rows.filter(
          (row) =>
            row.status === (this.view === 'requests' ? 'pending' : 'approved'),
        ).length,
        caption:
          this.view === 'requests'
            ? 'Waiting for a reviewer'
            : 'Decision recorded by a reviewer',
        icon: 'fa-user-check',
        tone: 'purple',
        status: this.view === 'requests' ? 'pending' : 'approved',
      },
      {
        label: 'Rejected',
        value: rows.filter((row) => row.status === 'rejected').length,
        caption:
          this.view === 'requests'
            ? 'Open a request to read feedback'
            : 'Declined by a reviewer',
        icon: 'fa-exclamation-circle',
        tone: 'amber',
        status: 'rejected',
      },
    ];
  }
  private isToday(iso: string): boolean {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return false;
    const now = new Date();
    return (
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate()
    );
  }
  open(request: ApprovalRequest): void {
    this.selected = request;
    this.note = '';
    this.error = '';
  }
  back(): void {
    if (this.saving) return;
    this.selected = null;
    this.note = '';
    this.error = '';
  }
  decide(decision: 'approved' | 'rejected'): void {
    if (!this.selected || this.saving || this.selected.status !== 'pending')
      return;
    if (this.selected.apiId) {
      const request = this.selected;
      if (this.isOwnRequest(request)) {
        this.error = 'You cannot approve or reject your own request.';
        return;
      }
      if (decision === 'rejected' && !this.note.trim()) {
        this.error = 'Enter a reason before rejecting this request.';
        return;
      }
      this.error = '';
      this.saving = true;
      this.api
        .decide(request.apiId!, decision, this.note)
        .pipe(
          takeUntilDestroyed(this.destroyRef),
          finalize(() => (this.saving = false)),
        )
        .subscribe({
          next: () => {
            request.status = decision;
            this.notice =
              decision === 'approved'
                ? 'APPROVALS.LIVE_APPROVED_NOTICE'
                : 'APPROVALS.LIVE_REJECTED_NOTICE';
            this.noticeParams = { id: request.id };
            this.selected = null;
            this.note = '';
          },
          error: (error) =>
            (this.error =
              error?.error?.message ||
              error?.message ||
              'APPROVALS.DECISION_FAILED'),
        });
      return;
    }
    if (!this.preview.decide(this.selected, decision, this.note)) {
      this.error =
        this.selected.requester === this.preview.currentUser
          ? 'You cannot approve or reject your own request.'
          : 'Enter a reason before rejecting this request.';
      return;
    }
    this.notice =
      decision === 'approved'
        ? 'APPROVALS.APPROVED_NOTICE'
        : 'APPROVALS.REJECTED_NOTICE';
    this.noticeParams = { id: this.selected.id };
    this.back();
  }
  withdraw(): void {
    if (!this.selected) return;
    if (!this.preview.withdraw(this.selected, this.note)) {
      this.error = 'Enter a reason to withdraw your pending request.';
      return;
    }
    this.notice = 'APPROVALS.WITHDRAWN_NOTICE';
    this.noticeParams = { id: this.selected.id };
    this.back();
  }
  clearFilters(): void {
    this.search = '';
    this.domainFilter = '';
    this.statusFilter = '';
    this.executionFilter = '';
  }
}
