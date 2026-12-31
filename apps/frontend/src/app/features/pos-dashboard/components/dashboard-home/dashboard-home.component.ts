import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { AuthService } from '../../../../core/services/auth.service';
import { CashierSessionModalComponent } from "../cashier-session-modal/cashier-session-modal.component";
import { CloseSessionModalComponent } from "../close-session-modal/close-session-modal.component";
import { SalesMode, StoreService } from '../../../../core/services/store.service';
import { HeaderService } from '../../../../core/services/header.service';
import { formatLocalTime, calculateDuration } from '../../../../core/utils/date-time.utils';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { NavPermissionService } from '../../../../core/services/nav-permission.service';
import { PosTransactionService } from '../../../../core/services/pos-transaction.service';
import { ProductService } from '../../../../core/services/product.service';
import { ToastrService } from 'ngx-toastr';
import { CurrencyService } from '../../../../core/services/currency.service';

interface QuickStat {
  label: string;
  value: string | number;
  change: string;
  changeType: 'up' | 'down' | 'neutral';
  icon: string;
  iconBg: string;
}

interface RecentTransaction {
  id: string;
  time: string;
  type: 'Retail' | 'Wholesale';
  customer: string;
  amount: number;
  status: 'paid' | 'on-credit';
}

interface TopSellingItem {
  name: string;
  price: number;
  quantity: number;
  image: string;
}

interface LowStockAlert {
  name: string;
  sku: string;
  quantity: number;
  threshold: number;
  severity: 'critical' | 'warning';
}

@Component({
  selector: 'app-dashboard-home',
  standalone: true,
  imports: [CommonModule, CashierSessionModalComponent, CloseSessionModalComponent, TranslateModule],
  templateUrl: './dashboard-home.component.html',
})
export class DashboardHomeComponent implements OnInit {
  public readonly currencyService = inject(CurrencyService);
 // Session info
  public sessionNumber: string = '';
  public cashierName: string = '';
  public terminalName: string = '';
  public openingBalance: number = 0;
  public sessionStartTime: string = '';
  public sessionDuration: string = '0h 0m';
  public hasActiveSession: boolean = false;
  public isCheckingSession: boolean = true;

  // Permissions
  public canAccessSessionHistory: boolean = false;
  public canActivateSession: boolean = false;
  public canAccessItems: boolean = false;
  public canAccessBills: boolean = false;
  public canAccessCashRegister: boolean = false;
  public canCloseSession: boolean = false;
  public canViewActiveSession: boolean = false;

  // Quick stats
  public quickStats: QuickStat[] = [];
  public todaysSales: number = 0;
  public transactionCount: number = 0;
  public currentCash: number = 0;
  public totalProducts: number = 0;
  public totalCustomers: number = 0;

  // Recent transactions
  public recentTransactions: RecentTransaction[] = [];
  
  // Top selling items
  public topSellingItems: TopSellingItem[] = [];
  public lowStockAlerts: LowStockAlert[] = [];

  // Modals
  public showSessionModal: boolean = false;
  public showCloseSessionModal: boolean = false;

  // Loading
  public isLoading: boolean = true;
  public isTransactionsLoading: boolean = false;
  public availableSalesModes: Array<'retail' | 'wholesale'> = [];
  public selectedSalesMode: SalesMode = 'all';
  public isRestaurantMode: boolean = false;

  private readonly productService = inject(ProductService);
  private subscriptions: Subscription[] = [];
  private durationInterval: any;

  constructor(
    private router: Router,
    private sessionService: CashierSessionService,
    private authService: AuthService,
    private storeService: StoreService,
    private headerService: HeaderService,
    private translate: TranslateService,
    private navPermission: NavPermissionService,
    private posTransactionService: PosTransactionService,
    private toasty: ToastrService
  ) {}

  async ngOnInit(): Promise<void> {
    const cashierMode = this.authService.isCashierMode();
    this.canAccessSessionHistory = this.navPermission.canViewSessionHistory() || this.navPermission.canAccessBills();
    this.canActivateSession = this.navPermission.canOpenSession() || cashierMode;
    this.canAccessItems = this.navPermission.canAccessItems();
    this.canAccessBills = this.navPermission.canAccessBills();
    this.canAccessCashRegister = this.navPermission.canAccessCashRegister();
    this.canCloseSession = this.navPermission.canAccessCloseSession() || cashierMode;
    this.canViewActiveSession = this.navPermission.canViewActiveSession() || cashierMode;
    this.isRestaurantMode = this.storeService.isRestaurantMode();
    this.subscriptions.push(
      this.storeService.isRestaurantMode$.subscribe(isRest => {
        this.isRestaurantMode = isRest;
      })
    );
    this.initializeSalesModes();
    await this.loadDashboardData();
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach(sub => sub.unsubscribe());
    if (this.durationInterval) {
      clearInterval(this.durationInterval);
    }
  }

