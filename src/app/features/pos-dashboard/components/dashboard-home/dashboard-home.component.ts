import { Component, OnInit } from '@angular/core';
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
 // Session info
  public sessionNumber: string = '';
  public cashierName: string = '';
  public terminalName: string = '';
  public openingBalance: number = 0;
  public sessionStartTime: string = '';
  public sessionDuration: string = '0h 0m';
  public hasActiveSession: boolean = false;

  // Permissions
  public canAccessSessionHistory: boolean = false;
  public canActivateSession: boolean = false;

  // Quick stats
  public quickStats: QuickStat[] = [];
  public todaysSales: number = 0;
  public transactionCount: number = 0;
  public currentCash: number = 0;
  public totalProducts: number = 120;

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
  public availableSalesModes: Array<'retail' | 'wholesale'> = [];
  public selectedSalesMode: SalesMode = 'all';

  private subscriptions: Subscription[] = [];
  private durationInterval: any;

  constructor(
    private router: Router,
    private sessionService: CashierSessionService,
    private authService: AuthService,
    private storeService: StoreService,
    private headerService: HeaderService,
    private translate: TranslateService,
    private navPermission: NavPermissionService
  ) {}

  async ngOnInit(): Promise<void> {
    this.canAccessSessionHistory = this.navPermission.hasAccess('session_history');
    this.canActivateSession = this.navPermission.hasAccess('active_sessions');
    this.initializeSalesModes();
    await this.loadDashboardData();
    this.initializeQuickStats();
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
      // Load session info
      await this.loadSessionInfo();

      // Load dashboard statistics (mock for now)
      this.loadStatistics();

      // Load recent transactions (mock for now)
      this.loadRecentTransactions();

      // Load top selling items (mock for now)
      this.loadTopSellingItems();

      // Load low stock alerts (mock for now)
      this.loadLowStockAlerts();

      // Keep session duration updated
      this.startSessionDurationUpdate();

    } catch (error) {
      console.error('Error loading dashboard data:', error);
    } finally {
      this.isLoading = false;
    }
  }

  /**
   * Load session information
   */
  async loadSessionInfo(): Promise<void> {
    if (!this.authService.isCashierMode()) {
      console.log('Not in cashier mode');
      return;
    }

    let session = this.sessionService.getActiveSession();
    if (!session && this.sessionService.getCashierId()) {
      try {
        session = await this.sessionService.fetchActiveSession();
      } catch (err) {
        console.warn('No active session found on server:', err);
      }
    }
    
    if (session) {
      this.hasActiveSession = true;
      this.sessionNumber = session.session_number || 'N/A';
      
      // Opening balance
      const balance = session.opening_balance;
      this.openingBalance = typeof balance === 'number' ? balance : parseFloat(balance as string);
      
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
    } else {
      this.hasActiveSession = false;
      console.log('⚠️ No active session');
    }
  }

  /**
   * Initialize quick stats cards
   */
  initializeQuickStats(): void {
    this.quickStats = [
      {
        label: 'Total Net Profit',
        value: `SAR ${this.todaysSales.toFixed(2)}`,
        change: '+30%',
        changeType: 'up',
        icon: 'fa-chart-line',
        iconBg: 'bg-blue-100 text-blue-600'
      },
      {
        label: 'Total Orders',
        value: this.transactionCount,
        change: '+20%',
        changeType: 'up',
        icon: 'fa-shopping-cart',
        iconBg: 'bg-orange-100 text-orange-600'
      },
      {
        label: 'Total Products',
        value: this.totalProducts,
        change: '+10%',
        changeType: 'up',
        icon: 'fa-cube',
        iconBg: 'bg-green-100 text-green-600'
      },
      {
        label: 'Total Customers',
        value: 8780,
        change: '-5%',
        changeType: 'down',
        icon: 'fa-users',
        iconBg: 'bg-purple-100 text-purple-600'
      }
    ];
  }

  /**
   * Load dashboard statistics (mock data for now)
   */
  loadStatistics(): void {
    // TODO: Replace with actual API call
    this.todaysSales = 15234.50;
    this.transactionCount = 45;
    this.currentCash = this.sessionService.getDrawerAmount();
  }

  /**
   * Load recent transactions (mock data for now)
   */
  loadRecentTransactions(): void {
    // TODO: Replace with actual API call
    this.recentTransactions = [
      {
        id: '#ORD-4692',
        time: '10:30 AM',
        type: 'Retail',
        customer: 'Guest Customer',
        amount: 124.50,
        status: 'paid'
      },
      {
        id: '#ORD-4691',
        time: '10:15 AM',
        type: 'Wholesale',
        customer: 'Sarah Miller',
        amount: 542.20,
        status: 'paid'
      },
      {
        id: '#ORD-4690',
        time: '09:45 AM',
        type: 'Wholesale',
        customer: 'Global Coffee Ent.',
        amount: 1210.00,
        status: 'on-credit'
      },
      {
        id: '#ORD-4689',
        time: '09:30 AM',
        type: 'Retail',
        customer: 'John Doe',
        amount: 85.30,
        status: 'paid'
      },
      {
        id: '#ORD-4688',
        time: '09:00 AM',
        type: 'Retail',
        customer: 'Guest Customer',
        amount: 45.90,
        status: 'paid'
      }
    ];
  }

  /**
   * Load top selling items (mock data for now)
   */
  loadTopSellingItems(): void {
    // TODO: Replace with actual API call
    this.topSellingItems = [
      {
        name: 'Spanish Latte',
        price: 16.00,
        quantity: 300,
        image: './assets/images/products/image-1.png'
      },
      {
        name: 'Cold Brew Special',
        price: 18.50,
        quantity: 245,
        image: './assets/images/products/image-2.png'
      },
      {
        name: 'Caramel Macchiato',
        price: 22.00,
        quantity: 198,
        image: './assets/images/products/image-3.png'
      },
      {
        name: 'Blueberry Muffin',
        price: 12.00,
        quantity: 180,
        image: './assets/images/products/image-4.png'
      }
    ];
  }

  /**
   * Load low stock alerts (mock data for now)
   */
  loadLowStockAlerts(): void {
    this.lowStockAlerts = [
      {
        name: 'Arabic Coffee Beans',
        sku: 'SKU-ACB-013',
        quantity: 4,
        threshold: 10,
        severity: 'critical'
      },
      {
        name: 'Paper Cups (12oz)',
        sku: 'SKU-PC12-021',
        quantity: 12,
        threshold: 20,
        severity: 'warning'
      },
      {
        name: 'Vanilla Syrup',
        sku: 'SKU-VSY-009',
        quantity: 7,
        threshold: 15,
        severity: 'warning'
      }
    ];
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
    this.storeService.setSalesMode(mode);
    this.headerService.setActiveTab('items');
    this.headerService.setItemViewMode('grid');
    this.router.navigate(['/dashboard/items-grid']);
  }

  selectSalesMode(mode: 'retail' | 'wholesale'): void {
    // Clicking the active mode again deselects it → back to 'all'
    const next = this.selectedSalesMode === mode ? 'all' : mode;
    this.storeService.setSalesMode(next);
  }

  hasMode(mode: 'retail' | 'wholesale'): boolean {
    return this.availableSalesModes.includes(mode);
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
    this.showSessionModal = true;
  }

  openCloseSessionModal(): void {
    this.showCloseSessionModal = true;
  }

  onSessionAction(): void {
    if (this.hasActiveSession) {
      this.openCloseSessionModal();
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
