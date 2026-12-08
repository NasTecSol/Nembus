import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { StoreService } from '../../../../core/services/store.service';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { environment } from '../../../../../environments/environment';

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

@Component({
  selector: 'app-session-history',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './session-history.component.html',
  styleUrl: './session-history.component.scss'
})
export class SessionHistoryComponent implements OnInit, OnDestroy {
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
                username: cashier.username,
                email: cashier.email || '',
                openedAt: s.opening_time || s.opened_at,
                closedAt: s.closing_time || s.closed_at,
                openingBalance: parseFloat(s.opening_balance) || 0,
                closingBalance: s.closing_balance !== null ? parseFloat(s.closing_balance) : null,
                expectedBalance: s.expected_balance !== null ? parseFloat(s.expected_balance) : null,
                variance: s.variance !== null ? parseFloat(s.variance) : null,
                totalSales: parseFloat(s.total_sales) || 0,
                transactionCount: parseInt(s.transaction_count) || 0,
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
                username: cashier.username,
                email: cashier.email || '',
                openedAt: s.opening_time || s.opened_at,
                closedAt: s.closing_time || s.closed_at,
                openingBalance: parseFloat(s.opening_balance) || 0,
                closingBalance: s.closing_balance !== null ? parseFloat(s.closing_balance) : null,
                expectedBalance: s.expected_balance !== null ? parseFloat(s.expected_balance) : null,
                variance: s.variance !== null ? parseFloat(s.variance) : null,
                totalSales: parseFloat(s.total_sales) || 0,
                transactionCount: parseInt(s.transaction_count) || 0,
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
    if (!metadata || typeof metadata !== 'string') {
      return {};
    }
    try {
      const decoded = atob(metadata);
      return JSON.parse(decoded);
    } catch (e) {
      try {
        return JSON.parse(metadata);
      } catch (e2) {
        console.warn('Failed to parse session metadata:', metadata);
        return {};
      }
    }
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