  /**
   * Load all dashboard data
   */
  async loadDashboardData(): Promise<void> {
    this.isLoading = true;

    try {
      // 1. Load session info immediately
      // Session validation runs in the background so an unavailable session
      // endpoint cannot leave the dashboard skeleton spinning indefinitely.
      void this.loadSessionInfo();

      // 2. Initialize stats & load live catalog metrics asynchronously
      this.loadStatistics();
      this.topSellingItems = [];
      this.lowStockAlerts = [];
      this.initializeQuickStats();
      void this.loadCatalogMetrics();

    } catch (error) {
      console.error('Error loading dashboard data:', error);
    } finally {
      // Unblock the main dashboard immediately so cards and action buttons appear without delay
      this.isLoading = false;
    }

    // 4. Load recent transactions asynchronously in background
    this.loadRecentTransactions().catch(err => {
      console.error('Error loading recent transactions:', err);
    });
  }

  /**
   * Load session information
   */
  async loadSessionInfo(): Promise<void> {
    this.isCheckingSession = true;
    this.hasActiveSession = false;
    this.sessionNumber = '';
    this.sessionStartTime = '';
    this.sessionDuration = '0h 0m';

    try {
      if (!this.authService.isCashierMode()) {
        console.log('Not in cashier mode');
        return;
      }

      let session = this.sessionService.getActiveSession();
      if (!session && this.sessionService.getCashierId()) {
        session = await this.sessionService.fetchActiveSession();
      }

      if (!session) {
        this.hasActiveSession = false;
        this.currentCash = 0;
        return;
      }

      this.hasActiveSession = true;
      this.sessionNumber = session.session_number || 'N/A';
      
      // Opening balance with multi-layer fallback & NaN protection
      let balance = session.opening_balance;
      
      if (balance === undefined || balance === null || isNaN(parseFloat(String(balance)))) {
        try {
          const summary = await this.sessionService.fetchSessionSummary(session.id);
          if (summary && summary.opening_balance !== undefined && summary.opening_balance !== null) {
            balance = summary.opening_balance;
          }
        } catch (e) {
          console.warn('Could not fetch summary for opening balance:', e);
        }
      }

      const numBalance = typeof balance === 'number' ? balance : parseFloat(String(balance ?? 0));
      this.openingBalance = isNaN(numBalance) ? 0 : numBalance;
      
      // Current cash in drawer (single source of truth with header drawer badge)
      this.currentCash = this.sessionService.getDrawerAmount();
      this.subscriptions.push(
        this.sessionService.drawerAmount$.subscribe(amount => {
          this.currentCash = amount;
        })
      );

      // Session start time — backend sends UTC; convert to local time
      const startTime = session.opened_at || session.opening_time;
      if (startTime) {
        this.sessionStartTime = formatLocalTime(startTime);
      }

      // Cashier name
      this.cashierName = session.cashier_name || this.authService.getCurrentUser()?.user_login || 'Cashier';
      
      // Terminal name
      this.terminalName = session.terminal_name || `Terminal ${this.sessionService.getTerminalId()}`;

      console.log('✅ Session loaded:', session);
    } catch (err) {
      console.warn('No valid active session could be confirmed:', err);
      this.sessionService.clearSession();
      this.hasActiveSession = false;
      this.currentCash = 0;
    } finally {
      this.isCheckingSession = false;
      this.startSessionDurationUpdate();
    }
  }

  /**
   * Initialize quick stats cards
   */
  initializeQuickStats(): void {
    const code = this.currencyService.code || 'SAR';
    this.quickStats = [
      {
        label: 'POS.DASHBOARD_HOME.TOTAL_NET_PROFIT',
        value: `${code} ${this.todaysSales.toFixed(2)}`,
        change: 'Live',
        changeType: 'neutral',
        icon: 'fa-chart-line',
        iconBg: 'bg-blue-100 text-blue-600'
      },
      {
        label: 'POS.DASHBOARD_HOME.TOTAL_ORDERS',
        value: this.transactionCount,
        change: 'Today',
        changeType: 'neutral',
        icon: 'fa-shopping-cart',
        iconBg: 'bg-orange-100 text-orange-600'
      },
      {
        label: 'POS.DASHBOARD_HOME.TOTAL_PRODUCTS',
        value: this.totalProducts,
        change: 'Catalog',
        changeType: 'neutral',
        icon: 'fa-cube',
        iconBg: 'bg-green-100 text-green-600'
      },
      {
        label: 'POS.DASHBOARD_HOME.TOTAL_CUSTOMERS',
        value: this.totalCustomers,
        change: 'Session',
        changeType: 'neutral',
        icon: 'fa-users',
        iconBg: 'bg-purple-100 text-purple-600'
      }
    ];
  }

