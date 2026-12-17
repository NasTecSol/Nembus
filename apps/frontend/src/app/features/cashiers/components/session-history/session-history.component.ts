import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { StoreService } from '../../../../core/services/store.service';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { environment } from '../../../../../environments/environment';
import { CurrencyService } from '../../../../core/services/currency.service';

interface HistoricalSessionRow {
  id: string;
  sessionNumber: string;
  cashierId: number;
  cashierCode: string;
  userId: number;
  username: string;
  email: string;
  openedAt: string;
  closedAt: string | null;
  openingBalance: number;
  closingBalance: number | null;
  expectedBalance: number | null;
  variance: number | null;
  totalSales: number;
  transactionCount: number;
  status: 'open' | 'closed';
  closingNote?: string;
  metadata?: any;
}

interface CashDenominationRow {
  type: string;
  count: number;
  label: string;
  subtotal: number;
  denomination: number;
}

@Component({
  selector: 'app-session-history',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './session-history.component.html',
  styleUrl: './session-history.component.scss'
})
export class SessionHistoryComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  public selectedStore: any = null;
  public historicalSessions: HistoricalSessionRow[] = [];
  public filteredSessions: HistoricalSessionRow[] = [];
  public searchKeyword: string = '';
  public statusFilter: string = 'all';
  public isLoading: boolean = false;
  
  // Cashiers filter state
  public cashiersList: any[] = [];
  public selectedCashierId: number | 'all' = 'all';
  public dateFilter: string = 'all'; // all, today, yesterday, last7, last30

  // Details Modal State
  public selectedSession: HistoricalSessionRow | null = null;
  public denominationFilter: 'all' | 'note' | 'coin' = 'all';
  private readonly uomNames = new Map<number, string>();
  private readonly pendingUomLoads = new Set<number>();
  private readonly failedUomLoads = new Set<number>();

  private storeSub: Subscription | null = null;

  constructor(
    private storeService: StoreService,
    private http: HttpClient,
    private router: Router,
    private cashierSessionService: CashierSessionService
  ) {}

  ngOnInit(): void {
    this.storeSub = this.storeService.storeData$.subscribe(store => {
      this.selectedStore = store;
      if (store && store.id) {
        this.cashiersList = [];
        this.selectedCashierId = 'all';
        this.loadSessionHistory(store.id);
      } else {
        this.historicalSessions = [];
        this.filteredSessions = [];
        this.cashiersList = [];
      }
    });
  }

  ngOnDestroy(): void {
    if (this.storeSub) {
      this.storeSub.unsubscribe();
    }
  }

  async loadStoreCashiers(storeId: number): Promise<void> {
    try {
      const usersUrl = `${environment.baseUrl}/api/users/store/${storeId}`;
      const usersRes: any = await this.http.get(usersUrl).toPromise();
      const users = Array.isArray(usersRes) ? usersRes : (usersRes?.data || usersRes?.users || []);
      const userMap = new Map<any, any>(users.map((u: any) => [u.id, u]));

      const cashiersUrl = `${environment.baseUrl}/api/cashiers/store/${storeId}`;
      const cashiersRes: any = await this.http.get(cashiersUrl).toPromise();
      const cashiers = Array.isArray(cashiersRes) ? cashiersRes : (cashiersRes?.data || []);

      this.cashiersList = cashiers.map((c: any) => {
        const u = userMap.get(c.user_id) as any;
        return {
          ...c,
          username: u ? u.username : `User #${c.user_id}`
        };
      });
    } catch (e) {
      console.warn('Error loading store cashiers for filter:', e);
      this.cashiersList = [];
    }
  }

  async loadSessionHistory(storeId: number): Promise<void> {
    this.isLoading = true;
    this.historicalSessions = [];
    this.filteredSessions = [];

    // Calculate start/end date strings if filter is active
    let startDate: string | undefined = undefined;
    let endDate: string | undefined = undefined;

    if (this.dateFilter !== 'all') {
      const today = new Date();
      const formatYmd = (d: Date) => d.toISOString().split('T')[0];

      // To capture the whole day, the query needs end_date to be set to the start of the next day.
      if (this.dateFilter === 'today') {
        const tomorrow = new Date(today);
        tomorrow.setDate(today.getDate() + 1);
        startDate = formatYmd(today);
        endDate = formatYmd(tomorrow);
      } else if (this.dateFilter === 'yesterday') {
        const yest = new Date(today);
        yest.setDate(today.getDate() - 1);
        startDate = formatYmd(yest);
        endDate = formatYmd(today);
      } else if (this.dateFilter === 'last7') {
        const d7 = new Date(today);
        d7.setDate(today.getDate() - 7);
        const tomorrow = new Date(today);
        tomorrow.setDate(today.getDate() + 1);
        startDate = formatYmd(d7);
        endDate = formatYmd(tomorrow);
      } else if (this.dateFilter === 'last30') {
        const d30 = new Date(today);
        d30.setDate(today.getDate() - 30);
        const tomorrow = new Date(today);
        tomorrow.setDate(today.getDate() + 1);
        startDate = formatYmd(d30);
        endDate = formatYmd(tomorrow);
      }
    }

    try {
      if (this.cashiersList.length === 0) {
        await this.loadStoreCashiers(storeId);
      }

      let sessions: any[] = [];

      if (this.selectedCashierId === 'all') {
        const promises = this.cashiersList.map(async (cashier) => {
          try {
            const data = await this.cashierSessionService.getCashierSessionHistory(cashier.id, startDate, endDate);
            return data.map(s => {
              const meta = this.decodeMetadata(s.metadata);
              return {
                id: s.id || s.session_id,
                sessionNumber: s.session_number || `SES-${s.id}`,
                cashierId: cashier.id,
                cashierCode: cashier.cashier_code,
                userId: cashier.user_id,
                username: s.cashier_name || cashier.username,
                email: cashier.email || '',
                openedAt: s.opening_time || s.opened_at,
                closedAt: s.closing_time || s.closed_at,
                openingBalance: parseFloat(s.opening_balance) || 0,
                closingBalance: s.closing_balance !== null ? parseFloat(s.closing_balance) : null,
                expectedBalance: s.expected_balance !== null ? parseFloat(s.expected_balance) : null,
                variance: s.variance !== null ? parseFloat(s.variance) : null,
                totalSales: this.getSessionSales(s, meta),
                transactionCount: Number(s.transaction_count) || Number(meta?.total_orders) || meta?.orders?.length || 0,
                status: s.status || 'closed',
                closingNote: meta?.closing_note || s.closing_note || '',
                metadata: meta
              };
            });
          } catch (e) {
            console.warn(`Error loading sessions for cashier ${cashier.id}:`, e);
            return [];
          }
        });

        const results = await Promise.all(promises);
        sessions = results.flat();
      } else {
        const cashier = this.cashiersList.find(c => c.id === Number(this.selectedCashierId));
        if (cashier) {
          try {
            const data = await this.cashierSessionService.getCashierSessionHistory(cashier.id, startDate, endDate);
            sessions = data.map(s => {
              const meta = this.decodeMetadata(s.metadata);
              return {
                id: s.id || s.session_id,
                sessionNumber: s.session_number || `SES-${s.id}`,
                cashierId: cashier.id,
                cashierCode: cashier.cashier_code,
                userId: cashier.user_id,
                username: s.cashier_name || cashier.username,
                email: cashier.email || '',
                openedAt: s.opening_time || s.opened_at,
                closedAt: s.closing_time || s.closed_at,
                openingBalance: parseFloat(s.opening_balance) || 0,
                closingBalance: s.closing_balance !== null ? parseFloat(s.closing_balance) : null,
                expectedBalance: s.expected_balance !== null ? parseFloat(s.expected_balance) : null,
                variance: s.variance !== null ? parseFloat(s.variance) : null,
                totalSales: this.getSessionSales(s, meta),
                transactionCount: Number(s.transaction_count) || Number(meta?.total_orders) || meta?.orders?.length || 0,
                status: s.status || 'closed',
                closingNote: meta?.closing_note || s.closing_note || '',
                metadata: meta
              };
            });
          } catch (e) {
            console.error(`Error loading sessions for cashier ${cashier.id}:`, e);
          }
        }
      }

      this.historicalSessions = sessions.sort((a, b) => new Date(b.openedAt || b.opened_at).getTime() - new Date(a.openedAt || a.opened_at).getTime());
      this.applyFilter();
    } catch (error) {
      console.error('Error loading session history:', error);
    } finally {
      this.isLoading = false;
    }
  }

  onCashierChange(): void {
    if (this.selectedStore && this.selectedStore.id) {
      this.loadSessionHistory(this.selectedStore.id);
    }
  }

  onDateChange(): void {
    if (this.selectedStore && this.selectedStore.id) {
      this.loadSessionHistory(this.selectedStore.id);
    }
  }

  applyFilter(): void {
    const keyword = this.searchKeyword.toLowerCase().trim();
    let result = [...this.historicalSessions];

    // Status filter
    if (this.statusFilter !== 'all') {
      result = result.filter(s => s.status === this.statusFilter);
    }

    // Keyword filter
    if (keyword) {
      result = result.filter(s => 
        s.cashierCode.toLowerCase().includes(keyword) ||
        s.username.toLowerCase().includes(keyword) ||
        s.sessionNumber.toLowerCase().includes(keyword)
      );
    }

    this.filteredSessions = result;
  }

  showDetails(session: HistoricalSessionRow): void {
    this.selectedSession = session;
    this.denominationFilter = 'all';
    this.loadSessionUoms(session);
  }

  closeDetails(): void {
    this.selectedSession = null;
  }

  formatDate(dateStr?: string | null): string {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }

  formatTime(dateStr?: string | null): string {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  formatDateTimeFull(dateStr?: string | null): string {
    if (!dateStr) return '';
    return `${this.formatDate(dateStr)} ${this.formatTime(dateStr)}`;
  }

  decodeMetadata(metadata: any): any {
    if (!metadata) return {};
    if (typeof metadata === 'object') return metadata;
    if (typeof metadata !== 'string') return {};
    try {
      return JSON.parse(metadata);
    } catch {
      try { return JSON.parse(atob(metadata)); }
      catch { console.warn('Failed to parse session metadata:', metadata); return {}; }
    }
  }

  get sessionCurrency(): string {
    return this.selectedSession?.metadata?.currency || this.currencyService.code;
  }

  get denominationRows(): CashDenominationRow[] {
    const metadata = this.selectedSession?.metadata;
    if (!metadata) return [];
    const rows: CashDenominationRow[] = Array.isArray(metadata.denominations_breakdown)
      ? metadata.denominations_breakdown.map((row: any) => ({
          type: String(row.type || 'note').toLowerCase(),
          count: Number(row.count) || 0,
          label: row.label || `${row.denomination} ${this.sessionCurrency}`,
          subtotal: Number(row.subtotal) || (Number(row.count) || 0) * (Number(row.denomination) || 0),
          denomination: Number(row.denomination) || 0
        }))
      : Object.entries(metadata.cash_denominations || {}).map(([value, count]) => ({
          type: 'note', count: Number(count) || 0, label: `${value} ${this.sessionCurrency}`,
          subtotal: (Number(value) || 0) * (Number(count) || 0), denomination: Number(value) || 0
        }));
    return rows.filter(row => row.count > 0).sort((a, b) => b.denomination - a.denomination);
  }

  get filteredDenominations(): CashDenominationRow[] {
    if (this.denominationFilter === 'all') return this.denominationRows;
    return this.denominationRows.filter(row => row.type === this.denominationFilter);
  }

  get countedCashTotal(): number {
    const total = Number(this.selectedSession?.metadata?.counted_cash_total);
    return Number.isFinite(total) ? total : this.denominationRows.reduce((sum, row) => sum + row.subtotal, 0);
  }

  get denominationPieceCount(): number {
    return this.denominationRows.reduce((sum, row) => sum + row.count, 0);
  }

  get sessionOrders(): any[] {
    const orders = this.selectedSession?.metadata?.orders;
    return Array.isArray(orders) ? orders : [];
  }

  getUnitName(unitId: number | string | null | undefined): string {
    const id = Number(unitId);
    if (!Number.isFinite(id) || id <= 0) return '';
    return this.uomNames.get(id) || (this.failedUomLoads.has(id) ? 'Unit unavailable' : 'Loading unit…');
  }

  private loadSessionUoms(session: HistoricalSessionRow): void {
    const ids = new Set<number>();
    for (const order of session.metadata?.orders || []) {
      for (const item of order.items || []) {
        const id = Number(item.unit_id);
        if (Number.isFinite(id) && id > 0 && !this.uomNames.has(id) && !this.pendingUomLoads.has(id)) ids.add(id);
      }
    }
    for (const id of ids) {
      this.pendingUomLoads.add(id);
      this.http.get<any>(`${environment.baseUrl}/api/uoms/${id}`).subscribe({
        next: response => {
          const uom = response?.data || response?.uom || response;
          const name = uom?.name || uom?.uom_name || uom?.unit_name || uom?.code || uom?.uom_code;
          if (name) this.uomNames.set(id, String(name));
          else this.failedUomLoads.add(id);
          this.pendingUomLoads.delete(id);
        },
        error: error => {
          console.warn(`Could not load UOM ${id} for session details:`, error);
          this.failedUomLoads.add(id);
          this.pendingUomLoads.delete(id);
        }
      });
    }
  }

  getSessionSales(session: any, metadata: any): number {
    const orders = Array.isArray(metadata?.orders) ? metadata.orders : [];
    if (orders.length) {
      return orders.reduce((total: number, order: any) => {
        const orderTotal = Number(order.total_amount);
        if (Number.isFinite(orderTotal)) return total + orderTotal;
        const itemTotal = Array.isArray(order.items)
          ? order.items.reduce((sum: number, item: any) => sum + (Number(item.line_total) || 0), 0)
          : 0;
        return total + itemTotal;
      }, 0);
    }
    return Number(session.total_sales) || 0;
  }

  goBack(): void {
    this.router.navigate(['/dashboard/cashiers/list']);
  }

  generateZReport(session: HistoricalSessionRow | null): void {
    if (!session) return;
    this.router.navigate(['/reports/inventory/z-report'], {
      state: {
        session_id: session.id,
        cashier_id: session.cashierId
      }
    });
  }
}
