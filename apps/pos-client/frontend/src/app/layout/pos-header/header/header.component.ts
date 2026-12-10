import { CommonModule, DOCUMENT } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  Inject,
  OnDestroy,
  OnInit,
  ViewChild
} from '@angular/core';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { Store } from '@ngxs/store';

import { HeaderService } from '../../../core/services/header.service';
import { AuthService } from '../../../core/services/auth.service';
import { StoreService, PriceListTab } from '../../../core/services/store.service';
import { CashierSessionService } from '../../../core/services/cashier-session.service';
import { CartUIService } from '../../../core/services/cart-ui.service';
import { DeviceConfigService } from '../../../core/services/device-config.service';
import { CartState } from '../../../core/store/cart/cart.state';
import { ClearCart } from '../../../core/store/cart/cart.actions';
import { ClearRestaurantOrder } from '../../../core/store/restaurant/restaurant-order.actions';
import { CloseSessionModalComponent } from "../../../features/pos-dashboard/components/close-session-modal/close-session-modal.component";
import { CashierSessionModalComponent } from "../../../features/pos-dashboard/components/cashier-session-modal/cashier-session-modal.component";
import { NavMenuItem, NavPermissionService } from '../../../core/services/nav-permission.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ToastrService } from 'ngx-toastr';
import { RestaurantOrderState } from '../../../core/store/restaurant/restaurant-order.state';
import { KitchenDisplayService } from '../../../core/services/kitchen-display.service';
import { CustomerDisplayService } from '../../../core/services/customer-display.service';
import { ZatcaService } from '../../../core/services/zatca.service';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [RouterLink, CommonModule, CloseSessionModalComponent, CashierSessionModalComponent, TranslateModule],
  templateUrl: './header.component.html',
})
export class HeaderComponent implements OnInit, AfterViewInit, OnDestroy {
  // UI State
  public activeTab: string = 'items';
  public activeItemTab: 'grid' | 'list' = 'list';
  public searchQuery: string = '';
  public isDropdownOpen: boolean = false;

  // Price List Tabs
  public priceListTabs: PriceListTab[] = [];
  public activePriceListTab: PriceListTab | null = null;

  // Cart state
  public isCartVisible: boolean = false;
  public cartItemCount: number = 0;

  // Session Modals
  public showSessionModal: boolean = false;
  public showCloseSessionModal: boolean = false;
  public isCheckingSession: boolean = false;
  public isDashboardHomeRoute: boolean = false;
  public isRestaurantTablesRoute: boolean = false;
  public selectedLanguage: 'en' | 'ar' = 'en';
  public isLanguageDropdownOpen: boolean = false;
  public isCashierMode: boolean = false;
  public hasActiveSession: boolean = false;
  public drawerAmount: number = 0;
  public pendingSyncCount = 0;
  public quarantinedSyncCount = 0;
  public syncActionBusy = false;

  // Permission-driven UI flags
  public canAccessItems: boolean = true;
  public canCloseSession: boolean = true;
  public canAccessCashRegister: boolean = true;
  public canAccessBills: boolean = true;
  public canAccessZatca: boolean = false;
  public hamburgerMenuItems: NavMenuItem[] = [];
  public isRestaurantMode: boolean = false;
  @ViewChild('searchInput') private searchInputRef?: ElementRef<HTMLInputElement>;

  private subscription: Subscription[] = [];
  private syncStatusTimer?: ReturnType<typeof setInterval>;

  constructor(
    private router: Router,
    private headerService: HeaderService,
    private elementRef: ElementRef,
    private authService: AuthService,
    private storeService: StoreService,
    private sessionService: CashierSessionService,
    private cartUIService: CartUIService,
    private store: Store,
    private navPermission: NavPermissionService,
    private translateService: TranslateService,
    private deviceConfig: DeviceConfigService,
    private toasty: ToastrService,
    private kitchenDisplayService: KitchenDisplayService,
    private customerDisplayService: CustomerDisplayService,
    private zatcaService: ZatcaService,
    @Inject(DOCUMENT) private document: Document
  ) {}