  /**
   * Load dashboard statistics
   */
  loadStatistics(): void {
    this.currentCash = this.sessionService.getDrawerAmount();
  }

  /**
   * Load recent transactions cashier-wise
   */
  async loadRecentTransactions(): Promise<void> {
    this.isTransactionsLoading = true;
    const cashierId = this.sessionService.getCashierId();
    if (!cashierId) {
      this.recentTransactions = [];
      this.todaysSales = 0;
      this.transactionCount = 0;
      this.initializeQuickStats();
      this.isTransactionsLoading = false;
      return;
    }

    // Helper to parse naive UTC strings as actual UTC and convert to local time
    const parseUtcToLocal = (dateStr: string): Date => {
      if (!dateStr) return new Date();
      let normalized = dateStr.trim();
      if (!normalized.endsWith('Z') && !normalized.includes('+') && !normalized.includes('GMT')) {
        if (normalized.includes(' ')) {
          normalized = normalized.replace(' ', 'T');
        }
        normalized = normalized + 'Z';
      }
      return new Date(normalized);
    };

    try {
      const txList = await this.posTransactionService.getTransactionsByCashierSession(cashierId);
      
      // Filter for today's transactions (local time calendar date check)
      const now = new Date();
      const todayYear = now.getFullYear();
      const todayMonth = now.getMonth();
      const todayDate = now.getDate();

      const todayTxList = txList.filter(t => {
        if (!t.transaction_date && !t.created_at) return false;
        try {
          const d = parseUtcToLocal(t.transaction_date || t.created_at);
          return d.getFullYear() === todayYear &&
                 d.getMonth() === todayMonth &&
                 d.getDate() === todayDate;
        } catch (err) {
          return false;
        }
      });

      // Sum up total amount of all today's transactions for this session
      this.todaysSales = todayTxList.reduce((sum, t) => sum + (t.total_amount || 0), 0);
      this.transactionCount = todayTxList.length;

      // Update quick stats immediately with real transaction figures
      this.initializeQuickStats();

      // Sort by transaction date descending
      todayTxList.sort((a, b) => {
        const dateA = parseUtcToLocal(a.transaction_date || a.created_at).getTime();
        const dateB = parseUtcToLocal(b.transaction_date || b.created_at).getTime();
        return dateB - dateA;
      });

      // Slice to maximum of 4 recent transactions
      const recent4 = todayTxList.slice(0, 4);

      // Fast resolve recent transactions
      const mappedRecent = await Promise.all(
        recent4.map(async (t) => {
          let formattedTime = '';
          if (t.transaction_date || t.created_at) {
            try {
              const d = parseUtcToLocal(t.transaction_date || t.created_at);
              formattedTime = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            } catch (err) {
              formattedTime = 'N/A';
            }
          }

          let orderType: 'Retail' | 'Wholesale' = 'Retail';
          if (t.transaction_type && t.transaction_type.toLowerCase() === 'wholesale') {
            orderType = 'Wholesale';
          }

          let mappedStatus: 'paid' | 'on-credit' = 'paid';
          if (t.status && t.status.toLowerCase() === 'on-credit') {
            mappedStatus = 'on-credit';
          }

          const tAny = t as any;
          let customerName = tAny.customer_name || tAny.customer?.name || tAny.metadata?.customer_name;

          // Only perform extra network request if customerName is missing AND transaction has a registered customer_id
          if ((!customerName || customerName === 'N/A') && t.customer_id) {
            try {
              const fullTx = await this.posTransactionService.getTransactionFull(t.id);
              
              const scanForCustomerName = (obj: any): string | null => {
                if (!obj || typeof obj !== 'object') return null;
                if (obj.customer_name && typeof obj.customer_name === 'string') return obj.customer_name;
                if (obj.customerName && typeof obj.customerName === 'string') return obj.customerName;
                if (Array.isArray(obj)) {
                  for (const item of obj) {
                    const name = scanForCustomerName(item);
                    if (name) return name;
                  }
                  return null;
                }
                if (obj.name && (obj.customer_code || obj.customer_type || obj.email || obj.phone)) return obj.name;
                for (const key of ['customer', 'Customer', 'customer_info', 'customer_details', 'client']) {
                  if (obj[key] && typeof obj[key] === 'object') {
                    const name = obj[key].name ?? obj[key].customer_name ?? obj[key].client_name;
                    if (name && typeof name === 'string') return name;
                  }
                }
                for (const key of Object.keys(obj)) {
                  if (key === 'lines' || key === 'transaction_lines' || key === 'products') continue;
                  if (obj[key] && typeof obj[key] === 'object') {
                    const name = scanForCustomerName(obj[key]);
                    if (name) return name;
                  }
                }
                return null;
              };

              const scannedName = scanForCustomerName(fullTx);
              if (scannedName) {
                customerName = scannedName;
              } else {
                const txAny = fullTx as any;
                customerName = txAny?.data?.customer?.name ??
                               txAny?.customer?.name ??
                               txAny?.data?.customer_name ??
                               txAny?.metadata?.customer_name ??
                               txAny?.data?.metadata?.customer_name ??
                               null;
              }
            } catch (e) {
              console.error('Error fetching customer details', e);
            }
          }

          if (!customerName || customerName === 'N/A') {
            customerName = 'Walk-in Customer';
          }

          return {
            id: t.transaction_number,
            time: formattedTime,
            customer: customerName,
            amount: t.total_amount,
            type: orderType,
            status: mappedStatus
          };
        })
      );

      this.recentTransactions = mappedRecent;
      this.totalCustomers = new Set(mappedRecent.map((tx) => tx.customer).filter(Boolean)).size;
      this.initializeQuickStats();
    } catch (error) {
      console.error('Failed to load recent transactions:', error);
      this.recentTransactions = [];
      this.todaysSales = 0;
      this.transactionCount = 0;
      this.initializeQuickStats();
    } finally {
      this.isTransactionsLoading = false;
    }
  }

