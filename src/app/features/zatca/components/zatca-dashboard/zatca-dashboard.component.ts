import { CommonModule } from '@angular/common';
import {
  Component,
  computed,
  ElementRef,
  inject,
  isDevMode,
  NgZone,
  OnDestroy,
  OnInit,
  signal,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ComplianceChartComponent } from '../../dashboard/compliance-chart.component';
import { ComplianceKpiComponent } from '../../dashboard/compliance-kpi.component';
import { ZatcaDashboardService } from '../../dashboard/zatca-dashboard.service';
import { DocumentsLoadProgress } from '../../dashboard/zatca-dashboard.documents';
import {
  aggregateDashboard,
  dateBoundaries,
  deadlineLabel,
  filterWorklist,
  saudiDate,
} from '../../dashboard/zatca-dashboard.aggregate';
import {
  ComplianceSnapshot,
  DashboardFilters,
  DeadlineBucket,
  InvoiceRow,
  WorklistFilter,
} from '../../dashboard/zatca-dashboard.models';

@Component({
  selector: 'app-zatca-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ComplianceChartComponent,
    ComplianceKpiComponent,
  ],
  templateUrl: './zatca-dashboard.component.html',
  styleUrl: './zatca-dashboard.component.scss',
})
export class ZatcaDashboardComponent implements OnInit, OnDestroy {
  private readonly service = inject(ZatcaDashboardService);
  private readonly zone = inject(NgZone);
  @ViewChild('invoiceDialog') invoiceDialog?: ElementRef<HTMLDialogElement>;
  @ViewChild('worklist') worklist?: ElementRef<HTMLElement>;
  readonly development = isDevMode();
  readonly loading = signal(true);
  readonly error = signal('');
  readonly loadProgress = signal<DocumentsLoadProgress | null>(null);
  readonly preview = signal(false);
  readonly now = signal(Date.now());
  readonly snapshot = signal<ComplianceSnapshot | null>(null);
  readonly refreshedAt = signal<number | null>(null);
  readonly dark = signal(false);
  readonly filters = signal<DashboardFilters>({
    from: `${saudiDate(Date.now()).slice(0, 7)}-01`,
    to: saudiDate(Date.now()),
    branchId: '',
    invoiceType: 'ALL',
  });
  draftFrom = this.filters().from;
  draftTo = this.filters().to;
  readonly filterError = signal('');
  readonly selectedFilter = signal<WorklistFilter | null>(null);
  readonly worklistPage = signal(1);
  readonly selectedInvoice = signal<InvoiceRow | null>(null);
  readonly summary = computed(() =>
    !this.loading() && this.snapshot()
      ? aggregateDashboard(this.snapshot()!, this.filters(), this.now())
      : null,
  );
  readonly documentMode = computed(() => !this.preview());
  readonly recentRows = computed(() =>
    this.documentMode()
      ? this.summary()?.recentNotReported || []
      : this.summary()?.recentFailed || [],
  );
  readonly worklistRows = computed(() =>
    filterWorklist(this.summary()?.rows || [], this.selectedFilter() || 'all'),
  );
  readonly visibleWorklist = computed(() =>
    this.worklistRows().slice(
      (this.worklistPage() - 1) * 20,
      this.worklistPage() * 20,
    ),
  );
  readonly worklistPages = computed(() =>
    Math.max(1, Math.ceil(this.worklistRows().length / 20)),
  );
  readonly deadlineBuckets: {
    key: DeadlineBucket;
    title: string;
    subtitle: string;
    icon: string;
  }[] = [
    {
      key: 'remaining',
      title: 'More than 4 hours',
      subtitle: 'Within reporting window',
      icon: 'fa-clock',
    },
    {
      key: 'dueSoon',
      title: 'Due within 4 hours',
      subtitle: 'Prioritize reporting',
      icon: 'fa-hourglass-half',
    },
    {
      key: 'overdue',
      title: 'Overdue',
      subtitle: 'Immediate attention needed',
      icon: 'fa-triangle-exclamation',
    },
  ];
  private observer?: MutationObserver;
  private timer?: ReturnType<typeof setInterval>;
  private requestId = 0;
  private destroyed = false;
  readonly deadlineText = deadlineLabel;

  ngOnInit(): void {
    const syncTheme = (): void =>
      this.dark.set(
        document.documentElement.classList.contains('dark') ||
          document.body.classList.contains('dark') ||
          document.documentElement.dataset['theme'] === 'dark' ||
          document.body.dataset['theme'] === 'dark',
      );
    syncTheme();
    this.observer = new MutationObserver(() => this.zone.run(syncTheme));
    this.observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    this.observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    this.timer = setInterval(() => this.now.set(Date.now()), 60_000);
    void this.refresh();
  }