  ngOnInit(): void {
    this.initializeLanguage();
    this.loadPermissions();
    void this.loadZatcaAvailability();
    this.syncHeaderStateWithRoute(this.router.url);
    this.isCashierMode = this.authService.isCashierMode() && !!this.authService.getToken();
    this.hasActiveSession = this.sessionService.hasActiveSession();
    this.drawerAmount = this.sessionService.getDrawerAmount();
    this.isRestaurantMode = this.storeService.isRestaurantMode();
    void this.refreshSyncQueueStatus();
    this.syncStatusTimer = setInterval(() => void this.refreshSyncQueueStatus(), 30000);

    this.subscription.push(
      this.storeService.isRestaurantMode$.subscribe(isRest => {
        this.isRestaurantMode = isRest;
      })
    );

    if (this.isCashierMode && !this.hasActiveSession && this.sessionService.getCashierId()) {
      this.sessionService.fetchActiveSession().then(session => {
        if (session) {
          this.hasActiveSession = true;
          this.drawerAmount = this.sessionService.getDrawerAmount();
        }
      }).catch(() => {});
    }

    this.subscription.push(
      this.headerService.openSessionModalRequest$.subscribe(() => {
        if (!this.navPermission.canOpenSession()) {
          this.toasty.warning('You do not have permission to open a cashier session. Contact your supervisor.');
          return;
        }
        this.showSessionModal = true;
      })
    );

    this.subscription.push(
      this.router.events
        .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
        .subscribe(event => {
          this.syncHeaderStateWithRoute(event.urlAfterRedirects || event.url);
        })
    );

    // subscribe to active tab
    this.subscription.push(
      this.headerService.activeTab$.subscribe(tab => {
        this.activeTab = tab;
      })
    );

    // subscribe to item view mode
    this.subscription.push(
      this.headerService.itemViewMode$.subscribe(mode => {
        this.activeItemTab = mode;
      })
    );

    this.subscription.push(
      this.headerService.searchQuery$.subscribe(query => {
        this.searchQuery = query;
      })
    );

    this.subscription.push(
      this.headerService.searchFocusRequest$.subscribe(() => {
        this.focusSearchInput(true);
      })
    );

    // Subscribe to price list tabs from store
    this.subscription.push(
      this.storeService.priceListTabs$.subscribe(tabs => {
        this.priceListTabs = tabs;
      })
    );

    // Subscribe to active price list
    this.subscription.push(
      this.storeService.activePriceList$.subscribe(priceList => {
        this.activePriceListTab = priceList;
      })
    );

    // Subscribe to cart visibility
    this.subscription.push(
      this.cartUIService.cartVisible$.subscribe(visible => {
        this.isCartVisible = visible;
      })
    );

    // Subscribe to cart item count (retail)
    this.subscription.push(
      this.store.select(CartState.selectCart).subscribe(cart => {
        if (!this.isRestaurantMode) {
          this.cartItemCount = cart.totalQuantity || 0;
        }
      })
    );

    // Subscribe to restaurant order item count
    this.subscription.push(
      this.store.select(RestaurantOrderState.selectTotalQuantity).subscribe((count: any) => {
        if (this.isRestaurantMode) {
          this.cartItemCount = (count as number) || 0;
        }
      })
    );

    this.subscription.push(
      this.sessionService.activeSession$.subscribe(session => {
        this.hasActiveSession = !!session && (session.status === 'open' || session.status === 'active');
      })
    );

    this.subscription.push(
      this.sessionService.drawerAmount$.subscribe(amount => {
        this.drawerAmount = amount;
      })
    );
  }

  get displayUserName(): string {
    const session = this.sessionService.getActiveSession();
    if (this.isCashierMode && session) {
      return session.cashier_code || session.cashier_name || 'Cashier';
    }
    const decoded = this.authService.getDecodedToken();
    return decoded?.username || decoded?.user_login || 'User';
  }

  get displayUserRole(): string {
    return this.isCashierMode ? 'Cashier' : 'Administrator';
  }

  ngAfterViewInit(): void {
    this.focusSearchInput();
  }

  private loadPermissions(): void {
    this.canAccessItems        = this.navPermission.canAccessItems();
    this.canCloseSession       = this.navPermission.canAccessCloseSession();
    this.canAccessCashRegister = this.navPermission.canAccessCashRegister();
    this.canAccessBills        = this.navPermission.canAccessBills();
    this.hamburgerMenuItems    = this.navPermission.getHamburgerItems();
  }

  ngOnDestroy(): void {
    if (this.syncStatusTimer) clearInterval(this.syncStatusTimer);
    this.subscription.forEach(s => s.unsubscribe());
  }

  // Close dropdown when clicking outside
  @HostListener('document:click', ['$event'])
  onClickOutside(event: MouseEvent): void {
    if (!this.elementRef.nativeElement.contains(event.target)) {
      this.isDropdownOpen = false;
      this.isLanguageDropdownOpen = false;
    }
  }

  setItemView(view: 'list' | 'grid'): void {
    this.headerService.setItemViewMode(view);
  }

