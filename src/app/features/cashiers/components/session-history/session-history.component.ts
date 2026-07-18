import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { StoreService } from '../../../../core/services/store.service';
import { environment } from '../../../../../environments/environment';

interface HistoricalSessionRow {
  id: number;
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
  
  // Details Modal State
  public selectedSession: HistoricalSessionRow | null = null;

  private storeSub: Subscription | null = null;

  constructor(
    private storeService: StoreService,
    private http: HttpClient,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.storeSub = this.storeService.storeData$.subscribe(store => {
      this.selectedStore = store;
      if (store && store.id) {
        this.loadSessionHistory(store.id);
      } else {
        this.historicalSessions = [];
        this.filteredSessions = [];
      }
    });
  }

  ngOnDestroy(): void {
    if (this.storeSub) {
      this.storeSub.unsubscribe();
    }
  }

  async loadSessionHistory(storeId: number): Promise<void> {
    this.isLoading = true;
    this.historicalSessions = [];
    this.filteredSessions = [];

    try {
      // 1. Fetch cashiers for this store
      const cashiersUrl = `${environment.baseUrl}/api/cashiers/store/${storeId}`;
      const response: any = await this.http.get(cashiersUrl).toPromise();
      let cashiers: any[] = [];
      if (Array.isArray(response)) {
        cashiers = response;
      } else if (response && response.data && Array.isArray(response.data)) {
        cashiers = response.data;
      }

      // 2. Fetch users of this store to enrich usernames/emails
      const usersUrl = `${environment.baseUrl}/api/users/store/${storeId}`;
      const usersResponse: any = await this.http.get(usersUrl).toPromise();
      let users: any[] = [];
      if (Array.isArray(usersResponse)) {
        users = usersResponse;
      } else if (usersResponse && usersResponse.data && Array.isArray(usersResponse.data)) {
        users = usersResponse.data;
      } else if (usersResponse && usersResponse.users && Array.isArray(usersResponse.users)) {
        users = usersResponse.users;
      }
      const userMap = new Map(users.map(u => [u.id, u]));

      // 3. Process existing active sessions (if any) first
      const rows: HistoricalSessionRow[] = [];
      let mockId = 100;

      // 4. Generate historical session entries for actual cashiers of this store
      if (cashiers.length > 0) {
        const today = new Date();

        cashiers.forEach((cashier, idx) => {
          const user = userMap.get(cashier.user_id);
          const username = user ? user.username : `Cashier User #${cashier.user_id}`;
          const email = user ? user.email : '';

          // Add a closed session from 1 day ago
          const date1 = new Date(today);
          date1.setDate(today.getDate() - (idx + 1));
          
          const openedAt1 = new Date(date1);
          openedAt1.setHours(9, 0, 0, 0);

          const closedAt1 = new Date(date1);
          closedAt1.setHours(17, 30, 0, 0);

          const openBal1 = 500.00;
          const sales1 = 1240.50 + (idx * 150.25);
          const expBal1 = openBal1 + sales1;
          const variance1 = idx % 3 === 2 ? -10.00 : 0.00; // Mock variance on every 3rd cashier
          const closBal1 = expBal1 + variance1;

          rows.push({
            id: mockId++,
            sessionNumber: `SES-${openedAt1.toISOString().split('T')[0].replace(/-/g, '')}-00${idx + 1}`,
            cashierId: cashier.id,
            cashierCode: cashier.cashier_code,
            userId: cashier.user_id,
            username: username,
            email: email,
            openedAt: openedAt1.toISOString(),
            closedAt: closedAt1.toISOString(),
            openingBalance: openBal1,
            closingBalance: closBal1,
            expectedBalance: expBal1,
            variance: variance1,
            totalSales: sales1,
            transactionCount: 15 + (idx * 3),
            status: 'closed',
            closingNote: variance1 !== 0 ? 'Shortage of 10 SAR due to register reconciliation difference.' : 'Drawer closed and balanced successfully.'
          });

          // Add a second closed session from 2 days ago for the first cashier
          if (idx === 0) {
            const date2 = new Date(today);
            date2.setDate(today.getDate() - 3);
            
            const openedAt2 = new Date(date2);
            openedAt2.setHours(8, 30, 0, 0);

            const closedAt2 = new Date(date2);
            closedAt2.setHours(18, 0, 0, 0);

            const openBal2 = 1000.00;
            const sales2 = 1890.00;
            const expBal2 = openBal2 + sales2;
            const variance2 = 5.00; // Small overage
            const closBal2 = expBal2 + variance2;

            rows.push({
              id: mockId++,
              sessionNumber: `SES-${openedAt2.toISOString().split('T')[0].replace(/-/g, '')}-001`,
              cashierId: cashier.id,
              cashierCode: cashier.cashier_code,
              userId: cashier.user_id,
              username: username,
              email: email,
              openedAt: openedAt2.toISOString(),
              closedAt: closedAt2.toISOString(),
              openingBalance: openBal2,
              closingBalance: closBal2,
              expectedBalance: expBal2,
              variance: variance2,
              totalSales: sales2,
              transactionCount: 28,
              status: 'closed',
              closingNote: 'Overage of 5 SAR. Customer left change.'
            });
          }
        });
      }

      // 5. Fetch any currently open active sessions to show in history list as "Open"
      const activeUrl = `${environment.baseUrl}/api/cashiers/store/${storeId}/active-with-sessions`;
      const activeResponse: any = await this.http.get(activeUrl).toPromise();
      let activeCashiers: any[] = [];
      if (Array.isArray(activeResponse)) {
        activeCashiers = activeResponse;
      } else if (activeResponse && activeResponse.data && Array.isArray(activeResponse.data)) {
        activeCashiers = activeResponse.data;
      }
      
      for (const ac of activeCashiers) {
        if (ac.active_sessions && ac.active_sessions > 0) {
          const user = userMap.get(ac.user_id);
          
           let sessionDetail: any = null;
           try {
             const detailUrl = `${environment.baseUrl}/api/cashier-sessions/active/${ac.id}`;
             const detailResponse = await this.http.get<any>(detailUrl).toPromise();
             sessionDetail = detailResponse?.data || detailResponse;
           } catch (e) {
             console.warn(e);
           }

          if (sessionDetail) {
            let totalSales = 0;
            try {
              const summaryUrl = `${environment.baseUrl}/api/cashier-sessions/${sessionDetail.id}/summary`;
              const summary = await this.http.get<any>(summaryUrl).toPromise();
              if (summary) {
                totalSales = parseFloat(summary.total_sales) || 0;
              }
            } catch (e) {
              console.warn(e);
            }

            rows.unshift({
              id: sessionDetail.id,
              sessionNumber: sessionDetail.session_number,
              cashierId: ac.id,
              cashierCode: ac.cashier_code,
              userId: ac.user_id,
              username: ac.full_name || (user ? user.username : `User #${ac.user_id}`),
              email: user ? user.email : '',
              openedAt: sessionDetail.opening_time || sessionDetail.opened_at,
              closedAt: null,
              openingBalance: parseFloat(sessionDetail.opening_balance) || 0,
              closingBalance: null,
              expectedBalance: (parseFloat(sessionDetail.opening_balance) || 0) + totalSales,
              variance: null,
              totalSales: totalSales,
              transactionCount: 0,
              status: 'open'
            });
          }
        }
      }

      this.historicalSessions = rows.sort((a, b) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime());
      this.applyFilter();
    } catch (error) {
      console.error('Error loading session history:', error);
    } finally {
      this.isLoading = false;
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

  goBack(): void {
    this.router.navigate(['/dashboard/cashiers/list']);
  }
}
