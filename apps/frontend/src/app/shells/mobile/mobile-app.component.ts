import { Component, Inject, OnDestroy, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { Subject } from 'rxjs';
import { filter, takeUntil } from 'rxjs/operators';
import { TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../core/services/auth.service';
import { BofcLayoutService } from '../../core/services/bofc-layout.service';
import { CashierSessionService } from '../../core/services/cashier-session.service';
import { DeviceConfigService } from '../../core/services/device-config.service';
import { MobileAnalyticsService } from '../../core/services/mobile-analytics.service';
import { MobileEngineService } from '../../core/services/mobile-engine.service';
import { UiProfileService } from '../../core/services/ui-profile.service';
import { UiThemeService } from '../../core/services/ui-theme.service';
import { PrinterErrorModalComponent } from '../../shared/printer-error-modal/printer-error-modal.component';
import { PosPrinterConfigModalComponent } from '../../shared/pos-printer-config-modal/pos-printer-config-modal.component';
import { MobileReauthModalComponent } from './components/mobile-reauth-modal/mobile-reauth-modal.component';

export interface MobileNavItem {
  id: 'retail' | 'restaurant' | 'kds' | 'stock' | 'more';
  label: string;
  route: string;
  icon: 'retail' | 'restaurant' | 'kds' | 'stock' | 'more';
  exact?: boolean;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    PrinterErrorModalComponent,
    PosPrinterConfigModalComponent,
    MobileReauthModalComponent,
  ],
  templateUrl: './mobile-app.component.html',
  styleUrls: ['./mobile-app.component.scss'],
})
export class MobileAppComponent implements OnInit, OnDestroy {
  private readonly allNavItems: readonly MobileNavItem[] = [
    { id: 'retail', label: 'Retail', route: '/dashboard/pos', icon: 'retail' },
    { id: 'restaurant', label: 'Restaurant', route: '/dashboard/restaurant-tables', icon: 'restaurant' },
    { id: 'kds', label: 'KDS', route: '/dashboard/kitchen-orders', icon: 'kds' },
    { id: 'stock', label: 'Stock', route: '/backoffice/inventory/counts/list', icon: 'stock' },
    { id: 'more', label: 'More', route: '/dashboard', icon: 'more', exact: true },
  ];

  /** Tabs filtered by the server-driven profile feature flags (ui_config). */
  get navItems(): readonly MobileNavItem[] {
    return this.allNavItems.filter((item) => {
      if (item.id === 'kds') return this.uiProfile.isFeatureEnabled('mobile_kds');
      if (item.id === 'restaurant') return this.uiProfile.isFeatureEnabled('table_service');
      return true;
    });
  }

  readonly railCollapsed = signal<boolean>(false);
  readonly currentUrl = signal<string>('');
  readonly showShellChrome = computed(() => {
    const url = this.currentUrl();
    if (!url) {
      return false;
    }
    return !(
      url.startsWith('/auth') ||
      url.startsWith('/mobile/clone') ||
      url.startsWith('/customer-display') ||
      url.startsWith('/order-receipt') ||
      url.startsWith('/public/')
    );
  });

  readonly mobileEngine = inject(MobileEngineService);
  private readonly mobileAnalytics = inject(MobileAnalyticsService);
  readonly reauthModal = viewChild(MobileReauthModalComponent);
  readonly isOnline = this.mobileEngine.isOnline;
  readonly isEngineReady = this.mobileEngine.isReady;
  readonly requiresOnlineReauth = this.mobileEngine.requiresOnlineReauth;
  readonly offlineOnlyNotice = this.mobileEngine.offlineOnlyNotice;

  private readonly destroy$ = new Subject<void>();

  constructor(
    private readonly router: Router,
    private readonly deviceConfig: DeviceConfigService,
    private readonly translateService: TranslateService,
    private readonly authService: AuthService,
    private readonly cashierSessionService: CashierSessionService,
    private readonly uiTheme: UiThemeService,
    private readonly uiProfile: UiProfileService,
    private readonly bofcLayout: BofcLayoutService,
    @Inject(DOCUMENT) private readonly document: Document
  ) {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntil(this.destroy$)
      )
      .subscribe((event) => {
        const url = event.urlAfterRedirects || event.url || '';
        this.currentUrl.set(url);
        this.mobileAnalytics.trackScreenView(url);

        const isBackoffice = url.includes('/backoffice');
        const root = this.document.documentElement;
        root.classList.remove('pos-theme', 'bofc-theme');
        root.classList.add(isBackoffice ? 'bofc-theme' : 'pos-theme');
        root.setAttribute('data-app-mode', isBackoffice ? 'bofc' : 'mobile');
        if (isBackoffice) {
          this.bofcLayout.initDocumentClass();
        }
      });
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.mobileEngine.initialize();
      this.mobileAnalytics.initialize();
      await this.deviceConfig.restore();
      this.initPersistentLanguage();
      this.uiTheme.applyFromNavigationStorage();
      this.bofcLayout.initDocumentClass();

      const currentPath = window.location.pathname;
      const urlParams = new URLSearchParams(window.location.search);
      const forceSetup =
        currentPath === '/auth/setup' && urlParams.get('forceSetup') === 'true';

      if (forceSetup) {
        return;
      }

      const isSetupComplete =
        localStorage.getItem('mobile_setup_completed') === 'true' &&
        Boolean(localStorage.getItem('last_cloned_tenant'));

      if (this.authService.isLoggedIn()) {
        // Authenticated provisioned users (cloud/mobile-web sign-in) must reach
        // mobile launch/SME routes without being forced through local clone setup.
        if (currentPath === '/' || currentPath === '/auth/login' || currentPath === '/auth/setup' || currentPath === '') {
          await this.router.navigateByUrl('/mobile/launch');
        }
        return;
      }

      if (!isSetupComplete) {
        if (!currentPath.startsWith('/auth/setup') && !currentPath.startsWith('/mobile/clone')) {
          await this.router.navigate(['/auth/setup']);
        }
        return;
      }

      this.authService.logout();
      this.cashierSessionService.clearSession();
      if (!currentPath.startsWith('/auth') && !currentPath.startsWith('/mobile/clone')) {
        await this.router.navigate(['/auth/login']);
      }
    } catch (err) {
      this.mobileAnalytics.trackError(err, { errorType: 'mobile_app_init' });
      console.error('Error in MobileAppComponent initialization:', err);
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  toggleRail(): void {
    this.railCollapsed.update((collapsed) => !collapsed);
  }

  dismissOfflineNotice(): void {
    this.mobileEngine.markOfflineOnlyNotice(null);
  }

  goToReauth(): void {
    this.mobileAnalytics.trackReauthPrompt();
    const modal = this.reauthModal();
    if (modal) {
      this.mobileEngine.markRequiresOnlineReauth(true);
      modal.open();
      return;
    }
    this.mobileEngine.markRequiresOnlineReauth(false);
    void this.router.navigate(['/auth/login']);
  }

  async triggerHealthCheck(): Promise<void> {
    await this.mobileEngine.ensureHealthy();
  }

  private initPersistentLanguage(): void {
    const savedLang = (localStorage.getItem('app_language') as 'en' | 'ar') || 'en';
    this.translateService.setDefaultLang('en');
    this.translateService.use(savedLang);

    const htmlTag = this.document.documentElement;
    htmlTag.setAttribute('lang', savedLang);
    htmlTag.setAttribute('dir', savedLang === 'ar' ? 'rtl' : 'ltr');
  }
}
