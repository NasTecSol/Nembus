import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import {
  ZatcaService,
  ZatcaDocumentItem,
  ZatcaDocumentsResponse,
} from '../../../../core/services/zatca.service';
import { PosTerminalService, PosTerminal } from '../../../../core/services/pos-terminal.service';
import { ToastyService } from '../../../../core/services/toasty.service';

export interface StoreItem {
  id: number;
  name: string;
  code: string;
  store_type?: string;
  [key: string]: any;
}

@Component({
  selector: 'app-zatca-failed-pending',
  imports: [DatePipe],
  templateUrl: './zatca-failed-pending.component.html',
  styleUrl: './zatca-failed-pending.component.scss',
})
export class ZatcaFailedPendingComponent implements OnInit {
  private readonly zatcaService = inject(ZatcaService);
  private readonly http = inject(HttpClient);
  private readonly posTerminalService = inject(PosTerminalService);
  private readonly toasty = inject(ToastyService);

  // Raw documents fetched from API
  public readonly rawDocuments = signal<ZatcaDocumentItem[]>([]);
  public readonly isLoading = signal<boolean>(false);
  public readonly error = signal<string | null>(null);
  public readonly selectedDocument = signal<ZatcaDocumentItem | null>(null);

  // Selected document IDs for batch actions
  public readonly selectedDocIds = signal<number[]>([]);
  public readonly isRetrying = signal<boolean>(false);

  // Store and Terminal dropdown collections
  public readonly stores = signal<StoreItem[]>([]);
  public readonly isLoadingStores = signal<boolean>(false);
  public readonly terminals = signal<PosTerminal[]>([]);
  public readonly isLoadingTerminals = signal<boolean>(false);

  // Pagination state from API
  public readonly page = signal<number>(1);
  public readonly limit = signal<number>(50);
  public readonly total = signal<number>(0);
  public readonly totalPages = signal<number>(1);
  public readonly hasNextPage = signal<boolean>(false);

  // Filters state
  public readonly selectedStoreId = signal<number | null>(null);
  public readonly selectedTerminalId = signal<number | null>(null);
  public readonly selectedStatusFilter = signal<string>('all'); // 'all', 'rejected', 'pending', 'invalid'
  public readonly selectedEntityType = signal<string>('');
  public readonly searchQuery = signal<string>('');

  /**
   * Only keep documents with status other than 'reported' (e.g. rejected, pending, failed, or invalid)
   */
  public readonly failedAndPendingDocuments = computed(() =>
    this.rawDocuments().filter(
      (d) => (d.zatca_status?.zatca_doc_status || '').toLowerCase() !== 'reported'
    )
  );

  /**
   * Filtered list of failed & pending documents by search, status tab, and entity type
   */
  public readonly filteredDocuments = computed(() => {
    let list = this.failedAndPendingDocuments();
    const query = this.searchQuery().trim().toLowerCase();
    const statusTab = this.selectedStatusFilter().toLowerCase();
    const entityType = this.selectedEntityType().trim().toLowerCase();

    // 1. Status Filter
    if (statusTab === 'rejected') {
      list = list.filter((d) => {
        const s = (d.zatca_status?.zatca_doc_status || '').toLowerCase();
        return s === 'rejected' || s === 'failed';
      });
    } else if (statusTab === 'pending') {
      list = list.filter(
        (d) => (d.zatca_status?.zatca_doc_status || '').toLowerCase() === 'pending'
      );
    } else if (statusTab === 'invalid') {
      list = list.filter((d) => d.zatca_status?.valid === false);
    }

    // 2. Search Query (Doc ID, ICV, UUID, Entity ID, Type, Error message)
    if (query) {
      list = list.filter((d) => {
        const idMatch = d.id?.toString().includes(query);
        const icvMatch = d.icv?.toString().includes(query);
        const uuidMatch = d.zatca_uuid?.toLowerCase().includes(query);
        const entityIdMatch = d.entity_id?.toLowerCase().includes(query);
        const entityTypeMatch = d.entity_type?.toLowerCase().includes(query);
        const respMatch = d.zatca_response?.toLowerCase().includes(query);
        return idMatch || icvMatch || uuidMatch || entityIdMatch || entityTypeMatch || respMatch;
      });
    }

    // 3. Entity Type Filter
    if (entityType) {
      list = list.filter(
        (d) => (d.entity_type || '').toLowerCase() === entityType
      );
    }

    return list;
  });

