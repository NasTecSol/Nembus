import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { StoreService } from '../../../../core/services/store.service';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { environment } from '../../../../../environments/environment';
import { CurrencyService } from '../../../../core/services/currency.service';

interface ActiveSessionRow {
  cashierId: number;
  cashierCode: string;
  userId: number;
  username: string;
  email: string;
  sessionId: string;
  sessionNumber: string;
  openingTime: string;
  openingBalance: number;
  expectedBalance: number;
  salesRevenue?: number;
  transactionCount?: number;
  posTerminalId: number | string;
  summaryData?: any;
}

@Component({
  selector: 'app-active-sessions',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './active-sessions.component.html',
  styleUrl: './active-sessions.component.scss'
})
export class ActiveSessionsComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  public selectedStore: any = null;
  public activeSessions: ActiveSessionRow[] = [];
  public filteredSessions: ActiveSessionRow[] = [];
  public searchKeyword: string = '';
  public isLoading: boolean = false;
  
  // View Details Modal state
  public selectedSession: ActiveSessionRow | null = null;
  public isLoadingSummary: boolean = false;

  // Close Shift modal state
  public showCloseModal: boolean = false;
  public sessionToClose: ActiveSessionRow | null = null;
  public closingBalance: number = 0;
  public closingNote: string = '';
  public isSubmittingClose: boolean = false;

  private storeSub: Subscription | null = null;

  constructor(
    private storeService: StoreService,
    private sessionService: CashierSessionService,
    private toastyService: ToastyService,
    private http: HttpClient,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.storeSub = this.storeService.storeData$.subscribe(store => {
      this.selectedStore = store;
      if (store && store.id) {
        this.loadActiveSessions(store.id);
      } else {
        this.activeSessions = [];
        this.filteredSessions = [];
      }
    });
  }

  ngOnDestroy(): void {
    if (this.storeSub) {
      this.storeSub.unsubscribe();
    }
  }

  /**
   * Load active cashier sessions for the store using GET /api/stores/{id}/active-session
   */
  async loadActiveSessions(storeId: number): Promise<void> {
    this.isLoading = true;
    this.activeSessions = [];
    this.filteredSessions = [];
    
    try {
      // 1. Fetch store cashiers and users for enrichment mapping
      const cashiersUrl = `${environment.baseUrl}/api/cashiers/store/${storeId}`;
      const cashiersResponse: any = await this.http.get(cashiersUrl).toPromise().catch(() => []);
      let cashiersList: any[] = [];
      if (Array.isArray(cashiersResponse)) {
        cashiersList = cashiersResponse;
      } else if (cashiersResponse && Array.isArray(cashiersResponse.data)) {
        cashiersList = cashiersResponse.data;
      }
      const cashierMap = new Map(cashiersList.map(c => [c.id, c]));

      const usersUrl = `${environment.baseUrl}/api/users/store/${storeId}`;
      const usersResponse: any = await this.http.get(usersUrl).toPromise().catch(() => []);
      let usersList: any[] = [];
      if (Array.isArray(usersResponse)) {
        usersList = usersResponse;
      } else if (usersResponse && Array.isArray(usersResponse.data)) {
        usersList = usersResponse.data;
      } else if (usersResponse && Array.isArray(usersResponse.users)) {
        usersList = usersResponse.users;
      }
      const userMap = new Map(usersList.map(u => [u.id, u]));

      // 2. Fetch active sessions via GET /api/stores/{id}/active-session
      const activeSessionsUrl = `${environment.baseUrl}/api/stores/${storeId}/active-session`;
      console.log('🔵 Fetching store active sessions from API:', activeSessionsUrl);

      let sessionsData: any[] = [];
      try {
        const response: any = await this.http.get(activeSessionsUrl).toPromise();
        if (response && Array.isArray(response.data)) {
          sessionsData = response.data;
        } else if (Array.isArray(response)) {
          sessionsData = response;
        }
      } catch (err) {
        console.warn('⚠️ GET /api/stores/{id}/active-session endpoint returned error or 404, using fallback:', err);
      }

      // 3. Fallback: if active-session endpoint returns 0 items or fails, check active cashiers with sessions
      if (sessionsData.length === 0) {
        try {
          const activeCashiersUrl = `${environment.baseUrl}/api/cashiers/store/${storeId}/active-with-sessions`;
          const activeResponse: any = await this.http.get(activeCashiersUrl).toPromise();
          let activeCashiers: any[] = [];
          if (Array.isArray(activeResponse)) {
            activeCashiers = activeResponse;
          } else if (activeResponse && Array.isArray(activeResponse.data)) {
            activeCashiers = activeResponse.data;
          }

          for (const ac of activeCashiers) {
            if (ac.active_sessions && ac.active_sessions > 0) {
              try {
                const detailUrl = `${environment.baseUrl}/api/cashier-sessions/active/${ac.id}`;
                const detailResponse = await this.http.get<any>(detailUrl).toPromise();
                const sessionDetail = detailResponse?.data || detailResponse;
                if (sessionDetail) {
                  sessionsData.push({
                    ...sessionDetail,
                    session_id: sessionDetail.session_id || sessionDetail.id,
                    cashier_id: ac.id,
                    cashier_code: ac.cashier_code,
                    user_id: ac.user_id,
                    full_name: ac.full_name
                  });
                }
              } catch (e) {
                console.warn('Could not fetch session detail for cashier', ac.id, e);
              }
            }
          }
        } catch (e) {
          console.warn('Fallback active-with-sessions failed:', e);
        }
      }

      // 4. Map into ActiveSessionRow
      const rows: ActiveSessionRow[] = [];
      for (const s of sessionsData) {
        const sessionId = s.session_id || s.id;
        const cashier = cashierMap.get(s.cashier_id) || {};
        const userId = s.user_id || cashier.user_id;
        const user = userMap.get(userId) || {};

        let expectedBalance = parseFloat(s.expected_balance);
        let salesRevenue = 0;
        let transactionCount = 0;
        let summaryData = null;

        if (sessionId) {
          try {
            const summaryUrl = `${environment.baseUrl}/api/cashier-sessions/${sessionId}/summary`;
            const summaryResponse: any = await this.http.get<any>(summaryUrl).toPromise();
            summaryData = summaryResponse?.data || summaryResponse;
            if (summaryData) {
              salesRevenue = parseFloat(summaryData.total_sales || summaryData.sales_revenue || 0);
              transactionCount = summaryData.transaction_count || summaryData.total_orders || 0;
              if (isNaN(expectedBalance)) {
                expectedBalance = parseFloat(summaryData.expected_balance) || ((parseFloat(s.opening_balance) || 0) + salesRevenue);
              }
            }
          } catch (e) {
            console.warn('Could not fetch session summary for session_id:', sessionId, e);
          }
        }

        if (isNaN(expectedBalance)) {
          expectedBalance = parseFloat(s.opening_balance) || 0;
        }

        rows.push({
          cashierId: s.cashier_id,
          cashierCode: s.cashier_code || cashier.cashier_code || `CSH-0${s.cashier_id}`,
          userId: userId,
          username: s.cashier_name || s.username || s.full_name || (user ? user.username : `User #${userId}`),
          email: s.email || user.email || '',
          sessionId: sessionId,
          sessionNumber: s.session_number,
          openingTime: s.opening_time || s.opened_at || s.created_at,
          openingBalance: parseFloat(s.opening_balance) || 0,
          expectedBalance: expectedBalance,
          salesRevenue: salesRevenue,
          transactionCount: transactionCount,
          posTerminalId: s.terminal_code || s.pos_terminal_id || 'N/A',
          summaryData: summaryData
        });
      }

      this.activeSessions = rows;
      this.applyFilter();
    } catch (error) {
      console.error('Error loading active sessions:', error);
    } finally {
      this.isLoading = false;
    }
  }

  applyFilter(): void {
    const keyword = this.searchKeyword.toLowerCase().trim();
    if (!keyword) {
      this.filteredSessions = [...this.activeSessions];
    } else {
      this.filteredSessions = this.activeSessions.filter(s => 
        s.cashierCode.toLowerCase().includes(keyword) ||
        s.username.toLowerCase().includes(keyword) ||
        s.sessionNumber.toLowerCase().includes(keyword)
      );
    }
  }

  // --- Row Click & View Details Modal ---

  async showSessionDetails(session: ActiveSessionRow, event?: Event): Promise<void> {
    if (event) event.stopPropagation();

    this.selectedSession = session;

    if (!session.summaryData && session.sessionId) {
      this.isLoadingSummary = true;
      try {
        const summaryUrl = `${environment.baseUrl}/api/cashier-sessions/${session.sessionId}/summary`;
        const summaryResponse: any = await this.http.get<any>(summaryUrl).toPromise();
        const summary = summaryResponse?.data || summaryResponse;
        if (summary) {
          session.summaryData = summary;
          session.salesRevenue = parseFloat(summary.total_sales || summary.sales_revenue || 0);
          session.transactionCount = summary.transaction_count || summary.total_orders || 0;
          session.expectedBalance = parseFloat(summary.expected_balance) || (session.openingBalance + (session.salesRevenue || 0));
        }
      } catch (e) {
        console.warn('Error loading summary details:', e);
      } finally {
        this.isLoadingSummary = false;
      }
    }
  }

  closeSessionDetails(): void {
    this.selectedSession = null;
  }

  // --- Close Shift Modal ---

  openCloseModal(session: ActiveSessionRow, event?: Event): void {
    if (event) event.stopPropagation();

    this.sessionToClose = session;
    this.closingBalance = session.expectedBalance;
    this.closingNote = '';
    this.showCloseModal = true;
  }

  closeCloseModal(): void {
    this.showCloseModal = false;
    this.sessionToClose = null;
  }

  async confirmCloseSession(): Promise<void> {
    if (!this.sessionToClose) return;

    this.isSubmittingClose = true;
    try {
      const expBal = this.sessionToClose.expectedBalance;
      const actBal = this.closingBalance;
      const variance = actBal - expBal;

      await this.sessionService.closeSession(
        this.sessionToClose.sessionId,
        actBal.toFixed(2),
        expBal.toFixed(2),
        variance.toFixed(2),
        this.closingNote
      );

      this.toastyService.success(`Session ${this.sessionToClose.sessionNumber} closed successfully!`);

      if (this.selectedSession && this.selectedSession.sessionId === this.sessionToClose.sessionId) {
        this.closeSessionDetails();
      }

      if (this.selectedStore) {
        await this.loadActiveSessions(this.selectedStore.id);
      }
      this.closeCloseModal();
    } catch (error) {
      console.error('Error closing cashier session:', error);
      this.toastyService.error('Failed to close session. Please try again.');
    } finally {
      this.isSubmittingClose = false;
    }
  }

  // --- Formatting Helpers ---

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

  goBack(): void {
    this.router.navigate(['/dashboard/cashiers/list']);
  }
}