  async loadCatalogMetrics(): Promise<void> {
    try {
      const storeIdStr = localStorage.getItem('store_id');
      if (!storeIdStr) return;
      const storeId = parseInt(storeIdStr, 10);
      if (!Number.isInteger(storeId) || storeId <= 0) return;
      const products = await this.productService.getProducts(storeId, 1, 100);
      this.totalProducts = products.length;
      this.lowStockAlerts = products
        .filter((p) => Number(p.stockQuantity ?? 0) <= 10)
        .slice(0, 5)
        .map((p) => ({
          name: p.name,
          sku: p.sku || p.itemNo || `#${p.id}`,
          quantity: Number(p.stockQuantity ?? 0),
          threshold: 10,
          severity: Number(p.stockQuantity ?? 0) <= 3 ? 'critical' : 'warning',
        }));
      this.initializeQuickStats();
    } catch {
      this.totalProducts = 0;
      this.lowStockAlerts = [];
    }
  }

  /**
   * Update session duration every minute
   */
  startSessionDurationUpdate(): void {
    if (this.durationInterval) {
      clearInterval(this.durationInterval);
      this.durationInterval = null;
    }

    if (!this.hasActiveSession) return;

    const session = this.sessionService.getActiveSession();
    if (!session) return;

    const startTime = session.opened_at || session.opening_time;
    if (!startTime) return;

    // Update immediately
    this.updateDuration(startTime);

    // Update every minute
    this.durationInterval = setInterval(() => {
      this.updateDuration(startTime);
    }, 60000); // 60 seconds
  }

  /**
   * Calculate and update duration
   */
  private updateDuration(startTime: string): void {
    this.sessionDuration = calculateDuration(startTime);
  }

  private initializeSalesModes(): void {
    this.availableSalesModes = this.storeService.getAvailableSalesModes();
    this.selectedSalesMode = this.storeService.getCurrentSalesMode();

    this.subscriptions.push(
      this.storeService.availableSalesModes$.subscribe(modes => {
        this.availableSalesModes = modes;
      })
    );

    this.subscriptions.push(
      this.storeService.selectedSalesMode$.subscribe(mode => {
        this.selectedSalesMode = mode;
      })
    );
  }

  /**
   * Navigation methods
   */
  navigateToItems(mode: SalesMode = this.selectedSalesMode): void {
    if (this.isRestaurantMode) {
      this.startDineIn();
      return;
    }
    this.storeService.setSalesMode(mode);
    this.headerService.setActiveTab('items');
    this.headerService.setItemViewMode('grid');
    this.router.navigate(['/dashboard/items-grid']);
  }