  setActiveTab(tab: string): void {
    this.headerService.setActiveTab(tab);
  }

  onSearchInput(value: string): void {
    this.searchQuery = value;
    this.headerService.setSearchQuery(value);
  }

  onSearchSubmit(): void {
    const query = (this.searchQuery || '').trim();
    if (!query) {
      this.focusSearchInput(true);
      return;
    }

    this.headerService.submitSearchQuery(query);
  }

  toggleLanguageDropdown(): void {
    this.isLanguageDropdownOpen = !this.isLanguageDropdownOpen;
  }

  changeLanguage(language: 'en' | 'ar'): void {
    this.selectedLanguage = language;
    this.isLanguageDropdownOpen = false;
    localStorage.setItem('app_language', language);
    this.applyLanguageSettings(language);
    this.deviceConfig.save();
  }

  navigateToHome(): void {
    this.headerService.setActiveTab('home');
    this.router.navigate(['/dashboard']);
  }

  navigateToItemsDefault(): void {
    this.headerService.setActiveTab('items');
    if (this.isRestaurantMode) {
      this.router.navigate(['/dashboard/restaurant-tables']);
    } else {
      this.headerService.setItemViewMode('grid');
      this.router.navigate(['/dashboard/items-grid']);
    }
  }

  navigateToWholesale(): void {
    this.headerService.setActiveTab('wholesale');
    this.router.navigate(['/dashboard/wholesale']);
  }

  isPriceListTabActive(priceListTab: PriceListTab): boolean {
    return this.activePriceListTab?.id === priceListTab.id;
  }

  setPriceListTab(priceListTab: PriceListTab): void {
    this.storeService.setActivePriceList(priceListTab);
  }

  openCart(): void {
    if (!this.hasActiveSession) {
      this.toasty.warning('Please start a session first');
      this.headerService.requestOpenSessionModal();
      return;
    }
    this.cartUIService.showCart();
  }

  closeCart(): void {
    this.cartUIService.hideCart();
  }

  openCloseSessionModal(): void {
    if (!this.navPermission.canAccessCloseSession()) {
      this.toasty.warning('You do not have permission to close this cashier session. Contact your supervisor.');
      return;
    }
    this.showCloseSessionModal = true;
    this.isDropdownOpen = false;
  }

  openKitchenDisplay(): void {
    this.kitchenDisplayService.openKitchenDisplay();
  }

  openCustomerDisplay(): void {
    this.customerDisplayService.openCustomerDisplay();
  }

  openCheckPricingModal(): void {
    this.headerService.requestOpenCheckPricingModal();
  }

  onSessionStarted(session: any): void {
    this.showSessionModal = false;
    this.hasActiveSession = true;
    this.drawerAmount = this.sessionService.getDrawerAmount();
  }

  onSessionStartCancelled(): void {
    this.showSessionModal = false;
  }

  onSessionClosed(result: any): void {
    this.hasActiveSession = false;
    this.drawerAmount = 0;
    this.store.dispatch(new ClearCart());
    this.cartUIService.hideCart();
  }

  onStartNewSession(): void {
    this.showCloseSessionModal = false;
    this.showSessionModal = true;
  }

  onLogoutAfterClose(): void {
    this.showCloseSessionModal = false;
    this.logout();
  }

  onCloseSessionCancelled(): void {
    this.showCloseSessionModal = false;
  }

  async logout(): Promise<void> {
    await this.refreshSyncQueueStatus();
    const unsyncedCount = this.pendingSyncCount + this.quarantinedSyncCount;
    if (unsyncedCount > 0 && !window.confirm(
      `${this.pendingSyncCount} change(s) are waiting to sync and ${this.quarantinedSyncCount} need attention. They remain saved on this device. Log out anyway?`
    )) return;
    this.store.dispatch(new ClearCart());
    this.store.dispatch(new ClearRestaurantOrder());
    this.cartUIService.hideCart();
    this.authService.logout();
    this.sessionService.clearSession();
    this.cartUIService.clearState();
    this.headerService.setActiveTab('items');
    this.isDropdownOpen = false;
    this.router.navigateByUrl('/auth/login', { replaceUrl: true });
    this.router.navigate(['/auth/login']);
  }

  async retryQuarantinedSync(): Promise<void> {
    if (this.syncActionBusy) return;
    const retry = window.confirm(
      'Retry sales that failed to sync? A sale for the wrong store will fail again and stay on this device.'
    );
    if (!retry) return;
    await this.runQuarantineAction('RetryQuarantinedSyncItems', 'Queued failed sales for sync.');
  }

