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

interface ActiveSessionRow {
  cashierId: number;
  cashierCode: string;
  userId: number;
  username: string;
  email: string;
  sessionId: number;
  sessionNumber: string;
  openingTime: string;
  openingBalance: number;
  expectedBalance: number;
  posTerminalId: number | string;
}

@Component({
  selector: 'app-active-sessions',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './active-sessions.component.html',
  styleUrl: './active-sessions.component.scss'
})
export class ActiveSessionsComponent implements OnInit, OnDestroy {
  public selectedStore: any = null;
  public activeSessions: ActiveSessionRow[] = [];
  public filteredSessions: ActiveSessionRow[] = [];
  public searchKeyword: string = '';
  public isLoading: boolean = false;
  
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

  async loadActiveSessions(storeId: number): Promise<void> {
    this.isLoading = true;
    this.activeSessions = [];
    this.filteredSessions = [];
    
    try {
      // 1. Fetch active cashiers with sessions
      const cashiersUrl = `${environment.baseUrl}/api/cashiers/store/${storeId}/active-with-sessions`;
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

      // 3. Process sessions
      const rows: ActiveSessionRow[] = [];
      for (const c of cashiers) {
        if (c.active_sessions && c.active_sessions > 0) {
          const user = userMap.get(c.user_id);
          
          let sessionDetail: any = null;
          try {
            const detailUrl = `${environment.baseUrl}/api/cashier-sessions/active/${c.id}`;
            const detailResponse = await this.http.get<any>(detailUrl).toPromise();
            sessionDetail = detailResponse?.data || detailResponse;
          } catch (e) {
            console.warn('Could not fetch active session for cashier', c.id, e);
          }

          if (sessionDetail) {
            // Get session summary details dynamically
            let expectedBalance = parseFloat(sessionDetail.opening_balance) || 0;
            try {
              const summaryUrl = `${environment.baseUrl}/api/cashier-sessions/${sessionDetail.id}/summary`;
              const summary = await this.http.get<any>(summaryUrl).toPromise();
              if (summary) {
                expectedBalance = parseFloat(summary.expected_balance) || (parseFloat(sessionDetail.opening_balance) + (parseFloat(summary.total_sales) || 0));
              }
            } catch (e) {
              console.warn('Could not fetch summary for session', sessionDetail.id, e);
            }

            rows.push({
              cashierId: c.id,
              cashierCode: c.cashier_code,
              userId: c.user_id,
              username: c.full_name || (user ? user.username : `User #${c.user_id}`),
              email: user ? user.email : '',
              sessionId: sessionDetail.id,
              sessionNumber: sessionDetail.session_number,
              openingTime: sessionDetail.opening_time || sessionDetail.opened_at,
              openingBalance: parseFloat(sessionDetail.opening_balance) || 0,
              expectedBalance: expectedBalance,
              posTerminalId: sessionDetail.pos_terminal_id || 'N/A'
            });
          }
        }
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

  openCloseModal(session: ActiveSessionRow): void {
    this.sessionToClose = session;
    this.closingBalance = session.expectedBalance; // Pre-fill with expected balance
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

      // Reload sessions list
      if (this.selectedStore) {
        await this.loadActiveSessions(this.selectedStore.id);
      }
      this.closeCloseModal();
    } catch (error) {
      console.error('Error closing cashier session:', error);
      alert('Failed to close session. Please try again.');
    } finally {
      this.isSubmittingClose = false;
    }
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

  goBack(): void {
    this.router.navigate(['/dashboard/cashiers/list']);
  }
}
