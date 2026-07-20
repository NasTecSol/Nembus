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
import { CartState } from '../../../core/store/cart/cart.state';
import { ClearCart } from '../../../core/store/cart/cart.actions';
import { CloseSessionModalComponent } from "../../../features/pos-dashboard/components/close-session-modal/close-session-modal.component";
import { CashierSessionModalComponent } from "../../../features/pos-dashboard/components/cashier-session-modal/cashier-session-modal.component";
import { NavMenuItem, NavPermissionService } from '../../../core/services/nav-permission.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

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
  public selectedLanguage: 'en' | 'ar' = 'en';
  public isLanguageDropdownOpen: boolean = false;
  public isCashierMode: boolean = false;
  public hasActiveSession: boolean = false;
  public drawerAmount: number = 0;

  // Permission-driven UI flags
  public canAccessItems: boolean = true;
  public canCloseSession: boolean = true;
  public canAccessCashRegister: boolean = true;
  public hamburgerMenuItems: NavMenuItem[] = [];
  @ViewChild('searchInput') private searchInputRef?: ElementRef<HTMLInputElement>;

  private subscription: Subscription[] = [];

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
    @Inject(DOCUMENT) private document: Document
  ) {}

  ngOnInit(): void {
    this.initializeLanguage();
    this.loadPermissions();
    this.syncHeaderStateWithRoute(this.router.url);
    this.isCashierMode = this.authService.isCashierMode();
    this.hasActiveSession = this.sessionService.hasActiveSession();
    this.drawerAmount = this.sessionService.getDrawerAmount();

    if (this.isCashierMode && !this.hasActiveSession && this.sessionService.getCashierId()) {
      this.sessionService.fetchActiveSession().then(session => {
        if (session) {
          this.hasActiveSession = true;
          this.drawerAmount = this.sessionService.getDrawerAmount();
        }
      }).catch(() => {});
    }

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

    // Subscribe to cart item count
    this.subscription.push(
      this.store.select(CartState.selectCart).subscribe(cart => {
        this.cartItemCount = cart.totalQuantity || 0;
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

  ngAfterViewInit(): void {
    this.focusSearchInput();
  }

  private loadPermissions(): void {
    this.canAccessItems        = this.navPermission.canAccessItems();
    this.canCloseSession       = this.navPermission.canAccessCloseSession();
    this.canAccessCashRegister = this.navPermission.canAccessCashRegister();
    this.hamburgerMenuItems    = this.navPermission.getHamburgerItems();
  }

  ngOnDestroy(): void {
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
  }

  navigateToHome(): void {
    this.headerService.setActiveTab('home');
    this.router.navigate(['/dashboard']);
  }

  navigateToItemsDefault(): void {
    this.headerService.setActiveTab('items');
    this.headerService.setItemViewMode('grid');
    this.router.navigate(['/dashboard/items-grid']);
  }

  navigateToWholesale(): void {
    this.headerService.setActiveTab('wholesale');
    this.router.navigate(['/dashboard/wholesale']);
  }

  /**
   * Set active price list tab
   */
  setPriceListTab(priceList: PriceListTab): void {
    this.storeService.setActivePriceList(priceList);
  }
  /**
   * Handle session closed - show summary then options
   */
  onSessionClosed(summary: any): void {
    console.log('✅ Session closed, summary:', summary);
    
    // Auto-close cart when session is closed
    if (this.isCartVisible) {
      console.log('🔒 Auto-closing cart after session close');
      this.cartUIService.hideCart();
    }
  }

  /**
   * Handle close modal (non-destructive - just closes modal)
   */
  onCloseSessionModal(): void {
    console.log('ℹ️ Close session modal closed');
    this.showCloseSessionModal = false;
  }
  /**
   * Check if a price list tab is active
   */
  isPriceListTabActive(priceList: PriceListTab): boolean {
    return this.activePriceListTab?.id === priceList.id;
  }

  /**
   * Open cart with session check
   */
  async openCart(): Promise<void> {
    console.log('🛒 Opening cart...');

    // If not in cashier mode, open cart immediately
    if (!this.authService.isCashierMode()) {
      console.log('ℹ️ Not in cashier mode, opening cart directly');
      this.cartUIService.showCart();
      return;
    }

    // Check if already has active session in cache
    if (this.sessionService.hasActiveSession()) {
      console.log('✅ Active session found in cache, opening cart');
      this.cartUIService.showCart();
      return;
    }

    // Check session from API
    this.isCheckingSession = true;
    try {
      const session = await this.sessionService.hasActiveSession();

      if (session) {
        console.log('✅ Active session verified, opening cart');
        this.cartUIService.showCart();
      } else {
        console.log('⚠️ No active session, showing session modal');
        this.showSessionModal = true;
      }
    } catch (error) {
      console.error('❌ Error checking session:', error);
      // On error, show session modal
      this.showSessionModal = true;
    } finally {
      this.isCheckingSession = false;
    }
  }

  /**
   * Close cart
   */
  closeCart(): void {
    this.cartUIService.hideCart();
  }

  /**
   * Handle session started
   */
  onSessionStarted(session: any): void {
    console.log('✅ Session started, opening cart');
    this.showSessionModal = false;
    this.cartUIService.showCart();
  }

  /**
   * Handle session start cancelled
   */
  onSessionStartCancelled(): void {
    console.log('ℹ️ Session start cancelled');
    this.showSessionModal = false;
  }

  /**
   * Open close session modal (for cashiers)
   */
  openCloseSessionModal(): void {
    this.isDropdownOpen = false;
    
    if (!this.authService.isCashierMode()) {
      console.warn('⚠️ Not in cashier mode, cannot close session');
      return;
    }
    this.showCloseSessionModal = true;
  }


  /**
   * Start new session after closing
   */
  onStartNewSession(): void {
    this.showCloseSessionModal = false;
    window.location.reload();
  }

  /**
   * Logout after closing session
   */
  onLogoutAfterClose(): void {
    this.showCloseSessionModal = false;
    this.logout();
  }

  /**
   * Close session modal cancelled
   */
  onCloseSessionCancelled(): void {
    this.showCloseSessionModal = false;
  }

  /**
   * Logout
   */
  logout(): void {
    // Reset NGXS cart in memory first (sessionStorage copy is wiped by authService.logout())
    this.store.dispatch(new ClearCart());
    this.authService.logout();
    this.storeService.clearStoreData();
    this.sessionService.clearSession();
    this.cartUIService.clearState();
    this.headerService.setActiveTab('items');
    this.isDropdownOpen = false;
    this.router.navigateByUrl('/login', { replaceUrl: true });
  }

  private syncHeaderStateWithRoute(rawUrl: string): void {
    const url = this.normalizeRoute(rawUrl);
    this.isDashboardHomeRoute = url === '/dashboard';

    if (url === '/dashboard') {
      this.headerService.setActiveTab('home');
      return;
    }

    if (url.startsWith('/dashboard/items-grid') || url.startsWith('/dashboard/pos')) {
      this.headerService.setActiveTab('items');
      this.headerService.setItemViewMode('grid');
      this.focusSearchInput();
      return;
    }

    if (url.startsWith('/dashboard/items-list')) {
      this.headerService.setActiveTab('items');
      this.headerService.setItemViewMode('list');
      this.focusSearchInput();
      return;
    }

    if (url.startsWith('/dashboard/bills')) {
      this.headerService.setActiveTab('bills');
      return;
    }

    if (url.startsWith('/dashboard/fingerprint')) {
      this.headerService.setActiveTab('scan');
      return;
    }

    if (url.startsWith('/dashboard/cashcollection')) {
      this.headerService.setActiveTab('cashcollection');
      return;
    }

    if (url.startsWith('/dashboard/wholesale')) {
      this.headerService.setActiveTab('wholesale');
    }
  }

  private normalizeRoute(url: string): string {
    const clean = (url || '').split('?')[0].split('#')[0];
    if (!clean) {
      return '/';
    }

    return clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
  }

  private initializeLanguage(): void {
    const savedLanguage = localStorage.getItem('app_language');
    const language = savedLanguage === 'ar' ? 'ar' : 'en';
    this.selectedLanguage = language;
    this.applyLanguageSettings(language);
  }

  private applyLanguageSettings(language: 'en' | 'ar'): void {
    this.document.documentElement.lang = language;
    this.document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    this.translateService.use(language);  // ← actually switch the translate pipe
  }

  private focusSearchInput(selectExisting: boolean = false): void {
    setTimeout(() => {
      const input = this.searchInputRef?.nativeElement;
      if (!input) return;

      input.focus();
      if (selectExisting && input.value) {
        input.select();
      }
    }, 0);
  }
}