  async discardQuarantinedSync(): Promise<void> {
    if (this.syncActionBusy) return;
    const discard = window.confirm(
      'Discard sales that cannot sync? They will not be posted to the cloud or SAP. This cannot be undone.'
    );
    if (!discard) return;
    await this.runQuarantineAction('DiscardQuarantinedSyncItems', 'Discarded sales that cannot sync.');
  }

  private async runQuarantineAction(method: 'RetryQuarantinedSyncItems' | 'DiscardQuarantinedSyncItems', success: string): Promise<void> {
    this.syncActionBusy = true;
    try {
      const app = (window as any).go?.main?.App;
      if (!app?.[method]) {
        this.toasty.warning('Sync actions are available on the POS device only.');
        return;
      }
      await app[method]([]);
      await this.refreshSyncQueueStatus();
      this.toasty.success(success);
    } catch (error) {
      console.warn(`Could not run ${method}:`, error);
      this.toasty.error('Could not update the sync queue.');
    } finally {
      this.syncActionBusy = false;
    }
  }

  private async refreshSyncQueueStatus(): Promise<void> {
    try {
      const app = (window as any).go?.main?.App;
      if (!app?.GetSyncQueueStatus) return;
      const status = await app.GetSyncQueueStatus();
      this.pendingSyncCount = Number(status?.pending_count) || 0;
      this.quarantinedSyncCount = Number(status?.quarantined_count) || 0;
    } catch (error) {
      console.warn('Could not read local sync queue status:', error);
    }
  }

  private syncHeaderStateWithRoute(url: string): void {
    const cleanUrl = (url || '').split('?')[0].split('#')[0];
    this.isDashboardHomeRoute = cleanUrl === '/dashboard' || cleanUrl === '/dashboard/';
    this.isRestaurantTablesRoute = cleanUrl.includes('/restaurant-tables');

    if (this.isDashboardHomeRoute) {
      this.headerService.setActiveTab('home');
    } else if (cleanUrl.includes('/items-grid') || cleanUrl.includes('/items-list') || cleanUrl.includes('/pos') || cleanUrl.includes('/restaurant-tables') || cleanUrl.includes('/restaurant-menu')) {
      this.headerService.setActiveTab('items');
      if (cleanUrl.includes('/items-grid')) {
        this.headerService.setItemViewMode('grid');
      } else if (cleanUrl.includes('/items-list') || cleanUrl.includes('/pos')) {
        this.headerService.setItemViewMode('list');
      }
      this.focusSearchInput(true);
    } else if (cleanUrl.includes('/zatca-documents')) {
      this.headerService.setActiveTab('zatca');
    } else if (cleanUrl.includes('/bills')) {
      this.headerService.setActiveTab('bills');
    } else if (cleanUrl.includes('/kitchen-orders') || cleanUrl.includes('/active-orders')) {
      this.headerService.setActiveTab('kitchen');
    } else if (cleanUrl.includes('/cashcollection')) {
      this.headerService.setActiveTab('cashcollection');
    } else if (cleanUrl.includes('/fingerprint')) {
      this.headerService.setActiveTab('scan');
    } else {
      this.headerService.setActiveTab('');
    }
  }

  private async loadZatcaAvailability(): Promise<void> {
    const decoded = this.authService.getDecodedToken();
    const organizationId = Number(
      decoded?.organization_id ?? decoded?.organizationId ?? decoded?.org_id ?? decoded?.orgId ??
      localStorage.getItem('organization_id')
    );
    if (!Number.isInteger(organizationId) || organizationId <= 0) {
      this.canAccessZatca = false;
      return;
    }

    try {
      const status = await this.zatcaService.getSetupStatus(organizationId);
      this.canAccessZatca = status.enabled === true;
    } catch (error) {
      console.warn('Could not confirm whether ZATCA is enabled for this organization:', error);
      this.canAccessZatca = false;
    }
  }

  private initializeLanguage(): void {
    const savedLang = (localStorage.getItem('app_language') as 'en' | 'ar') || 'en';
    this.selectedLanguage = savedLang;
    this.applyLanguageSettings(savedLang);
  }

  private applyLanguageSettings(lang: 'en' | 'ar'): void {
    this.translateService.use(lang);
    const htmlTag = this.document.documentElement;
    htmlTag.setAttribute('lang', lang);
    htmlTag.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
  }

  private focusSearchInput(force: boolean = false): void {
    if (this.searchInputRef && (force || this.activeTab === 'items')) {
      setTimeout(() => {
        this.searchInputRef?.nativeElement.focus();
      }, 0);
    }
  }
}
