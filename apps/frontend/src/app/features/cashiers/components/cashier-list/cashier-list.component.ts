import { Component, OnInit, OnDestroy, HostListener, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { StoreService, StoreData } from '../../../../core/services/store.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { environment } from '../../../../../environments/environment';
import { CurrencyService } from '../../../../core/services/currency.service';

export interface EnrichedCashier {
  id: number;
  user_id: number;
  cashier_code: string;
  drawer_limit: string | number;
  discount_limit: string | number;
  is_active: boolean;
  store_id: number;
  metadata?: any;
  assignedUser?: {
    username: string;
    email: string;
    employee_code: string;
  };
}

@Component({
  selector: 'app-cashier-list',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './cashier-list.component.html',
  styleUrl: './cashier-list.component.scss'
})
export class CashierListComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  submenuId = 28;
  submenuName = 'Cashier List';
  submenuCode = 'cashier_list';

  private apiUrl = environment.baseUrl;
  private subscriptions: Subscription = new Subscription();

  selectedStore: StoreData | null = null;
  cashiers: EnrichedCashier[] = [];
  storeUsers: any[] = [];
  
  isLoading = false;
  searchTerm = '';
  errorMessage: string | null = null;

  // Details Overlay State
  selectedCashierForDetails: EnrichedCashier | null = null;
  isLoadingActiveSession = false;
  cashierActiveSession: any = null;
  cashierSessionHistory: any[] = [];
  isOverlayAnimating = false;

  // Edit Modal State
  showEditModal = false;
  cashierToEdit: EnrichedCashier | null = null;
  editDrawerLimit: string | number = '';
  editDiscountLimit: string | number = '';
  editIsActive = true;
  storeTerminals: any[] = [];
  editSelectedTerminalIds: number[] = [];

  // Actions Dropdown State
  activeDropdownCashierId: number | null = null;

  constructor(
    private http: HttpClient,
    private router: Router,
    private storeService: StoreService,
    private toasty: ToastyService,
    private cashierSessionService: CashierSessionService
  ) {}

  ngOnInit(): void {
    // Subscribe to store selection changes
    this.subscriptions.add(
      this.storeService.storeData$.subscribe({
        next: (store) => {
          this.selectedStore = store;
          if (store) {
            this.loadData(store.id);
          } else {
            this.cashiers = [];
          }
        },
        error: (err) => {
          console.error('Error in store selection subscription:', err);
        }
      })
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  async loadData(storeId: number): Promise<void> {
    this.isLoading = true;
    this.errorMessage = null;
    this.storeTerminals = [];
    try {
      // 1. Fetch store users first
      await this.loadStoreUsers(storeId);
      // 2. Fetch store terminals
      try {
        const terminalsUrl = `${this.apiUrl}/api/pos/stores/${storeId}/terminals`;
        const termRes: any = await this.http.get(terminalsUrl).toPromise();
        this.storeTerminals = termRes?.data || termRes || [];
      } catch (termErr) {
        console.warn('⚠️ Error loading store terminals:', termErr);
      }
      // 3. Fetch cashiers and enrich them
      await this.loadCashiers(storeId);
    } catch (error: any) {
      console.error('❌ Error loading store cashier data:', error);
      this.errorMessage = 'Failed to load cashier list. Please try again.';
      this.toasty.error(this.errorMessage);
    } finally {
      this.isLoading = false;
    }
  }

  async loadStoreUsers(storeId: number): Promise<void> {
    try {
      const url = `${this.apiUrl}/api/users/store/${storeId}`;
      const response: any = await this.http.get(url).toPromise();
      
      if (Array.isArray(response)) {
        this.storeUsers = response;
      } else if (response && response.data && Array.isArray(response.data)) {
        this.storeUsers = response.data;
      } else if (response && response.users && Array.isArray(response.users)) {
        this.storeUsers = response.users;
      } else {
        this.storeUsers = [];
      }
      console.log('✅ Loaded store users:', this.storeUsers.length);
    } catch (error) {
      console.error('❌ Error loading store users:', error);
      this.storeUsers = [];
    }
  }

  async loadCashiers(storeId: number): Promise<void> {
    const url = `${this.apiUrl}/api/cashiers/store/${storeId}`;
    const response: any = await this.http.get(url).toPromise();

    let data: any[] = [];
    if (Array.isArray(response)) {
      data = response;
    } else if (response && response.data && Array.isArray(response.data)) {
      data = response.data;
    }

    // Enrich cashiers with user details
    this.cashiers = data.map(cashier => {
      const user = this.storeUsers.find(u => u.id === cashier.user_id);
      return {
        ...cashier,
        assignedUser: user ? {
          username: user.username,
          email: user.email,
          employee_code: user.employee_code || ''
        } : undefined
      };
    });

    console.log('✅ Loaded enriched cashiers:', this.cashiers.length);
  }

  get filteredCashiers(): EnrichedCashier[] {
    if (!this.searchTerm) {
      return this.cashiers;
    }
    const term = this.searchTerm.toLowerCase().trim();
    return this.cashiers.filter(c => {
      const codeMatch = c.cashier_code?.toLowerCase().includes(term);
      const userMatch = c.assignedUser?.username?.toLowerCase().includes(term) ||
                        c.assignedUser?.email?.toLowerCase().includes(term);
      return codeMatch || userMatch;
    });
  }

  navigateToAddCashier(): void {
    this.router.navigate(['/cashiers/new']);
  }

  navigateToActiveSessions(): void {
    this.router.navigate(['/cashiers/sessions/active']);
  }

  navigateToSessionHistory(): void {
    this.router.navigate(['/cashiers/sessions/history']);
  }

  async toggleCashierStatus(cashier: EnrichedCashier): Promise<void> {
    const updatedStatus = !cashier.is_active;
    const url = `${this.apiUrl}/api/cashiers/${cashier.id}`;
    
    const previousStatus = cashier.is_active;
    cashier.is_active = updatedStatus;
    
    try {
      const payload = {
        ...cashier,
        is_active: updatedStatus
      };
      // Remove enriched properties before sending
      delete (payload as any).assignedUser;
      
      await this.http.put(url, payload).toPromise();
      this.toasty.success(`Cashier status updated to ${updatedStatus ? 'Active' : 'Inactive'}.`);
    } catch (error) {
      console.error('❌ Failed to update cashier status:', error);
      cashier.is_active = previousStatus; // Revert
      this.toasty.error('Failed to update cashier status.');
    }
  }

  async deleteCashier(cashierId: number): Promise<void> {
    if (!confirm('Are you sure you want to delete this cashier?')) {
      return;
    }
    
    const url = `${this.apiUrl}/api/cashiers/${cashierId}`;
    try {
      await this.http.delete(url).toPromise();
      this.toasty.success('Cashier deleted successfully.');
      if (this.selectedStore) {
        this.loadData(this.selectedStore.id);
      }
    } catch (error) {
      console.error('❌ Failed to delete cashier:', error);
      this.toasty.error('Failed to delete cashier.');
    }
  }

  // Action Dropdown Helpers
  toggleDropdown(cashierId: number, event: MouseEvent): void {
    event.stopPropagation();
    this.activeDropdownCashierId = this.activeDropdownCashierId === cashierId ? null : cashierId;
  }

  closeDropdowns(): void {
    this.activeDropdownCashierId = null;
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    this.closeDropdowns();
  }

  // Detail Drawer/Overlay Helpers
  async openDetails(cashier: EnrichedCashier): Promise<void> {
    this.isOverlayAnimating = false;
    this.selectedCashierForDetails = cashier;
    this.isLoadingActiveSession = true;
    this.cashierActiveSession = null;
    this.cashierSessionHistory = [];
    
    try {
      // 1. Fetch active session
      const detailUrl = `${this.apiUrl}/api/cashier-sessions/active/${cashier.id}`;
      const detailResponse: any = await this.http.get(detailUrl).toPromise();
      const sessionDetail = detailResponse?.data || detailResponse;
      if (sessionDetail && (sessionDetail.id || sessionDetail.session_id)) {
        let salesRevenue = 0;
        let transactionCount = 0;
        try {
          const summaryUrl = `${this.apiUrl}/api/cashier-sessions/${sessionDetail.id || sessionDetail.session_id}/summary`;
          const summaryRes: any = await this.http.get(summaryUrl).toPromise();
          if (summaryRes) {
            salesRevenue = parseFloat(summaryRes.total_sales) || 0;
            transactionCount = parseInt(summaryRes.transaction_count) || 0;
          }
        } catch (sumErr) {
          console.warn('Error fetching session summary details:', sumErr);
        }
        const opBal = parseFloat(sessionDetail.opening_balance) || 0;
        this.cashierActiveSession = {
          ...sessionDetail,
          id: sessionDetail.id || sessionDetail.session_id,
          opening_balance: opBal,
          salesRevenue,
          transactionCount,
          expectedBalance: opBal + salesRevenue
        };
      }
    } catch (err) {
      console.log('No active session found or error fetching active session:', err);
    } finally {
      this.isLoadingActiveSession = false;
    }

    // 2. Live session history (same CashierSessionService as session-history / Z-report)
    const rawHistory = await this.cashierSessionService.getCashierSessionHistory(cashier.id);
    const historyRows = rawHistory.map((s: any) => {
      let meta: any = {};
      if (s.metadata && typeof s.metadata === 'string') {
        try {
          meta = JSON.parse(atob(s.metadata));
        } catch (e) {
          try {
            meta = JSON.parse(s.metadata);
          } catch (e2) {}
        }
      }
      return {
        id: s.id || s.session_id,
        sessionNumber: s.session_number || `SES-${s.id}`,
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

    // If there is an active session, prepend it to history list as "Open"
    if (this.cashierActiveSession) {
      historyRows.unshift({
        id: this.cashierActiveSession.id,
        sessionNumber: this.cashierActiveSession.session_number || `SES-${new Date(this.cashierActiveSession.opening_time || this.cashierActiveSession.opened_at).toISOString().split('T')[0].replace(/-/g, '')}-ACTIVE`,
        openedAt: this.cashierActiveSession.opening_time || this.cashierActiveSession.opened_at,
        closedAt: null,
        openingBalance: this.cashierActiveSession.opening_balance,
        closingBalance: null,
        expectedBalance: this.cashierActiveSession.expectedBalance,
        variance: null,
        totalSales: this.cashierActiveSession.salesRevenue,
        transactionCount: this.cashierActiveSession.transactionCount || 0,
        status: 'open',
        closingNote: '',
        metadata: {}
      });
    }

    this.cashierSessionHistory = historyRows;
  }

  closeOverlay(): void {
    this.isOverlayAnimating = true;
    setTimeout(() => {
      this.selectedCashierForDetails = null;
      this.cashierActiveSession = null;
      this.cashierSessionHistory = [];
      this.isOverlayAnimating = false;
    }, 230); // Matches the 0.25s animation duration
  }

  // Edit Modal Helpers
  getTerminalName(terminalId: number): string {
    const term = this.storeTerminals.find(t => t.id === Number(terminalId));
    return term ? `${term.terminal_name} (${term.terminal_code})` : `Terminal #${terminalId}`;
  }

  toggleEditTerminalSelection(terminalId: number): void {
    if (this.editSelectedTerminalIds.includes(terminalId)) {
      this.editSelectedTerminalIds = this.editSelectedTerminalIds.filter(id => id !== terminalId);
    } else {
      this.editSelectedTerminalIds.push(terminalId);
    }
  }

  openEditModal(cashier: EnrichedCashier, event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
    }
    this.cashierToEdit = cashier;
    this.editDrawerLimit = cashier.drawer_limit;
    this.editDiscountLimit = cashier.discount_limit;
    this.editIsActive = cashier.is_active;
    this.editSelectedTerminalIds = cashier.metadata?.assigned_terminal_ids ? [...cashier.metadata.assigned_terminal_ids] : [];
    this.showEditModal = true;
  }

  closeEditModal(): void {
    this.showEditModal = false;
    this.cashierToEdit = null;
  }

  async saveCashierEdit(): Promise<void> {
    if (!this.cashierToEdit) return;
    
    const url = `${this.apiUrl}/api/cashiers/${this.cashierToEdit.id}`;
    const previousState = { ...this.cashierToEdit };
    
    // Update model values
    this.cashierToEdit.drawer_limit = this.editDrawerLimit;
    this.cashierToEdit.discount_limit = this.editDiscountLimit;
    this.cashierToEdit.is_active = this.editIsActive;
    this.cashierToEdit.metadata = {
      ...this.cashierToEdit.metadata,
      assigned_terminal_ids: this.editSelectedTerminalIds
    };
    
    try {
      const payload = {
        ...this.cashierToEdit
      };
      // Remove enriched properties before sending
      delete (payload as any).assignedUser;
      
      await this.http.put(url, payload).toPromise();
      this.toasty.success('Cashier updated successfully.');
      
      // Update in main cashiers list
      const idx = this.cashiers.findIndex(c => c.id === this.cashierToEdit!.id);
      if (idx !== -1) {
        this.cashiers[idx] = {
          ...this.cashiers[idx],
          drawer_limit: this.editDrawerLimit,
          discount_limit: this.editDiscountLimit,
          is_active: this.editIsActive,
          metadata: {
            ...this.cashiers[idx].metadata,
            assigned_terminal_ids: this.editSelectedTerminalIds
          }
        };
      }
      this.closeEditModal();
    } catch (error) {
      console.error('❌ Failed to update cashier:', error);
      // Revert local changes
      Object.assign(this.cashierToEdit, previousState);
      this.toasty.error('Failed to update cashier.');
    }
  }
}
