import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpParams, HttpHeaders } from '@angular/common/http';
import { Subscription, firstValueFrom } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { StoreService } from '../../../../core/services/store.service';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { ToastyService } from '../../../../core/services/toasty.service';

interface Cashier {
  id: number;
  user_id: number;
  name?: string;
  code?: string;
  assignedUser?: { username: string; employee_code?: string };
}

interface CashierSession {
  id: number;
  session_number: string;
  status: string;
  opened_at: string;
  closed_at: string;
  opening_balance: number | string;
  closing_balance: number | string;
  expected_balance: number | string;
  variance: number | string;
  cashier_name?: string;
  terminal_name?: string;
}

interface ZReportData {
  report_type?: string;
  finalized?: boolean;
  generated_at?: string;
  currency?: string;
  store?: { id: number; name: string; timezone: string };
  terminal?: { id: number; code: string; name: string };
  cashier?: { id: number; code: string; name: string };
  session?: { id: number; number: string; status: string; opened_at: string; closed_at: string };
  sales?: { transaction_count: number; before_discount_excluding_tax: string; discounts: string; after_discount_excluding_tax: string; tax: string; total_including_tax: string };
  voids?: { transaction_count: number; total_including_tax: string };
  returns?: { return_count: number; excluding_tax: string; tax: string; total_refunded: string };
  net?: { sales_excluding_tax: string; tax: string; total_including_tax: string };
  payments?: Array<{ method: string; payment_count: number; received: string; change_given: string; refunded: string; net: string }>;
  payment_totals?: { received: string; change_given: string; refunded: string; net: string };
  drawer?: { opening_cash: string; cash_received: string; change_given: string; cash_refunded: string; calculated_expected_cash: string; recorded_expected_cash: string; counted_closing_cash: string; variance: string };
  reconciliation?: { sales_payment_difference: string; expected_cash_difference: string; warnings: Array<{ code: string; message: string }> };
}

@Component({
  selector: 'app-z-report',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './z-report.component.html',
  styleUrl: './z-report.component.scss'
})
export class ZReportComponent implements OnInit, OnDestroy {
  storeId: number | null = null;
  storeName = '';

  cashiers: Cashier[] = [];
  sessions: CashierSession[] = [];

  selectedCashier: Cashier | null = null;
  selectedSession: CashierSession | null = null;
  zReport: ZReportData | null = null;

  isLoading = false;
  isLoadingSessions = false;
  isLoadingReport = false;
  error: string | null = null;

  showTransactionsOverlay = false;
  isLoadingTransactions = false;
  transactionsError: string | null = null;
  sessionTransactions: any[] = [];
  expandedTransactionId: number | null = null;

  txPage = 1;
  txLimit = 10;
  txTotalCount = 0;
  txTotalPages = 1;

  dateFilter = 'all';
  statusFilter = 'all';

  private subs = new Subscription();

  constructor(
    private http: HttpClient,
    private storeService: StoreService,
    private sessionService: CashierSessionService,
    private toastyService: ToastyService
  ) {}