  async refresh(): Promise<void> {
    const request = ++this.requestId;
    this.loading.set(true);
    this.error.set('');
    this.loadProgress.set(null);
    this.closeDetails();
    try {
      const snapshot = this.preview()
        ? (
            await import('../../dashboard/zatca-dashboard.mock')
          ).createDashboardPreview(Date.now())
        : await this.service.load(
            this.filters(),
            (progress) => {
              if (request === this.requestId && !this.destroyed)
                this.loadProgress.set(progress);
            },
            () => request === this.requestId && !this.destroyed,
          );
      if (request !== this.requestId || this.destroyed) return;
      this.snapshot.set(snapshot);
      this.now.set(Date.now());
      this.refreshedAt.set(Date.now());
      this.worklistPage.set(1);
    } catch (error: unknown) {
      if (request !== this.requestId || this.destroyed) return;
      this.snapshot.set(null);
      this.refreshedAt.set(null);
      this.error.set(
        error instanceof HttpErrorResponse
          ? error.status === 404 || error.status === 501
            ? 'The ZATCA documents endpoint is not available. Contact your administrator.'
            : error.status === 403
              ? 'You do not have permission to read compliance reporting.'
              : 'Unable to load compliance reporting. Check your connection and try again.'
          : error instanceof Error
            ? error.message
            : 'Unable to load compliance reporting.',
      );
    } finally {
      if (request === this.requestId && !this.destroyed)
        this.loading.set(false);
    }
  }

  applyDates(): void {
    const next = { ...this.filters(), from: this.draftFrom, to: this.draftTo };
    try {
      dateBoundaries(next);
    } catch (error) {
      this.filterError.set((error as Error).message);
      return;
    }
    this.filterError.set('');
    this.filters.set(next);
    void this.refresh();
  }
  changeBranch(branchId: string): void {
    this.filters.update((f) => ({ ...f, branchId }));
    this.worklistPage.set(1);
    this.closeDetails();
  }
  changeType(invoiceType: DashboardFilters['invoiceType']): void {
    this.filters.update((f) => ({ ...f, invoiceType }));
    this.worklistPage.set(1);
    this.closeDetails();
  }
  async setPreview(enabled: boolean): Promise<void> {
    if (!this.development) return;
    this.preview.set(enabled);
    this.filters.update((f) => ({ ...f, branchId: '', invoiceType: 'ALL' }));
    await this.refresh();
  }
  openWorklist(filter: WorklistFilter): void {
    this.selectedFilter.set(filter);
    this.worklistPage.set(1);
    setTimeout(() => {
      this.worklist?.nativeElement.scrollIntoView({
        block: 'start',
        behavior: 'auto',
      });
      this.worklist?.nativeElement.focus();
    });
  }
  viewInvoice(row: InvoiceRow): void {
    this.selectedInvoice.set(row);
    // Let Angular render the record and autofocus button before opening the native dialog.
    setTimeout(() => {
      if (!this.destroyed && this.selectedInvoice() === row) {
        this.invoiceDialog?.nativeElement.showModal();
      }
    });
  }
  closeDetails(): void {
    this.invoiceDialog?.nativeElement.close();
    this.selectedInvoice.set(null);
  }
  branchName(id: string): string {
    return this.snapshot()?.branches.find((b) => b.id === id)?.name || id;
  }
  count(value: number | undefined): string {
    return value === undefined ? '—' : value.toLocaleString('en-SA');
  }
  amount(value: number | null): string {
    return value === null
      ? 'Unavailable'
      : value.toLocaleString('en-SA', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
  }
  filterTitle(filter: WorklistFilter | null): string {
    const labels: Record<WorklistFilter, string> = {
      all: 'All eligible invoices',
      success: 'Successfully processed invoices',
      pending: 'Pending invoices',
      failed: 'Failed invoices',
      notReported: 'Not-reported documents',
      remaining: 'More than 4 hours remaining',
      dueSoon: 'Due within 4 hours',
      overdue: 'Overdue simplified invoices',
    };
    if (this.documentMode() && filter) {
      const documentLabels: Partial<Record<WorklistFilter, string>> = {
        all: 'All documents',
        success: 'Reported documents',
        pending: 'Pending documents',
        failed: 'Failed documents',
      };
      return documentLabels[filter] || labels[filter];
    }
    return filter ? labels[filter] : '';
  }
  recordDate(row: InvoiceRow): string | null {
    return (
      (this.documentMode() ? row.invoice.recordedAt : row.invoice.issuedAt) ||
      null
    );
  }
  invoiceTypeLabel(row: InvoiceRow): string {
    return row.invoice.invoiceType === 'STANDARD'
      ? 'Standard'
      : row.invoice.invoiceType === 'SIMPLIFIED'
        ? 'Simplified'
        : 'Unavailable';
  }
  statusLabel(row: InvoiceRow): string {
    return this.documentMode()
      ? row.invoice.sourceStatus || 'unknown'
      : row.status;
  }
  lastSubmission(row: InvoiceRow): string | null {
    const value = this.documentMode()
      ? row.invoice.document?.submitted_at
      : row.latestAttempt?.submittedAt;
    return value &&
      /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
      Number.isFinite(Date.parse(value))
      ? value
      : null;
  }
  ngOnDestroy(): void {
    this.destroyed = true;
    this.requestId++;
    this.observer?.disconnect();
    if (this.timer) clearInterval(this.timer);
  }
}
