import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpParams, HttpHeaders } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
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
  id: string;
  session_number: string;
  status: string;
  opened_at: string;
  closed_at: string;
  opening_balance: number | string;
  closing_balance: number | string;
  expected_balance: number | string;
  variance: number | string;
  cashier_id?: number;
  cashier_code?: string;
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
  session?: { id: string; number: string; status: string; opened_at: string; closed_at: string };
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
  expandedTransactionId: string | null = null;

  txPage = 1;
  txLimit = 10;
  txTotalCount = 0;
  txTotalPages = 1;

  selectedStatus: 'all' | 'open' | 'closed' = 'all';
  selectedDate = '';
  selectedCashierId: number | null = null;
  allSessionsRaw: CashierSession[] = [];

  targetSessionId: string | null = null;
  targetCashierId: number | null = null;

  private subs = new Subscription();

  constructor(
    private http: HttpClient,
    private storeService: StoreService,
    private sessionService: CashierSessionService,
    private toastyService: ToastyService,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    // Read from router navigation state (clean URL without query search string)
    const navState = history.state;
    if (navState?.session_id) {
      this.targetSessionId = String(navState.session_id).trim() || null;
    }
    if (navState?.cashier_id) {
      this.targetCashierId = Number(navState.cashier_id);
    }

    this.subs.add(
      this.route.queryParams.subscribe(params => {
        if (params['session_id']) {
          this.targetSessionId = String(params['session_id']).trim() || null;
        }
        if (params['cashier_id']) {
          this.targetCashierId = Number(params['cashier_id']);
        }
      })
    );

    // Reactively subscribe to store changes from header dropdown
    this.subs.add(
      this.storeService.storeData$.subscribe(store => {
        const newStoreId = store?.id ?? (localStorage.getItem('store_id') ? parseInt(localStorage.getItem('store_id')!, 10) : null);
        const newStoreName = store?.name || '';

        if (!newStoreId) return;

        // On initial load or when store selection changes from the header
        if (this.storeId !== newStoreId) {
          this.storeId = newStoreId;
          this.storeName = newStoreName;
          this.cashiers = [];
          this.sessions = [];
          this.allSessionsRaw = [];
          this.selectedCashier = null;
          this.selectedCashierId = null;
          this.selectedSession = null;
          this.zReport = null;
          this.error = null;
          this.loadCashiers(newStoreId);
        }
      })
    );
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  private getTenantId(): string {
    const fromCloned = localStorage.getItem('last_cloned_tenant');
    if (fromCloned) return fromCloned;
    const fromTenant = localStorage.getItem('tenantId');
    if (fromTenant) return fromTenant;
    try {
      const decoded = JSON.parse(localStorage.getItem('decoded') ?? '{}');
      return String(decoded?.organization_id ?? decoded?.user_id ?? '1');
    } catch {
      return '1';
    }
  }

  async loadCashiers(storeId: number): Promise<void> {
    try {
      const tenantId = this.getTenantId();
      const token = localStorage.getItem('token');
      const headers = new HttpHeaders({
        'x-tenant-id': tenantId,
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      });

      const url = `${environment.baseUrl}/api/cashiers/store/${storeId}`;
      const res: any = await firstValueFrom(this.http.get<any>(url, { headers }));
      let data: any[] = [];
      if (Array.isArray(res)) {
        data = res;
      } else if (res?.data && Array.isArray(res.data)) {
        data = res.data;
      } else if (res?.cashiers && Array.isArray(res.cashiers)) {
        data = res.cashiers;
      }

      // Collect unique user IDs from cashiers
      const uniqueUserIds = Array.from(
        new Set(
          data
            .map((c: any) => c.user_id)
            .filter((uid: any) => uid !== null && uid !== undefined && uid !== '')
        )
      );

      // Fetch user details for each unique user_id via GET /api/users/{id}
      const userMap = new Map<number | string, any>();
      await Promise.all(
        uniqueUserIds.map(async (userId) => {
          try {
            const userUrl = `${environment.baseUrl}/api/users/${userId}`;
            const userRes: any = await firstValueFrom(this.http.get<any>(userUrl, { headers }));
            const userObj = userRes?.data?.user || userRes?.data || userRes?.user || userRes;
            if (userObj) {
              userMap.set(userId, userObj);
              userMap.set(Number(userId), userObj);
            }
          } catch (e) {
            console.warn(`Failed to fetch user profile for user_id ${userId}:`, e);
          }
        })
      );

      // Map cashiers with user display names
      this.cashiers = data.map((c: any) => {
        const user = c.user_id ? userMap.get(c.user_id) || userMap.get(Number(c.user_id)) : null;
        const fullName = [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim();
        const displayName = fullName || user?.name || user?.username || user?.email || c.name || c.user_name || (c.user_id ? `User #${c.user_id}` : `Cashier #${c.id}`);

        return {
          id: c.id,
          user_id: c.user_id,
          name: displayName,
          code: c.code ?? c.cashier_code ?? `CSH-${String(c.id).padStart(3, '0')}`,
          assignedUser: user ? {
            username: user.username,
            email: user.email,
            employee_code: user.employee_code
          } : undefined
        };
      });

      if (this.targetCashierId) {
        const matched = this.cashiers.find(c => c.id === this.targetCashierId);
        if (matched) {
          this.selectCashier(matched);
          return;
        }
      }

      if (this.cashiers.length > 0) {
        this.selectCashier(this.cashiers[0]);
      }
    } catch (err: any) {
      console.error('❌ Error loading cashiers:', err);
      this.error = 'Failed to load cashiers. Please try again.';
      this.toastyService?.error?.('Failed to load cashiers');
    }
  }

  onCashierSelectChange(cashierValue: string): void {
    const cashierId = Number(cashierValue);
    const cashier = this.cashiers.find(c => c.id === cashierId);
    if (cashier) {
      this.selectCashier(cashier);
    }
  }

  selectCashier(cashier: Cashier): void {
    this.selectedCashier = cashier;
    this.selectedCashierId = cashier.id;
    this.selectedSession = null;
    this.zReport = null;
    this.error = null;
    this.loadSessions(cashier.id);
  }

  get todayIsoString(): string {
    return new Date().toISOString().split('T')[0];
  }

  async loadSessions(cashierId: number): Promise<void> {
    this.isLoadingSessions = true;
    this.error = null;
    try {
      const cashier = this.cashiers.find(c => c.id === cashierId);
      const startDate = this.selectedDate ? this.selectedDate : undefined;
      const endDate = this.selectedDate ? this.selectedDate : undefined;
      const status = this.selectedStatus;

      const sessions = await this.sessionService.getCashierSessionHistory(
        cashierId,
        startDate,
        endDate,
        status
      );

      const rawList = (sessions || []).map((s: any) => ({
        id: String(s.id || s.session_id || ''),
        session_number: s.session_number || `SES-${s.id}`,
        status: s.status || 'closed',
        opened_at: s.opening_time || s.opened_at || s.created_at || '',
        closed_at: s.closing_time || s.closed_at || '',
        opening_balance: s.opening_balance,
        closing_balance: s.closing_balance,
        expected_balance: s.expected_balance,
        variance: s.variance,
        cashier_id: cashier?.id,
        cashier_code: cashier?.code,
        cashier_name: cashier?.name,
        terminal_name: s.terminal_name
      }));

      // Sort newest first using parsed UTC time
      rawList.sort((a, b) => {
        const tA = this.parseUtcDate(a.opened_at)?.getTime() || 0;
        const tB = this.parseUtcDate(b.opened_at)?.getTime() || 0;
        return tB - tA;
      });

      this.allSessionsRaw = rawList;
      this.sessions = rawList;

      // Auto-select session if targetSessionId query param was provided
      if (this.targetSessionId) {
        const targetId = String(this.targetSessionId).trim();
        const matched = this.sessions.find(s => String(s.id ?? '').trim() === targetId);
        if (matched) {
          this.onSelectSession(matched);
        }
      }
    } catch (err: any) {
      console.error('❌ Error loading sessions:', err);
      this.allSessionsRaw = [];
      this.sessions = [];
      this.error = 'Failed to load sessions.';
    } finally {
      this.isLoadingSessions = false;
    }
  }

  onStatusChange(status: 'all' | 'open' | 'closed'): void {
    this.selectedStatus = status;
    if (this.selectedCashierId) {
      this.loadSessions(this.selectedCashierId);
    }
  }

  onDateChange(date: string): void {
    this.selectedDate = (date || '').trim();
    if (this.selectedCashierId) {
      this.loadSessions(this.selectedCashierId);
    }
  }

  showAllDates(): void {
    this.selectedDate = '';
    if (this.selectedCashierId) {
      this.loadSessions(this.selectedCashierId);
    }
  }

  todayOnly(): void {
    this.selectedDate = this.todayIsoString;
    if (this.selectedCashierId) {
      this.loadSessions(this.selectedCashierId);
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

  parseUtcDate(utcString: string | undefined | null): Date | null {
    if (!utcString) return null;
    let s = String(utcString).trim();
    if (!s) return null;

    // Convert SQL space format "YYYY-MM-DD HH:mm:ss" to ISO "YYYY-MM-DDTHH:mm:ss"
    if (s.includes(' ') && !s.includes('T')) {
      s = s.replace(' ', 'T');
    }

    // Append 'Z' only if string lacks timezone indicator (Z, +HH:MM, or -HH:MM)
    const hasTimezone = /[Zz]$|[+-]\d{2}(:\d{2})?$/.test(s);
    const normalized = hasTimezone ? s : `${s}Z`;

    const d = new Date(normalized);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  formatDate(iso: string | null | undefined): string {
    const d = this.parseUtcDate(iso);
    if (!d) return iso ? String(iso) : '--';
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  formatTime(iso: string | null | undefined): string {
    const d = this.parseUtcDate(iso);
    if (!d) return '--';
    return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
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
    const start = this.parseUtcDate(opened);
    if (!start) return '--';
    const end = closed ? this.parseUtcDate(closed) : new Date();
    if (!end) return '--';

    const diffMs = end.getTime() - start.getTime();
    if (diffMs < 0) return '0h 0m';

    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${minutes}m`;
  }

  get totalSessionCount(): number {
    return this.sessions.length;
  }

  totalTransactionCount(): number {
    if (!this.zReport?.payments) return 0;
    return this.zReport.payments.reduce((a, b) => a + (parseFloat(String(b.payment_count)) || 0), 0);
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
    const d = this.parseUtcDate(iso);
    if (!d) return iso ? String(iso) : '--';
    const datePart = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const timePart = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    return `${datePart}, ${timePart}`;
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
    if (!this.zReport) {
      this.toastyService?.warning?.('Select a closed session first to export its Z-Report.');
      return;
    }
    const rows: Array<[string, string]> = [
      ['Session Number', this.zReport.session?.number || this.selectedSession?.session_number || ''],
      ['Status', this.zReport.session?.status || this.selectedSession?.status || ''],
      ['Store', this.zReport.store?.name || this.storeName || ''],
      ['Cashier', this.zReport.cashier?.name || this.selectedSession?.cashier_name || ''],
      ['Currency', this.zReport.currency || 'SAR'],
      ['Transactions', String(this.zReport.sales?.transaction_count ?? 0)],
      ['Net Sales Excl. Tax', String(this.zReport.net?.sales_excluding_tax ?? this.zReport.sales?.after_discount_excluding_tax ?? '0.00')],
      ['Tax (VAT)', String(this.zReport.net?.tax ?? this.zReport.sales?.tax ?? '0.00')],
      ['Total Sales Incl. Tax', String(this.zReport.net?.total_including_tax ?? this.zReport.sales?.total_including_tax ?? '0.00')],
      ['Opening Cash', String(this.zReport.drawer?.opening_cash ?? '0.00')],
      ['Recorded Expected Cash', String(this.zReport.drawer?.recorded_expected_cash ?? '0.00')],
      ['Counted Closing Cash', String(this.zReport.drawer?.counted_closing_cash ?? '0.00')],
      ['Cash Variance', String(this.zReport.drawer?.variance ?? '0.00')],
    ];
    for (const p of this.zReport.payments ?? []) {
      rows.push([`Payment - ${p.method} (${p.payment_count})`, String(p.net ?? p.received ?? '0.00')]);
    }
    const csv = ['Metric,Value', ...rows.map(([k, v]) => `"${k.replace(/"/g, '""')}","${v.replace(/"/g, '""')}"`)].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `z-report-${this.zReport.session?.number || 'session'}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    this.toastyService?.success?.('Z-Report CSV downloaded');
  }

  onExportPdfClick(): void {
    if (!this.zReport) {
      this.toastyService?.warning?.('Select a session first to print/save PDF.');
      return;
    }
    window.print();
  }

  onPrintClick(): void {
    if (!this.zReport) {
      this.toastyService?.warning?.('Select a session first to print thermal slip.');
      return;
    }
    window.print();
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
        t => t?.cashier_session_id !== undefined && t?.cashier_session_id !== null && String(t.cashier_session_id ?? '').trim() === String(session.id ?? '').trim()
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
