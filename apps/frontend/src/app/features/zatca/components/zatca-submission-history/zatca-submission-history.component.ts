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
  selector: 'app-zatca-submission-history',
  imports: [DatePipe],
  templateUrl: './zatca-submission-history.component.html',
  styleUrl: './zatca-submission-history.component.scss',
})
export class ZatcaSubmissionHistoryComponent implements OnInit {
  private readonly zatcaService = inject(ZatcaService);
  private readonly http = inject(HttpClient);
  private readonly posTerminalService = inject(PosTerminalService);
  private readonly toasty = inject(ToastyService);

  // Raw documents fetched from API
  public readonly rawDocuments = signal<ZatcaDocumentItem[]>([]);
  public readonly isLoading = signal<boolean>(false);
  public readonly error = signal<string | null>(null);
  public readonly selectedDocument = signal<ZatcaDocumentItem | null>(null);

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
  public readonly selectedEntityType = signal<string>('');
  public readonly searchQuery = signal<string>('');

  /**
   * Only keep documents with status 'reported'
   */
  public readonly reportedDocuments = computed(() =>
    this.rawDocuments().filter(
      (d) => (d.zatca_status?.zatca_doc_status || '').toLowerCase() === 'reported'
    )
  );

  /**
   * Filtered list of reported documents by search query and entity type
   */
  public readonly filteredDocuments = computed(() => {
    let list = this.reportedDocuments();
    const query = this.searchQuery().trim().toLowerCase();
    const entityType = this.selectedEntityType().trim().toLowerCase();

    if (query) {
      list = list.filter((d) => {
        const idMatch = d.id?.toString().includes(query);
        const icvMatch = d.icv?.toString().includes(query);
        const uuidMatch = d.zatca_uuid?.toLowerCase().includes(query);
        const entityIdMatch = d.entity_id?.toLowerCase().includes(query);
        const entityTypeMatch = d.entity_type?.toLowerCase().includes(query);
        return idMatch || icvMatch || uuidMatch || entityIdMatch || entityTypeMatch;
      });
    }

    if (entityType) {
      list = list.filter(
        (d) => (d.entity_type || '').toLowerCase() === entityType
      );
    }

    return list;
  });

  // KPI Metrics computed specifically for reported documents
  public readonly kpiTotalReported = computed(() => this.reportedDocuments().length);

  public readonly kpiValidCount = computed(() =>
    this.reportedDocuments().filter((d) => d.zatca_status?.valid === true).length
  );

  public readonly kpiValidRate = computed(() => {
    const total = this.reportedDocuments().length;
    if (!total) return '100%';
    const valid = this.kpiValidCount();
    return `${((valid / total) * 100).toFixed(1)}%`;
  });

  public readonly kpiUniqueStores = computed(() => {
    const stores = new Set(
      this.reportedDocuments()
        .map((d) => d.store_id)
        .filter((id) => id !== undefined && id !== null)
    );
    return stores.size;
  });

  public readonly kpiUniqueTerminals = computed(() => {
    const terms = new Set(
      this.reportedDocuments()
        .map((d) => d.pos_terminal_id)
        .filter((id) => id !== undefined && id !== null)
    );
    return terms.size;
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
   * Fetch all stores for store dropdown (GET /api/stores)
   */
  public async loadStores(): Promise<void> {
    this.isLoadingStores.set(true);
    try {
      const url = `${environment.baseUrl}/api/stores`;
      const token = localStorage.getItem('token');
      const tenantId =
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

      // Auto-select first reported document
      const reported = docs.filter(
        (d) => (d.zatca_status?.zatca_doc_status || '').toLowerCase() === 'reported'
      );
      if (reported.length > 0) {
        const current = this.selectedDocument();
        const found = current ? reported.find((d) => d.id === current.id) : null;
        this.selectedDocument.set(found || reported[0]);
      } else {
        this.selectedDocument.set(null);
      }
    } catch (err: unknown) {
      const errorMsg =
        (err as { error?: { message?: string }; message?: string })?.error?.message ||
        (err as { message?: string })?.message ||
        'Failed to fetch ZATCA documents from server';
      this.error.set(errorMsg);
      this.toasty.error(errorMsg);
      this.rawDocuments.set([]);
      this.total.set(0);
      this.selectedDocument.set(null);
    } finally {
      this.isLoading.set(false);
    }
  }

  // ─── Filter & Search Handlers ─────────────────────────────────────────────

  public onSearchInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.searchQuery.set(target.value);
  }

  /**
   * When store changes:
   * - If "All Stores": calls loadTerminals(null) -> hits getAllTerminals()
   * - If store selected: calls loadTerminals(storeId) -> hits getTerminalsByStore(storeId)
   */
  public onStoreChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    const storeId = val ? Number(val) : null;

    this.selectedStoreId.set(storeId);
    this.selectedTerminalId.set(null); // Reset terminal selection

    // Load terminals based on store selection
    this.loadTerminals(storeId);

    this.page.set(1);
    this.loadDocuments();
  }

