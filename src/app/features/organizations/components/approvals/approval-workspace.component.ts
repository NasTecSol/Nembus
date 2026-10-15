import { TranslateService } from '@ngx-translate/core';
import { registerLocaleData } from '@angular/common';
import arabicLocale from '@angular/common/locales/ar';
import {
  ApprovalTranslatePipe,
  approvalTranslationKey,
} from './approval-translate.pipe';
import { Component, Input } from '@angular/core';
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
export class ApprovalWorkspaceComponent {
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
    return this.preview.requests.filter((request) =>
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
    this.selected = null;
    this.note = '';
    this.error = '';
  }
  decide(decision: 'approved' | 'rejected'): void {
    if (!this.selected) return;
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
