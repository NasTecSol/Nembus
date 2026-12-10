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
import {
  ApprovalPreviewService,
  ApprovalRequest,
  ApprovalView,
  RequestStatus,
} from './approval-preview.service';
import {
  CatalogPriceLine,
  parseApprovalPayload,
  priceDeltaPercent,
} from './approval-payload.parser';
import { ApprovalReferenceResolverService } from './approval-reference-resolver.service';
import { ToastyService } from '../../../../core/services/toasty.service';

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
  imports: [ApprovalTranslatePipe, CommonModule, FormsModule],
  templateUrl: './approval-workspace.component.html',
  styleUrl: './approval-workspace.component.scss',
})
export class ApprovalWorkspaceComponent implements OnInit {
  private readonly api = inject(ApprovalRequestService);
  private readonly auth = inject(AuthService);
  private readonly referenceResolver = inject(ApprovalReferenceResolverService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly userNames = new Map<number, string>();
  liveRequests: ApprovalRequest[] = [];
  usingFallback = false;
  loading = false;
  saving = false;
  loadError = '';
  @Input() view: ApprovalView = 'pending';
  viewMode: 'grid' | 'list' = 'list';
  search = '';
  domainFilter = '';
  statusFilter = '';
  executionFilter = '';
  selected: ApprovalRequest | null = null;
  note = '';
  error = '';
  notice = '';
  noticeParams: Record<string, string> = {};
  /** Inline reject note for grid cards */
  rejectingCardId: string | null = null;
  cardRejectNote = '';
  readonly informationDomains = new Set(['catalog', 'sap_invoice']);
  readonly statuses: RequestStatus[] = [
    'pending',
    'approved',
    'rejected',
    'cancelled',
  ];
  constructor(
    public readonly preview: ApprovalPreviewService,
    private readonly translate: TranslateService,
    private readonly toasty: ToastyService,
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
  private readonly domainIconMap = new Map(this.allDomains.map(d => [d.domain, d.icon]));
  getDomainIcon(domain: string): string {
    return this.domainIconMap.get(domain) ?? 'fa-layer-group';
  }
  getCatalogDetail(request: ApprovalRequest): string {
    const prices = request.structuredDetail?.catalogPrices;
    if (!prices?.length) return '';
    return prices.map(p => `${p.productName} · ${p.uom}`).join(', ');
  }
  getSapShortageDetail(request: ApprovalRequest): string {
    const items = request.structuredDetail?.sapShortage?.items;
    const wh = request.rawPayload?.['warehouse_code'];
    if (!items?.length) return '';
    return `${items.length} item(s) short · WH ${wh ?? '—'}`;
  }
  getSummaryPrefix(request: ApprovalRequest): string {
    const idx = request.title.indexOf(':');
    return idx > 0 ? request.title.slice(0, idx) : request.title;
  }
  getStatusDotClass(status: string): string {
    const map: Record<string, string> = {
      pending: 'status-pending',
      approved: 'status-approved',
      rejected: 'status-rejected',
      cancelled: 'status-cancelled',
    };
    return map[status] ?? '';
  }
  get domainCardGroups(): {
    title: string;
    hint: string;
    cards: { domain: string; label: string; count: number; icon: string }[];
  }[] {
    const information: typeof this.domainCards = [];
    const operational: typeof this.domainCards = [];
    for (const card of this.domainCards) {
      (this.informationDomains.has(card.domain) ? information : operational).push(
        card,
      );
    }
    return [
      {
        title: 'Operational approvals',
        hint: 'Inventory, purchasing, and transfers that change live stock.',
        cards: operational,
      },
      {
        title: 'Catalog & billing information',
        hint: 'Product master and SAP postings — review data before applying.',
        cards: information,
      },
    ];
  }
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
        switchMap((rows: ApiApprovalRequest[]) =>
          this.resolveUserNames(rows).pipe(map(() => rows)),
        ),
        switchMap((rows: ApiApprovalRequest[]) => {
          this.usingFallback = rows.length === 0;
          const mapped = rows.map((row) => this.mapRequest(row));
          if (!rows.length) return of(mapped);
          return this.referenceResolver.enrichRequests(mapped).pipe(
            map((requests: ApprovalRequest[]) => {
              for (const request of requests) {
                this.syncChangesFromStructured(request);
              }
              return requests;
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
        finalize(() => (this.loading = false)),
      )
      .subscribe({
        next: (mapped) => {
          this.liveRequests = mapped;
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
      catalog: 'catalog',
      sap_invoice: 'sap_invoice',
    };
    const payload = row.payload ?? null;
    const domainKey = domains[row.domain] || row.domain;
    const structuredDetail = parseApprovalPayload(domainKey, payload);
    const display = (value: unknown): string =>
      value == null
        ? '—'
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value);
    const txn = payload?.['transaction_number'];
    const warehouse = payload?.['warehouse_code'];
    const locationFromPayload =
      warehouse != null
        ? `Warehouse ${warehouse}`
        : payload?.['location'] != null
          ? String(payload['location'])
          : '';
    return {
      apiId: row.id,
      requesterId: row.requested_by,
      reviewerId: row.reviewed_by ?? undefined,
      id: String(row.id),
      title: row.summary || `${row.action} ${row.entity_type}`,
      domain: domainKey,
      reference: txn
        ? String(txn)
        : `${row.entity_type} #${row.entity_id}`,
      requester:
        this.userNames.get(row.requested_by) ?? `User #${row.requested_by}`,
      location:
        locationFromPayload ||
        display(row.metadata?.['location']) ||
        (warehouse != null ? `Warehouse ${warehouse}` : '—'),
      submitted: toUtcIso(row.created_at),
      priority: row.metadata?.['priority'] === 'High' ? 'High' : 'Normal',
      status: row.status,
      execution: 'not_applied',
      policy: '—',
      reviewerRole: row.required_permission || '—',
      reason:
        row.submission_notes ||
        (payload?.['reason'] != null ? String(payload['reason']) : '—'),
      structuredDetail,
      rawPayload: payload,
      changes: this.buildFallbackChanges(structuredDetail, payload, display),
      reviewer:
        row.reviewed_by == null
          ? undefined
          : (this.userNames.get(row.reviewed_by) ??
            `User #${row.reviewed_by}`),
      decided: row.reviewed_at ? toUtcIso(row.reviewed_at) : undefined,
      decisionNote: row.decision_notes || undefined,
      action: row.action,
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
      map((entries: readonly (readonly [number, string])[]) => {
        for (const [id, name] of entries) {
          this.userNames.set(id, name);
        }
      }),
    );
  }
  get locale(): string {
    return this.translate.currentLang?.startsWith('ar') ? 'ar' : 'en';
  }
  private localized(value: string): string {
    return this.translate.instant(approvalTranslationKey(value));
  }
  private responseMessage(response: any, fallback: string): string {
    const message =
      response?.error?.message ??
      response?.error?.data?.message ??
      response?.message ??
      response?.data?.message;
    return typeof message === 'string' && message.trim()
      ? message.trim()
      : this.translate.instant(fallback);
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
    const source = this.isPreview
      ? this.preview.requests.map((r) => this.enrichPreviewRequest(r))
      : this.liveRequests;
    return source.filter(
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
          status: undefined,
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
    this.note = '';
    this.error = '';
    const prepared = this.enrichPreviewRequest(request);
    this.selected = prepared;
    if (prepared.apiId && !this.isPreview) {
      this.referenceResolver
        .enrichRequests([prepared])
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((enriched) => {
          const resolved = enriched[0];
          this.syncChangesFromStructured(resolved);
          this.patchLiveRequest(resolved);
        });
      return;
    }
  }

  private patchLiveRequest(request: ApprovalRequest): void {
    const idx = this.liveRequests.findIndex(
      (r) => r.id === request.id || r.apiId === request.apiId,
    );
    if (idx < 0) return;
    this.liveRequests[idx] = { ...request };
    this.liveRequests = [...this.liveRequests];
  }

  private syncChangesFromStructured(request: ApprovalRequest): void {
    if (!request.structuredDetail) return;
    const display = (value: unknown): string =>
      value == null
        ? '—'
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value);
    request.changes = this.buildFallbackChanges(
      request.structuredDetail,
      request.rawPayload ?? null,
      display,
    );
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
          next: (response) => {
            request.status = decision;
            this.patchLiveRequest(request);
            this.toasty.success(
              this.responseMessage(
                response,
                decision === 'approved'
                  ? 'APPROVALS.LIVE_APPROVED_NOTICE'
                  : 'APPROVALS.LIVE_REJECTED_NOTICE',
              ),
            );
            this.selected = null;
            this.note = '';
          },
          error: (error) => {
            const message = this.responseMessage(
              error,
              error?.message || 'APPROVALS.DECISION_FAILED',
            );
            this.error = message;
            this.toasty.error(message);
          },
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

  isInformationDomain(domain: string): boolean {
    return this.informationDomains.has(domain);
  }

  cardLayout(request: ApprovalRequest): 'catalog' | 'sap' | 'transfer' | 'generic' {
    if (request.domain === 'catalog' || request.domain === 'Price Changes') {
      return 'catalog';
    }
    if (request.domain === 'sap_invoice' || request.domain === 'Oversell Invoices') {
      return 'sap';
    }
    if (request.domain === 'Transfer Requests') {
      return 'transfer';
    }
    return 'generic';
  }

  catalogDetails(request: ApprovalRequest): {
    sku: string;
    product: string;
    fromPrice: string;
    toPrice: string;
    delta: string;
    uom: string;
    direction: 'up' | 'down' | 'flat';
  } {
    const line = request.structuredDetail?.catalogPrices?.[0];
    if (line) {
      const pct = priceDeltaPercent(line.oldPrice, line.newPrice);
      return {
        sku: line.sku ?? request.reference,
        product: line.productName,
        fromPrice: this.formatAmount(line.oldPrice),
        toPrice: this.formatAmount(line.newPrice),
        delta: pct == null ? '' : `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`,
        uom: line.uom,
        direction: this.priceDirection(line),
      };
    }
    const skuChange = request.changes.find((c) => /sku|product/i.test(c.label));
    const priceChange = request.changes.find((c) => /price|selling/i.test(c.label));
    const titleSku = request.title.match(/SKU\s+(\S+)/i);
    const priceMatch =
      `${priceChange?.current ?? ''} ${priceChange?.proposed ?? ''} ${request.title}`.match(
        /(\d+(?:\.\d+)?)\s*(?:SAR)?[^0-9]{0,12}(?:to|→)\s*(\d+(?:\.\d+)?)/i,
      );
    const pctMatch = `${priceChange?.proposed ?? ''} ${request.title}`.match(
      /\+?(-?\d+(?:\.\d+)?)\s*%/,
    );
    return {
      sku: (skuChange?.current || titleSku?.[1] || request.reference).toString(),
      product: (skuChange?.proposed || request.title).toString(),
      fromPrice: priceMatch?.[1] ?? priceChange?.current ?? '—',
      toPrice: priceMatch?.[2] ?? priceChange?.proposed ?? '—',
      delta: pctMatch ? `${Number(pctMatch[1]) > 0 ? '+' : ''}${pctMatch[1]}%` : '',
      uom: '—',
      direction: 'flat',
    };
  }

  priceDirection(line: CatalogPriceLine): 'up' | 'down' | 'flat' {
    if (line.oldPrice == null || line.newPrice == null) return 'flat';
    if (line.newPrice > line.oldPrice) return 'up';
    if (line.newPrice < line.oldPrice) return 'down';
    return 'flat';
  }

  formatAmount(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) return '—';
    return value.toLocaleString(this.locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 6,
    });
  }

  priceDeltaLabel(line: CatalogPriceLine): string {
    const pct = priceDeltaPercent(line.oldPrice, line.newPrice);
    if (pct == null) return '';
    const sign = pct > 0 ? '+' : '';
    return `${sign}${pct.toFixed(1)}%`;
  }

  private enrichPreviewRequest(request: ApprovalRequest): ApprovalRequest {
    if (request.structuredDetail) return request;
    const payload = request.rawPayload;
    if (!payload) return request;
    const structuredDetail = parseApprovalPayload(request.domain, payload);
  const display = (value: unknown): string =>
      value == null
        ? '—'
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value);
    return {
      ...request,
      structuredDetail,
      changes: request.changes.length
        ? request.changes
        : this.buildFallbackChanges(structuredDetail, payload, display),
    };
  }

  private buildFallbackChanges(
    structured: ReturnType<typeof parseApprovalPayload>,
    payload: Record<string, unknown> | null,
    display: (value: unknown) => string,
  ): { label: string; current: string; proposed: string }[] {
    if (structured.kind === 'catalog_prices' && structured.catalogPrices.length) {
      return structured.catalogPrices.map((line) => ({
        label: line.productName,
        current: this.formatAmount(line.oldPrice),
        proposed: `${this.formatAmount(line.newPrice)} · ${line.uom}`,
      }));
    }
    if (structured.kind === 'sap_shortage' && structured.sapShortage?.items.length) {
      return structured.sapShortage.items.map((item) => ({
        label: item.productName,
        current: `On hand: ${item.sapOnHand} ${item.uom}`,
        proposed: `Required: ${item.quantity} ${item.uom}`,
      }));
    }
    if (structured.contextFields.length) {
      return structured.contextFields.map((f) => ({
        label: f.label,
        current: '—',
        proposed: f.value,
      }));
    }
    return Object.entries(payload || {})
      .filter(
        ([key, value]) =>
          !Array.isArray(value) && key !== 'uom_id' && key !== 'product_id',
      )
      .map(([label, value]) => ({
        label,
        current: '—',
        proposed: display(value),
      }));
  }

  transferDetails(request: ApprovalRequest): {
    route: string;
    item: string;
    quantity: string;
  } {
    const qty = request.changes.find((c) =>
      /qty|quantity|units|transfer/i.test(c.label + c.proposed),
    );
    const item = request.changes[0];
    return {
      route: request.location || '—',
      item: item?.label ?? request.title,
      quantity: qty?.proposed ?? item?.proposed ?? '—',
    };
  }

  cardHighlights(request: ApprovalRequest): { label: string; value: string }[] {
    if (this.cardLayout(request) === 'catalog') {
      const c = this.catalogDetails(request);
      return [
        { label: 'SKU', value: c.sku },
        { label: 'Requested by', value: request.requester },
      ];
    }
    if (this.cardLayout(request) === 'transfer') {
      const t = this.transferDetails(request);
      return [
        { label: 'Route', value: t.route },
        { label: 'Quantity', value: t.quantity },
      ];
    }
    return [
      { label: 'Reference', value: request.reference },
      { label: 'Location', value: request.location || '—' },
    ];
  }

  approveFromCard(request: ApprovalRequest, event?: Event): void {
    event?.stopPropagation();
    this.rejectingCardId = null;
    this.cardRejectNote = '';
    this.selected = request;
    this.note = '';
    this.error = '';
    this.decide('approved');
  }

  startRejectFromCard(request: ApprovalRequest, event?: Event): void {
    event?.stopPropagation();
    this.rejectingCardId = request.id;
    this.cardRejectNote = '';
    this.error = '';
  }

  cancelCardReject(event?: Event): void {
    event?.stopPropagation();
    this.rejectingCardId = null;
    this.cardRejectNote = '';
  }

  confirmRejectFromCard(request: ApprovalRequest, event?: Event): void {
    event?.stopPropagation();
    this.selected = request;
    this.note = this.cardRejectNote;
    this.error = '';
    this.decide('rejected');
    this.rejectingCardId = null;
    this.cardRejectNote = '';
  }
}