  // KPI Metrics computed specifically for Failed & Pending documents
  public readonly kpiTotalNonReported = computed(() => this.failedAndPendingDocuments().length);

  public readonly kpiRejectedCount = computed(
    () =>
      this.failedAndPendingDocuments().filter((d) => {
        const s = (d.zatca_status?.zatca_doc_status || '').toLowerCase();
        return s === 'rejected' || s === 'failed';
      }).length
  );

  public readonly kpiPendingCount = computed(
    () =>
      this.failedAndPendingDocuments().filter(
        (d) => (d.zatca_status?.zatca_doc_status || '').toLowerCase() === 'pending'
      ).length
  );

  public readonly kpiInvalidCount = computed(
    () => this.failedAndPendingDocuments().filter((d) => d.zatca_status?.valid === false).length
  );

  public readonly kpiUniqueStores = computed(() => {
    const stores = new Set(
      this.failedAndPendingDocuments()
        .map((d) => d.store_id)
        .filter((id) => id !== undefined && id !== null)
    );
    return stores.size;
  });

  public readonly kpiUniqueTerminals = computed(() => {
    const terms = new Set(
      this.failedAndPendingDocuments()
        .map((d) => d.pos_terminal_id)
        .filter((id) => id !== undefined && id !== null)
    );
    return terms.size;
  });

  public readonly isAllSelected = computed(() => {
    const filtered = this.filteredDocuments();
    const selected = this.selectedDocIds();
    if (!filtered.length) return false;
    return filtered.every((d) => selected.includes(d.id));
  });

  public readonly pagesArray = computed(() => {
    const count = this.totalPages();
    const pages: number[] = [];
    for (let i = 1; i <= count; i++) {
      pages.push(i);
    }
    return pages;
  });

  ngOnInit(): void {
    this.loadStores();
    this.loadTerminals(null);
    this.loadDocuments();
  }

