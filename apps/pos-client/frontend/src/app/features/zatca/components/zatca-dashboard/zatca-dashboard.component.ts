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
import { HttpClient, HttpHeaders, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, Subscription } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { StoreService, StoreData } from '../../../../core/services/store.service';
import { ZatcaService, ZatcaDeviceItem } from '../../../../core/services/zatca.service';
import { ComplianceChartComponent } from '../../dashboard/compliance-chart.component';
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

export interface StoreItem {
  id: number;
  name: string;
  code?: string;
  store_type?: string;
  [key: string]: any;
}

@Component({
  selector: 'app-zatca-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ComplianceChartComponent,
  ],
  templateUrl: './zatca-dashboard.component.html',
  styleUrl: './zatca-dashboard.component.scss',
})
export class ZatcaDashboardComponent implements OnInit, OnDestroy {
  private readonly service = inject(ZatcaDashboardService);
  private readonly storeService = inject(StoreService);
  private readonly zatcaService = inject(ZatcaService);
  private readonly http = inject(HttpClient);
  private readonly zone = inject(NgZone);
  private storeSub?: Subscription;
  @ViewChild('invoiceDialog') invoiceDialog?: ElementRef<HTMLDialogElement>;
  @ViewChild('worklist') worklist?: ElementRef<HTMLElement>;
  readonly development = isDevMode() && environment.localdev;
  readonly stores = signal<StoreItem[]>([]);
  readonly isLoadingStores = signal<boolean>(false);
  readonly selectedStoreId = signal<number | null>(null);
  readonly currentStore = signal<StoreData | null>(null);
  readonly devices = signal<ZatcaDeviceItem[]>([]);
  readonly isLoadingDevices = signal<boolean>(false);
  readonly loadDevicesError = signal<string>('');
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

    // Fetch dynamic store list for dropdown (matching failed-pending and submission-history screens)
    void this.loadStores();

    // Initialize current store from StoreService / localStorage
    const initialStore = this.storeService.getCurrentStore();
    if (initialStore && initialStore.id && String(initialStore.id) !== 'all' && Number(initialStore.id) > 0) {
      this.currentStore.set(initialStore);
      this.selectedStoreId.set(Number(initialStore.id));
      this.filters.update((f) => ({ ...f, branchId: String(initialStore.id) }));
    } else {
      const storedId = localStorage.getItem('store_id');
      if (storedId && storedId !== 'all' && Number(storedId) > 0) {
        this.selectedStoreId.set(Number(storedId));
        this.filters.update((f) => ({ ...f, branchId: storedId }));
      } else {
        this.selectedStoreId.set(null);
        this.filters.update((f) => ({ ...f, branchId: '' }));
      }
    }

    // Subscribe to header store selector changes
    this.storeSub = this.storeService.storeData$.subscribe((store) => {
      if (!this.destroyed) {
        this.currentStore.set(store);
        const storeId =
          store?.id && String(store.id) !== 'all' && Number(store.id) > 0
            ? Number(store.id)
            : null;
        this.selectedStoreId.set(storeId);
        const strId = storeId ? String(storeId) : '';
        const previousId = this.filters().branchId;
        if (previousId !== strId) {
          this.filters.update((f) => ({ ...f, branchId: strId }));
          this.worklistPage.set(1);
          this.closeDetails();
          void this.refresh();
          void this.loadZatcaDevices();
        }
      }
    });