  ngOnInit(): void {
    const store = this.storeService.getStoreData();
    this.storeId = store?.id ?? (localStorage.getItem('store_id') ? parseInt(localStorage.getItem('store_id')!, 10) : null);
    this.storeName = store?.name || '';
    if (this.storeId) {
      this.loadCashiers(this.storeId);
    }
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  private getTenantId(): string {
    try {
      const decoded = JSON.parse(localStorage.getItem('decoded') ?? '{}');
      return String(decoded?.organization_id ?? decoded?.user_id ?? '1');
    } catch {
      return '1';
    }
  }

  async loadCashiers(storeId: number): Promise<void> {
    try {
      const url = `${environment.baseUrl}/api/cashiers/store/${storeId}`;
      const res: any = await firstValueFrom(this.http.get<any>(url));
      let data: any[] = [];
      if (Array.isArray(res)) {
        data = res;
      } else if (res?.data && Array.isArray(res.data)) {
        data = res.data;
      } else if (res?.cashiers && Array.isArray(res.cashiers)) {
        data = res.cashiers;
      }
      this.cashiers = data.map((c: any) => {
        return {
          id: c.id,
          user_id: c.user_id,
          name: c.name ?? c.user_name ?? `Cashier #${c.id}`,
          code: c.code ?? c.cashier_code ?? `CSH-${String(c.id).padStart(3, '0')}`,
          assignedUser: undefined
        };
      });
      if (this.cashiers.length > 0) {
        this.selectCashier(this.cashiers[0]);
      }
    } catch (err: any) {
      console.error('❌ Error loading cashiers:', err);
      this.error = 'Failed to load cashiers. Please try again.';
      this.toastyService?.error?.('Failed to load cashiers');
    }
  }

  selectCashier(cashier: Cashier): void {
    this.selectedCashier = cashier;
    this.selectedSession = null;
    this.zReport = null;
    this.error = null;
    this.loadSessions(cashier.id);
  }

  async loadSessions(cashierId: number): Promise<void> {
    this.isLoadingSessions = true;
    this.error = null;
    try {
      const sessions = await this.sessionService.getCashierSessionHistory(cashierId);
      let filtered = sessions as CashierSession[];
      if (this.statusFilter === 'closed') {
        filtered = filtered.filter(s => s.status === 'closed');
      } else if (this.statusFilter === 'open') {
        filtered = filtered.filter(s => s.status !== 'closed');
      }
      if (this.dateFilter === 'today') {
        const today = new Date().toISOString().split('T')[0];
        filtered = filtered.filter(s => s.opened_at?.startsWith(today));
      } else if (this.dateFilter === '7days') {
        const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        filtered = filtered.filter(s => s.opened_at >= sevenDaysAgo);
      } else if (this.dateFilter === '30days') {
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        filtered = filtered.filter(s => s.opened_at >= thirtyDaysAgo);
      }
      this.sessions = filtered;
    } catch (err: any) {
      console.error('❌ Error loading sessions:', err);
      this.sessions = [];
      this.error = 'Failed to load sessions.';
    } finally {
      this.isLoadingSessions = false;
    }
  }

  async onSelectSession(session: CashierSession): Promise<void> {
    this.selectedSession = session;
    this.zReport = null;
    this.error = null;
    this.isLoadingReport = true;
    try {
      const tenantId = this.getTenantId();
      const params = new HttpParams().set('cashier_session_id', String(session.id));
      const headers = new HttpHeaders({ 'x-tenant-id': tenantId });
      const url = `${environment.baseUrl}/api/reports/z-report`;
      const res: any = await firstValueFrom(this.http.get<any>(url, { params, headers }));
      this.zReport = res?.data ?? res;
    } catch (err: any) {
      console.error('❌ Error loading Z report:', err);
      this.error = err?.error?.message || 'Failed to load Z-report. Please try again.';
      this.toastyService?.error?.(this.error ?? 'Failed to load Z-report');
    } finally {
      this.isLoadingReport = false;
    }
  }

  retryReport(): void {
    if (this.selectedSession) {
      this.onSelectSession(this.selectedSession);
    }
  }

  formatMoney(value: string | number | null | undefined): string {
    if (value === null || value === undefined) return 'SAR 0.00';
    const num = parseFloat(String(value).replace(/,/g, '').trim());
    if (Number.isNaN(num)) return 'SAR 0.00';
    return `SAR ${num.toFixed(2)}`;
  }

  formatDate(iso: string | null | undefined): string {
    if (!iso) return '--';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  formatTime(iso: string | null | undefined): string {
    if (!iso) return '--';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }

  getStatusBadgeClass(status: string): string {
    const s = (status || '').toLowerCase();
    if (s === 'closed') return 'bg-emerald/10 text-emerald border border-emerald/20';
    if (s === 'open' || s === 'active') return 'bg-blue/10 text-blue border border-blue/20';
    return 'bg-gray-light3 text-slate-gray border border-white-light';
  }

  getVarianceClass(variance: string | number | null | undefined): string {
    const v = parseFloat(String(variance ?? '0'));
    if (v < 0) return 'text-red';
    if (v > 0) return 'text-orange';
    return 'text-emerald';
  }

  getDuration(opened: string | null | undefined, closed: string | null | undefined): string {
    if (!opened) return '--';
    const start = new Date(opened);
    const end = closed ? new Date(closed) : new Date();
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '--';
    const diffMs = end.getTime() - start.getTime();
    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${minutes}m`;
  }

  onDateFilter(value: string): void {
    this.dateFilter = value;
    if (this.selectedCashier) {
      this.loadSessions(this.selectedCashier.id);
    }
  }

  onStatusFilter(value: string): void {
    this.statusFilter = value;
    if (this.selectedCashier) {
      this.loadSessions(this.selectedCashier.id);
    }
  }

  get totalSessionCount(): number {
    return this.sessions.length;
  }

  totalTransactionCount(): number {
    if (!this.zReport?.payments) return 0;
    return this.zReport.payments.reduce((a, b) => a + (parseFloat(String(b.payment_count)) || 0), 0);
  }

  get closedCount(): number {
    return this.sessions.filter(s => s.status === 'closed').length;
  }

  get openCount(): number {
    return this.sessions.filter(s => s.status !== 'closed').length;
  }

  getTerminalName(cashier: Cashier): string {
    return 'POS Terminal';
  }

  getSessionCount(cashier: Cashier): number {
    return this.sessions.length;
  }

  formatSessionSales(session: CashierSession): string {
    return '0.00';
  }

  formatDateTime(iso: string | null | undefined): string {
    if (!iso) return '--';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  calculateAOV(): string {
    if (!this.zReport?.net?.total_including_tax || !this.zReport.sales?.transaction_count) return '0.00';
    const total = parseFloat(this.zReport.net.total_including_tax);
    const count = this.zReport.sales.transaction_count;
    if (count === 0) return '0.00';
    return (total / count).toFixed(2);
  }

  calculatePaymentPercent(net: string): string {
    if (!this.zReport?.net?.total_including_tax) return '0.0';
    const total = parseFloat(this.zReport.net.total_including_tax);
    const val = parseFloat(net);
    if (total === 0) return '0.0';
    return ((val / total) * 100).toFixed(1);
  }

  getVariancePercent(expected: string | null | undefined, counted: string | null | undefined): string {
    const exp = parseFloat(String(expected ?? '0'));
    const cnt = parseFloat(String(counted ?? '0'));
    if (exp === 0) return '0.0';
    return ((cnt - exp) / exp * 100).toFixed(2);
  }

  onDownloadClick(): void {
    this.toastyService?.info?.('Download Audit XML/CSV coming soon');
  }

  onExportPdfClick(): void {
    this.toastyService?.info?.('Export PDF coming soon');
  }

  onPrintClick(): void {
    this.toastyService?.info?.('Print Thermal Slip coming soon');
  }

  openTransactionsOverlay(session?: CashierSession): void {
    const targetSession = session ?? this.selectedSession;
    if (!targetSession) return;
    if (session && this.selectedSession?.id !== session.id) {
      this.selectedSession = session;
    }
    this.showTransactionsOverlay = true;
    this.expandedTransactionId = null;
    this.txPage = 1;
    this.loadSessionTransactions(targetSession, 1, this.txLimit);
  }

  closeTransactionsOverlay(): void {
    this.showTransactionsOverlay = false;
    this.expandedTransactionId = null;
  }

  onTxPageChange(newPage: number): void {
    if (!this.selectedSession || newPage < 1 || newPage > this.txTotalPages || newPage === this.txPage) {
      return;
    }
    this.expandedTransactionId = null;
    this.loadSessionTransactions(this.selectedSession, newPage, this.txLimit);
  }

  onTxLimitChange(newLimit: number | string): void {
    const parsed = Number(newLimit) || 10;
    this.txLimit = parsed;
    this.txPage = 1;
    this.expandedTransactionId = null;
    if (this.selectedSession) {
      this.loadSessionTransactions(this.selectedSession, 1, this.txLimit);
    }
  }

  get txStartIndex(): number {
    if (this.txTotalCount === 0 || this.sessionTransactions.length === 0) return 0;
    return (this.txPage - 1) * this.txLimit + 1;
  }

  get txEndIndex(): number {
    if (this.txTotalCount === 0 || this.sessionTransactions.length === 0) return 0;
    return Math.min(this.txStartIndex + this.sessionTransactions.length - 1, this.txTotalCount);
  }

  async loadSessionTransactions(session: CashierSession, page = this.txPage, limit = this.txLimit): Promise<void> {
    this.isLoadingTransactions = true;
    this.transactionsError = null;
    this.sessionTransactions = [];
    this.txPage = page;
    this.txLimit = limit;
    const tenantId = this.getTenantId();
    const headers = new HttpHeaders({ 'x-tenant-id': tenantId });
    const cashierId = (session as any)?.cashier_id ?? this.zReport?.cashier?.id ?? this.selectedCashier?.id;
    const baseUrl = `${environment.baseUrl}/api/pos/transactions/by-cashier-session`;

    const extractList = (res: any): any[] => {
      if (Array.isArray(res?.data?.data)) return res.data.data;
      if (Array.isArray(res?.data?.transactions)) return res.data.transactions;
      if (Array.isArray(res?.data)) return res.data;
      if (Array.isArray(res?.transactions)) return res.transactions;
      if (Array.isArray(res)) return res;
      return [];
    };

    const applyPaginationMeta = (res: any, items: any[]) => {
      const payload = res?.data && typeof res.data === 'object' && !Array.isArray(res.data) ? res.data : res;
      const total = Number(payload?.total_count ?? payload?.total ?? res?.total_count ?? res?.total ?? items.length);
      const currentPage = Number(payload?.page ?? payload?.current_page ?? res?.page ?? page);
      const currentLimit = Number(payload?.limit ?? payload?.per_page ?? res?.limit ?? limit);
      const totalPages = Number(
        payload?.total_pages ??
        payload?.last_page ??
        res?.total_pages ??
        (Math.ceil(total / (currentLimit || 1)) || 1)
      );
      this.txTotalCount = Number.isFinite(total) ? total : items.length;
      this.txPage = Number.isFinite(currentPage) && currentPage > 0 ? currentPage : page;
      this.txLimit = Number.isFinite(currentLimit) && currentLimit > 0 ? currentLimit : limit;
      this.txTotalPages = Number.isFinite(totalPages) && totalPages > 0 ? totalPages : 1;
    };

    try {
      let params = new HttpParams()
        .set('cashier_session_id', String(session.id))
        .set('page', String(page))
        .set('limit', String(limit));
      if (cashierId) {
        params = params.set('cashier_id', String(cashierId));
      }
      let list: any[] = [];
      let rawResponse: any = null;
      try {
        rawResponse = await firstValueFrom(this.http.get<any>(baseUrl, { params, headers }));
        list = extractList(rawResponse);
      } catch {
        if (cashierId) {
          const fallbackParams = new HttpParams()
            .set('cashier_id', String(cashierId))
            .set('page', String(page))
            .set('limit', String(limit));
          rawResponse = await firstValueFrom(this.http.get<any>(baseUrl, { params: fallbackParams, headers }));
          list = extractList(rawResponse);
        }
      }

      if (list.length === 0 && cashierId && !rawResponse) {
        try {
          const fallbackParams = new HttpParams()
            .set('cashier_id', String(cashierId))
            .set('page', String(page))
            .set('limit', String(limit));
          rawResponse = await firstValueFrom(this.http.get<any>(baseUrl, { params: fallbackParams, headers }));
          list = extractList(rawResponse);
        } catch {
          // ignore fallback error
        }
      }

      const matchingBySession = list.filter(
        t => t?.cashier_session_id !== undefined && t?.cashier_session_id !== null && Number(t.cashier_session_id) === Number(session.id)
      );
      this.sessionTransactions = matchingBySession.length > 0 || list.some(t => t?.cashier_session_id != null)
        ? matchingBySession
        : list;
      applyPaginationMeta(rawResponse, this.sessionTransactions);
    } catch (err: any) {
      console.error('❌ Error loading session transactions:', err);
      this.transactionsError = err?.error?.message || 'Failed to load transactions for this session.';
      this.toastyService?.error?.(this.transactionsError ?? 'Failed to load session transactions');
    } finally {
      this.isLoadingTransactions = false;
    }
  }

  toggleTransactionDetails(tx: any): void {
    if (!tx?.id) return;
    this.expandedTransactionId = this.expandedTransactionId === tx.id ? null : tx.id;
  }
}