  /**
   * Fetch all stores for store dropdown (GET /api/stores) directly in component
   */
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
    } catch (err) {
      console.error('Error loading stores:', err);
      this.stores.set([]);
    } finally {
      this.isLoadingStores.set(false);
    }
  }

  /**
   * Fetch POS terminals:
   * - When all stores: hits GET /api/pos/terminals (getAllTerminals)
   * - When store selected: hits GET /api/pos/stores/{storeId}/terminals (getTerminalsByStore)
   */
  public async loadTerminals(storeId?: number | null): Promise<void> {
    this.isLoadingTerminals.set(true);
    try {
      let terminalList: PosTerminal[] = [];
      if (storeId !== null && storeId !== undefined) {
        terminalList = await this.posTerminalService.getTerminalsByStore(storeId);
      } else {
        terminalList = await this.posTerminalService.getAllTerminals();
      }
      this.terminals.set(terminalList || []);
    } catch (err) {
      console.error('Error loading terminals:', err);
      this.terminals.set([]);
    } finally {
      this.isLoadingTerminals.set(false);
    }
  }

  /**
   * Call GET /api/zatca/documents via ZatcaService
   */
  public async loadDocuments(): Promise<void> {
    this.isLoading.set(true);
    this.error.set(null);

    try {
      const response: ZatcaDocumentsResponse = await this.zatcaService.getDocuments({
        page: this.page(),
        limit: this.limit(),
        store_id: this.selectedStoreId() ?? undefined,
        pos_terminal_id: this.selectedTerminalId() ?? undefined,
      });

      const data = response?.data;
      const docs = data?.documents || [];

      this.rawDocuments.set(docs);
      this.total.set(data?.total ?? docs.length);
      this.totalPages.set(data?.total_pages ?? 1);
      this.hasNextPage.set(data?.has_next_page ?? false);

      // Auto-select first non-reported document
      const nonReported = docs.filter(
        (d) => (d.zatca_status?.zatca_doc_status || '').toLowerCase() !== 'reported'
      );
      if (nonReported.length > 0) {
        const current = this.selectedDocument();
        const stillExists = current && nonReported.some((d) => d.id === current.id);
        if (!stillExists) {
          this.selectedDocument.set(nonReported[0]);
        }
      } else {
        this.selectedDocument.set(null);
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch ZATCA documents from server';
      this.error.set(message);
      this.toasty.error(message);
    } finally {
      this.isLoading.set(false);
    }
  }

  /**
   * When store selection changes:
   * 1. Update selectedStoreId
   * 2. Reset terminal selection
   * 3. Refresh terminals (all terminals if "All Stores", store terminals if specific store)
   * 4. Reload documents with new store filter
   */
  public onStoreChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    const storeId = val ? Number(val) : null;
    this.selectedStoreId.set(storeId);
    this.selectedTerminalId.set(null);
    this.page.set(1);

    this.loadTerminals(storeId);
    this.loadDocuments();
  }

  /**
   * When terminal selection changes:
   * 1. Update selectedTerminalId
   * 2. Reload documents with new terminal filter
   */
  public onTerminalChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    const terminalId = val ? Number(val) : null;
    this.selectedTerminalId.set(terminalId);
    this.page.set(1);
    this.loadDocuments();
  }

  public setStatusFilter(status: string): void {
    this.selectedStatusFilter.set(status);
  }

  public onEntityTypeChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.selectedEntityType.set(val);
  }

  public onSearchInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.searchQuery.set(val);
  }

  public resetFilters(): void {
    this.selectedStoreId.set(null);
    this.selectedTerminalId.set(null);
    this.selectedStatusFilter.set('all');
    this.selectedEntityType.set('');
    this.searchQuery.set('');
    this.page.set(1);
    this.loadTerminals(null);
    this.loadDocuments();
  }

  public selectDocument(doc: ZatcaDocumentItem): void {
    this.selectedDocument.set(doc);
  }

  public toggleSelectAll(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    if (checked) {
      const allIds = this.filteredDocuments().map((d) => d.id);
      this.selectedDocIds.set(allIds);
    } else {
      this.selectedDocIds.set([]);
    }
  }

  public toggleSelectDoc(id: number, event: Event): void {
    event.stopPropagation();
    const current = this.selectedDocIds();
    if (current.includes(id)) {
      this.selectedDocIds.set(current.filter((item) => item !== id));
    } else {
      this.selectedDocIds.set([...current, id]);
    }
  }

  public isDocSelected(id: number): boolean {
    return this.selectedDocIds().includes(id);
  }

  // ─── Display Helpers (Aligned with Submission History) ────────────────────

  public getStoreName(storeId?: number): string {
    if (storeId === undefined || storeId === null) return '—';
    const store = this.stores().find((s) => s.id === storeId);
    return store?.name || `Store #${storeId}`;
  }

  public getTerminalName(terminalId?: number): string {
    if (terminalId === undefined || terminalId === null) return '—';
    const term = this.terminals().find((t) => t.id === terminalId);
    return term?.terminal_name || term?.terminal_code || `Terminal #${terminalId}`;
  }

  /** Resolve the live ZATCA resubmission endpoint for a document, or null when unsupported. */
  private retryTarget(doc: ZatcaDocumentItem): { kind: 'order' | 'transaction'; id: string } | null {
    const entityType = (doc.entity_type || '').toLowerCase();
    const entityId = (doc.entity_id || '').trim();
    if (!entityId) return null;
    if (entityType === 'sales_order_v2') return { kind: 'order', id: entityId };
    if (entityType === 'pos_transaction' && /^\d+$/.test(entityId)) {
      return { kind: 'transaction', id: entityId };
    }
    return null;
  }

  private submitRetry(target: { kind: 'order' | 'transaction'; id: string }): Promise<void> {
    return target.kind === 'order'
      ? this.zatcaService.submitSalesOrderDocument(target.id)
      : this.zatcaService.submitPosTransactionDocument(target.id);
  }

  private retryErrorMessage(err: unknown, fallback: string): string {
    const httpErr = err as { error?: { message?: string }; message?: string } | null;
    return httpErr?.error?.message || httpErr?.message || fallback;
  }

  /**
   * Single Document Retry (POST /api/zatca/orders/{id}/submit or /api/zatca/transactions/{id}/submit)
   */
  public async retryDocument(doc: ZatcaDocumentItem, event?: MouseEvent): Promise<void> {
    if (event) {
      event.stopPropagation();
    }
    if (this.isRetrying()) return;
    const target = this.retryTarget(doc);
    if (!target) {
      this.toasty.warning(
        `Retry is not available for ${doc.entity_type || 'this'} documents (invoice #${doc.icv || doc.id}).`
      );
      return;
    }
    this.isRetrying.set(true);
    try {
      await this.submitRetry(target);
      this.toasty.success(`ZATCA submission re-sent for invoice #${doc.icv || doc.id}.`);
    } catch (err: unknown) {
      this.toasty.error(this.retryErrorMessage(err, 'ZATCA submission failed.'));
    } finally {
      this.isRetrying.set(false);
      await this.loadDocuments();
    }
  }

  /**
   * Bulk Retry for Selected Documents
   */
  public async retrySelected(): Promise<void> {
    const ids = this.selectedDocIds();
    if (!ids.length) {
      this.toasty.warning('Please select one or more documents to retry.');
      return;
    }
    const retryable = this.rawDocuments()
      .filter((d) => ids.includes(d.id))
      .map((doc) => ({ doc, target: this.retryTarget(doc) }))
      .filter((item): item is { doc: ZatcaDocumentItem; target: { kind: 'order' | 'transaction'; id: string } } => item.target !== null);
    if (!retryable.length) {
      this.toasty.warning('None of the selected documents support automatic ZATCA retry.');
      return;
    }
    this.isRetrying.set(true);
    let submitted = 0;
    for (const item of retryable) {
      try {
        await this.submitRetry(item.target);
        submitted++;
      } catch (err: unknown) {
        this.toasty.error(
          `Invoice #${item.doc.icv || item.doc.id}: ${this.retryErrorMessage(err, 'ZATCA submission failed.')}`
        );
      }
    }
    this.isRetrying.set(false);
    if (submitted > 0) {
      this.toasty.success(`Re-submitted ${submitted} document${submitted === 1 ? '' : 's'} to ZATCA.`);
    }
    this.selectedDocIds.set([]);
    await this.loadDocuments();
  }

  public goToPage(p: number): void {
    if (p < 1 || p > this.totalPages() || p === this.page()) return;
    this.page.set(p);
    this.loadDocuments();
  }

  public copyToClipboard(text: string | undefined, label: string): void {
    if (!text) {
      this.toasty.warning(`No ${label} available to copy`);
      return;
    }
    navigator.clipboard
      .writeText(text)
      .then(() => this.toasty.success(`${label} copied to clipboard!`))
      .catch(() => this.toasty.error(`Failed to copy ${label}`));
  }

  public downloadXml(doc: ZatcaDocumentItem): void {
    const xmlContent = doc.signed_xml || `<Invoice><!-- Empty Signed XML for doc #${doc.id} --></Invoice>`;
    const blob = new Blob([xmlContent], { type: 'application/xml' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zatca-failed-${doc.icv || doc.id}-${doc.zatca_uuid || 'invoice'}.xml`;
    a.click();
    window.URL.revokeObjectURL(url);
    this.toasty.success('Signed XML downloaded');
  }

  public downloadJson(doc: ZatcaDocumentItem): void {
    const jsonStr = JSON.stringify(doc, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zatca-failed-doc-${doc.id}.json`;
    a.click();
    window.URL.revokeObjectURL(url);
    this.toasty.success('Document JSON downloaded');
  }

  public exportCsv(): void {
    const items = this.filteredDocuments();
    if (!items.length) {
      this.toasty.warning('No documents to export');
      return;
    }

    const headers = [
      'Document ID',
      'ICV',
      'UUID',
      'Status',
      'Valid',
      'Entity Type',
      'Entity ID',
      'Store ID',
      'Terminal ID',
      'Submitted At',
      'Error / ZATCA Response',
    ];

    const rows = items.map((d) => [
      d.id,
      d.icv,
      `"${d.zatca_uuid || ''}"`,
      `"${d.zatca_status?.zatca_doc_status || ''}"`,
      d.zatca_status?.valid ?? false,
      `"${d.entity_type || ''}"`,
      `"${d.entity_id || ''}"`,
      d.store_id ?? '',
      d.pos_terminal_id ?? '',
      `"${d.submitted_at || ''}"`,
      `"${(d.zatca_response || '').replace(/"/g, '""')}"`,
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `zatca_failed_pending_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    this.toasty.success('Failed & Pending CSV exported successfully');
  }

  public formatJson(raw: string | undefined): string {
    if (!raw) return 'No response payload recorded.';
    try {
      const parsed = JSON.parse(raw);
      return JSON.stringify(parsed, null, 2);
    } catch {
      return raw;
    }
  }

  public getStatusBadgeClasses(doc: ZatcaDocumentItem): string {
    const status = (doc.zatca_status?.zatca_doc_status || '').toLowerCase();
    if (status === 'rejected' || status === 'failed') {
      return 'bg-rose-50 text-rose-700 border border-rose-200';
    }
    if (status === 'pending') {
      return 'bg-amber-50 text-amber-700 border border-amber-200';
    }
    return 'bg-slate-100 text-slate-700 border border-slate-200';
  }
}