    void this.refresh();
  }

  public async loadStores(): Promise<void> {
    this.isLoadingStores.set(true);
    try {
      const url = `${environment.baseUrl}/api/stores`;
      const token = localStorage.getItem('token');
      const tenantId =
        localStorage.getItem('last_cloned_tenant') ||
        localStorage.getItem('tenantId') ||
        'qitaf';

      const headers = new HttpHeaders({
        'Content-Type': 'application/json',
        'x-tenant-id': tenantId,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      });

      const res = await firstValueFrom(this.http.get<any>(url, { headers }));

      let storeList: StoreItem[] = [];
      if (res && res.statusCode === 200 && Array.isArray(res.data)) {
        storeList = res.data;
      } else if (Array.isArray(res)) {
        storeList = res;
      } else if (res && Array.isArray(res.data)) {
        storeList = res.data;
      }

      this.stores.set(storeList || []);
      void this.loadZatcaDevices();
    } catch (err) {
      console.error('Error loading stores in zatca dashboard:', err);
      this.stores.set([]);
    } finally {
      this.isLoadingStores.set(false);
    }
  }

  public async loadZatcaDevices(): Promise<void> {
    this.isLoadingDevices.set(true);
    this.loadDevicesError.set('');
    try {
      const selectedStore = this.selectedStoreId();
      let deviceList: ZatcaDeviceItem[] = [];

      if (selectedStore !== null && selectedStore > 0) {
        deviceList = await this.zatcaService.getDevices(selectedStore);
      } else {
        const storeList = this.stores();
        if (storeList.length > 0) {
          const promises = storeList.map((s) => this.zatcaService.getDevices(s.id));
          const results = await Promise.allSettled(promises);
          for (const res of results) {
            if (res.status === 'fulfilled' && Array.isArray(res.value)) {
              deviceList.push(...res.value);
            }
          }
        }
      }

      this.devices.set(deviceList);
    } catch (err) {
      console.error('Error loading registered ZATCA devices:', err);
      this.loadDevicesError.set('Failed to load registered ZATCA devices');
      this.devices.set([]);
    } finally {
      this.isLoadingDevices.set(false);
    }
  }

  getStoreName(storeId?: number | null): string {
    if (!storeId) return 'All Stores';
    const s = this.stores().find((item) => item.id === storeId);
    return s?.name || `Store #${storeId}`;
  }

  public onStoreChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    const storeId = val ? Number(val) : null;
    this.selectedStoreId.set(storeId);
    const branchId = storeId ? String(storeId) : '';
    this.filters.update((f) => ({ ...f, branchId }));
    this.worklistPage.set(1);
    this.closeDetails();
    void this.refresh();
    void this.loadZatcaDevices();
  }

  async refresh(): Promise<void> {
    const request = ++this.requestId;
    this.loading.set(true);
    this.error.set('');
    this.loadProgress.set(null);
    this.closeDetails();
    try {
      const branchVal = this.filters().branchId;
      const storeIdNum =
        branchVal && branchVal !== 'all' && Number(branchVal) > 0
          ? Number(branchVal)
          : undefined;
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
            Number.isFinite(storeIdNum) ? storeIdNum : undefined,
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
  resetFilters(): void {
    const today = saudiDate(Date.now());
    const monthStart = `${today.slice(0, 7)}-01`;
    this.draftFrom = monthStart;
    this.draftTo = today;
    this.filterError.set('');
    this.selectedStoreId.set(null);
    this.filters.set({
      from: monthStart,
      to: today,
      branchId: '',
      invoiceType: 'ALL',
    });
    this.worklistPage.set(1);
    this.closeDetails();
    void this.refresh();
    void this.loadZatcaDevices();
  }
  changeBranch(branchId: string): void {
    if (this.filters().branchId !== branchId) {
      this.filters.update((f) => ({ ...f, branchId }));
      this.worklistPage.set(1);
      this.closeDetails();
      void this.refresh();
    }
  }
  setAllStores(): void {
    if (this.filters().branchId !== '') {
      this.filters.update((f) => ({ ...f, branchId: '' }));
      this.worklistPage.set(1);
      this.closeDetails();
      void this.refresh();
    }
  }
  selectCurrentStore(): void {
    const store = this.currentStore() || this.storeService.getCurrentStore();
    const storeId = store?.id && String(store.id) !== 'all' ? String(store.id) : '';
    if (storeId && this.filters().branchId !== storeId) {
      this.filters.update((f) => ({ ...f, branchId: storeId }));
      this.worklistPage.set(1);
      this.closeDetails();
      void this.refresh();
    }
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
    if (!id || id === 'all') return 'All stores';
    const found = this.stores().find((s) => String(s.id) === id);
    if (found) return found.name;
    if (this.currentStore() && String(this.currentStore()?.id) === id) {
      return this.currentStore()!.name;
    }
    return (
      this.snapshot()?.branches.find((b) => b.id === id)?.name ||
      `Store #${id}`
    );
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
    this.storeSub?.unsubscribe();
    if (this.timer) clearInterval(this.timer);
  }
}