  startDineIn(): void {
    if (!this.canAccessItems) return;
    if (!this.hasActiveSession) {
      this.openStartSessionModal();
      return;
    }
    this.headerService.setActiveTab('items');
    this.router.navigate(['/dashboard/restaurant-tables']);
  }

  startTakeaway(): void {
    if (!this.canAccessItems) return;
    if (!this.hasActiveSession) {
      this.openStartSessionModal();
      return;
    }
    this.headerService.setActiveTab('items');
    this.router.navigate(['/dashboard/restaurant-menu'], { queryParams: { type: 'takeaway' } });
  }

  selectSalesMode(mode: SalesMode): void {
    if (!this.canAccessItems) {
      return;
    }

    if (!this.hasActiveSession) {
      this.openStartSessionModal();
      return;
    }

    this.storeService.setSalesMode(mode);
    this.headerService.setActiveTab('items');
    this.headerService.setItemViewMode('grid');
    this.router.navigate(['/dashboard/items-grid']);
  }

  hasMode(mode: 'retail' | 'wholesale'): boolean {
    return this.canAccessItems && this.availableSalesModes.includes(mode);
  }

  isModeSelected(mode: 'retail' | 'wholesale'): boolean {
    if (this.selectedSalesMode === mode) {
      return true;
    }

    if (this.selectedSalesMode === 'all' && this.availableSalesModes.length === 1) {
      return this.availableSalesModes[0] === mode;
    }

    return false;
  }

  navigateToBills(): void {
    this.router.navigate(['/dashboard/bills']);
  }

  navigateToCashCollection(): void {
    this.router.navigate(['/dashboard/cashcollection']);
  }

  /**
   * Session management
   */
  openStartSessionModal(): void {
    if (!this.canActivateSession) {
      this.toasty.warning('You do not have permission to open a cashier session. Contact your supervisor.');
      return;
    }
    this.showSessionModal = true;
  }

  openCloseSessionModal(): void {
    if (!this.canCloseSession) {
      this.toasty.warning('You do not have permission to close this cashier session. Contact your supervisor.');
      return;
    }
    this.showCloseSessionModal = true;
  }

  onSessionAction(): void {
    if (this.hasActiveSession) {
      if (!this.canCloseSession) {
        this.toasty.warning('You do not have permission to close session.');
        return;
      }
      this.openCloseSessionModal();
      return;
    }

    if (!this.canActivateSession) {
      this.toasty.warning('You do not have permission to open session.');
      return;
    }
    this.openStartSessionModal();
  }

  getSessionActionLabel(): string {
    return this.hasActiveSession
      ? this.translate.instant('POS.CLOSE_SESSION.CLOSE_SESSION_BTN')
      : this.translate.instant('POS.SESSION_MODAL.START_SESSION');
  }

  getSessionActionIcon(): string {
    return this.hasActiveSession ? 'fa-sign-out-alt' : 'fa-play-circle';
  }

  onSessionStarted(session: any): void {
    console.log('✅ Session started:', session);
    this.showSessionModal = false;
    this.loadDashboardData();
  }

  onSessionClosed(summary: any): void {
    console.log('✅ Session closed:', summary);
    // ⚠️ Do NOT close the modal here — this event fires right when summary
    // data is ready and showSummary = true is set inside the modal.
    // Closing here hides the modal before the user sees the summary screen.
    // The modal will close itself via (closed), (startNewSession), or (logout) outputs.
    this.loadDashboardData();
  }

  onStartNewSession(): void {
    this.showCloseSessionModal = false;
    window.location.reload();
  }

  onLogoutAfterClose(): void {
    this.showCloseSessionModal = false;
    this.authService.logout();
    this.sessionService.clearSession();
    this.storeService.clearStoreData();
    this.router.navigate(['/login']);
  }

  onModalCancelled(): void {
    this.showSessionModal = false;
    this.showCloseSessionModal = false;
  }

  /**
   * Utility methods
   */
  getStatusClass(status: string): string {
    return status === 'paid' 
      ? 'bg-green-100 text-green-700' 
      : 'bg-amber-100 text-amber-700';
  }

  getStatusLabel(status: string): string {
    return status === 'paid'
      ? this.translate.instant('POS.DASHBOARD.PAID')
      : this.translate.instant('POS.DASHBOARD.ON_CREDIT');
  }

  getTypeClass(type: string): string {
    return type === 'Retail'
      ? 'bg-blue-100 text-blue-700'
      : 'bg-purple-100 text-purple-700';
  }

  getLowStockSeverityClass(severity: 'critical' | 'warning'): string {
    return severity === 'critical'
      ? 'bg-red-100 text-red-700'
      : 'bg-amber-100 text-amber-700';
  }
}
