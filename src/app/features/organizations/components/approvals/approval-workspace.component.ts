import { TranslateService } from '@ngx-translate/core';
import { registerLocaleData } from '@angular/common';
import arabicLocale from '@angular/common/locales/ar';
import {
  ApprovalTranslatePipe,
  approvalTranslationKey,
} from './approval-translate.pipe';
import { Component, DestroyRef, inject, Input, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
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
    if (this.view === 'pending') this.loadRequests();
  }
  get isPreview(): boolean {
    return this.view !== 'pending' || this.usingFallback;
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
  isOwnRequest(request: ApprovalRequest): boolean {
    if (!request.apiId) return request.requester === this.preview.currentUser;
    const user = this.auth.getDecodedToken();
    const id = user?.user_id ?? user?.id ?? user?.sub;
    return id != null && String(id) === String(request.requesterId);
  }
  loadRequests(): void {
    if (this.loading || this.saving || this.view !== 'pending') return;
    this.loading = true;
    this.loadError = '';
    this.usingFallback = false;
    this.liveRequests = [];
    this.api
      .list()
      .pipe(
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
      id: String(row.id),
      title: row.summary || `${row.action} ${row.entity_type}`,
      domain: domains[row.domain] || row.domain,
      reference: `${row.entity_type} #${row.entity_id}`,
      requester: `User #${row.requested_by}`,
      location: display(row.metadata?.['location']),
      submitted: row.created_at,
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
        row.reviewed_by == null ? undefined : `User #${row.reviewed_by}`,
      decided: row.reviewed_at || undefined,
      decisionNote: row.decision_notes || undefined,
    };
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
            ? request.requester === this.preview.currentUser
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
          label: 'High priority',
          value: rows.filter((row) => row.priority === 'High').length,
          caption: 'Requests marked for urgent review',
          icon: 'fa-exclamation-circle',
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
      },
      {
        label: this.view === 'requests' ? 'Rejected' : 'Application failures',
        value: rows.filter((row) =>
          this.view === 'requests'
            ? row.status === 'rejected'
            : row.execution === 'failed',
        ).length,
        caption:
          this.view === 'requests'
            ? 'Open a request to read feedback'
            : 'Approved changes needing attention',
        icon: 'fa-exclamation-circle',
        tone: 'amber',
      },
    ];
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