  public onTerminalChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.selectedTerminalId.set(val ? Number(val) : null);
    this.page.set(1);
    this.loadDocuments();
  }

  public onEntityTypeChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.selectedEntityType.set(val);
  }

  public resetFilters(): void {
    this.selectedStoreId.set(null);
    this.selectedTerminalId.set(null);
    this.selectedEntityType.set('');
    this.searchQuery.set('');

    // Reload all terminals across all stores
    this.loadTerminals(null);

    this.page.set(1);
    this.loadDocuments();
  }

  // ─── Display Helpers ──────────────────────────────────────────────────────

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

  // ─── Pagination Handlers ──────────────────────────────────────────────────

  public onLimitChange(event: Event): void {
    const val = Number((event.target as HTMLSelectElement).value);
    this.limit.set(val);
    this.page.set(1);
    this.loadDocuments();
  }

  public goToPage(newPage: number): void {
    if (newPage < 1 || newPage > this.totalPages() || newPage === this.page()) {
      return;
    }
    this.page.set(newPage);
    this.loadDocuments();
  }

  // ─── User Actions ─────────────────────────────────────────────────────────

  public selectDocument(doc: ZatcaDocumentItem): void {
    this.selectedDocument.set(doc);
  }

  public copyText(text?: string, label: string = 'Value'): void {
    if (!text) return;
    navigator.clipboard.writeText(text);
    this.toasty.success(`${label} copied to clipboard`);
  }

  public downloadSignedXml(doc: ZatcaDocumentItem): void {
    if (!doc.signed_xml) {
      this.toasty.warning('No signed XML payload available for this document.');
      return;
    }
    const blob = new Blob([doc.signed_xml], { type: 'application/xml' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zatca-reported-invoice-${doc.id}-${doc.zatca_uuid || 'doc'}.xml`;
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
    a.download = `zatca-reported-doc-${doc.id}.json`;
    a.click();
    window.URL.revokeObjectURL(url);
    this.toasty.success('Document JSON downloaded');
  }

  public exportCsv(): void {
    const docs = this.filteredDocuments();
    if (!docs.length) {
      this.toasty.warning('No reported documents available to export.');
      return;
    }

    const headers = [
      'ID',
      'ICV',
      'ZATCA_UUID',
      'Entity_Type',
      'Entity_ID',
      'Store_ID',
      'Store_Name',
      'POS_Terminal_ID',
      'Terminal_Name',
      'Status',
      'Valid',
      'Submitted_At',
      'Cleared_At',
    ];

    const rows = docs.map((d) => [
      d.id,
      d.icv,
      `"${d.zatca_uuid || ''}"`,
      d.entity_type || '',
      `"${d.entity_id || ''}"`,
      d.store_id ?? '',
      `"${this.getStoreName(d.store_id)}"`,
      d.pos_terminal_id ?? '',
      `"${this.getTerminalName(d.pos_terminal_id)}"`,
      'reported',
      d.zatca_status?.valid ? 'true' : 'false',
      d.submitted_at || '',
      d.cleared_at || '',
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `zatca_reported_documents_page_${this.page()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    this.toasty.success('Reported documents CSV exported');
  }

  public getFormattedResponse(resp?: string): string {
    if (!resp) return 'No gateway response recorded';
    try {
      const parsed = JSON.parse(resp);
      return JSON.stringify(parsed, null, 2);
    } catch {
      return resp;
    }
  }
}
