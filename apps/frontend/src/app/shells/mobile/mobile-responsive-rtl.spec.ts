import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { APP_CAPABILITIES, createAppCapabilities } from '../../core/config/app-capabilities';
import { AuthService } from '../../core/services/auth.service';
import { BofcLayoutService } from '../../core/services/bofc-layout.service';
import { CashierSessionService } from '../../core/services/cashier-session.service';
import { DeviceConfigService } from '../../core/services/device-config.service';
import { MobileEngineService } from '../../core/services/mobile-engine.service';
import { MobileSyncService } from '../../core/services/mobile-sync.service';
import { ReceiptPrinterService } from '../../core/services/receipt-printer.service';
import { StoreService } from '../../core/services/store.service';
import { UiThemeService } from '../../core/services/ui-theme.service';
import { CartItem } from '../../core/store/cart/cart.model';
import { MobileCartDrawerComponent, MobileCartCheckoutEvent } from './components/mobile-cart-drawer/mobile-cart-drawer.component';
import {
  MobileRestaurantTabId,
  MobileRestaurantTabsComponent,
} from './components/mobile-restaurant-tabs/mobile-restaurant-tabs.component';
import { MobileSyncDrawerComponent } from './components/mobile-sync-drawer/mobile-sync-drawer.component';
import { MobileAppComponent } from './mobile-app.component';

function createMobileEngineStub() {
  const isOnline = signal<boolean>(true);
  const isReady = signal<boolean>(true);
  const requiresOnlineReauth = signal<boolean>(false);
  const offlineOnlyNotice = signal<string | null>(null);

  return {
    isOnline,
    isReady,
    requiresOnlineReauth,
    offlineOnlyNotice,
    initialize: jasmine.createSpy('initialize').and.resolveTo(undefined),
    ensureHealthy: jasmine.createSpy('ensureHealthy').and.resolveTo(true),
    markOfflineOnlyNotice: jasmine.createSpy('markOfflineOnlyNotice').and.callFake((msg: string | null) => {
      offlineOnlyNotice.set(msg);
    }),
    markRequiresOnlineReauth: jasmine.createSpy('markRequiresOnlineReauth').and.callFake((val: boolean) => {
      requiresOnlineReauth.set(val);
    }),
    getCachedJwt: jasmine.createSpy('getCachedJwt').and.returnValue('test-jwt'),
    setJwt: jasmine.createSpy('setJwt').and.resolveTo(undefined),
  };
}

function createMobileSyncStub() {
  const pendingCount = signal<number>(0);
  const syncedCount = signal<number>(0);
  const failedCount = signal<number>(0);
  const isSyncing = signal<boolean>(false);
  const pausedForAuth = signal<boolean>(false);
  const lastSyncAt = signal<string | null>(null);
  const lastError = signal<string | null>(null);

  return {
    pendingCount,
    syncedCount,
    failedCount,
    isSyncing,
    pausedForAuth,
    lastSyncAt,
    lastError,
    startPolling: jasmine.createSpy('startPolling'),
    stopPolling: jasmine.createSpy('stopPolling'),
    refreshStatus: jasmine.createSpy('refreshStatus').and.resolveTo(undefined),
    syncNow: jasmine.createSpy('syncNow').and.resolveTo(undefined),
  };
}

function hasMin44pxTouchTarget(el: Element): boolean {
  const tokens = Array.from(el.classList);
  const hasMinH = tokens.some((cls) => /^min-h-\[(4[4-9]|[5-9]\d)px\]$/.test(cls));
  const hasMinW = tokens.some((cls) => /^min-w-\[(4[4-9]|[5-9]\d)px\]$/.test(cls));
  return hasMinH || hasMinW;
}

describe('Mobile Responsive & RTL Component Smoke Tests', () => {
  let doc: Document;

  beforeEach(() => {
    localStorage.removeItem('app_language');
  });

  afterEach(() => {
    if (doc) {
      doc.documentElement.setAttribute('dir', 'ltr');
      doc.documentElement.setAttribute('lang', 'en');
    }
    localStorage.removeItem('app_language');
  });

  describe('MobileAppComponent', () => {
    let fixture: ComponentFixture<MobileAppComponent>;
    let component: MobileAppComponent;
    let engineStub: ReturnType<typeof createMobileEngineStub>;
    let syncStub: ReturnType<typeof createMobileSyncStub>;

    beforeEach(async () => {
      engineStub = createMobileEngineStub();
      syncStub = createMobileSyncStub();

      await TestBed.configureTestingModule({
        imports: [MobileAppComponent, TranslateModule.forRoot()],
        providers: [
          provideRouter([]),
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: APP_CAPABILITIES, useValue: createAppCapabilities('mobile') },
          { provide: MobileEngineService, useValue: engineStub },
          { provide: MobileSyncService, useValue: syncStub },
          {
            provide: DeviceConfigService,
            useValue: { restore: jasmine.createSpy('restore').and.resolveTo(undefined) },
          },
          {
            provide: AuthService,
            useValue: {
              isLoggedIn: jasmine.createSpy('isLoggedIn').and.returnValue(true),
              logout: jasmine.createSpy('logout'),
            },
          },
          {
            provide: CashierSessionService,
            useValue: { clearSession: jasmine.createSpy('clearSession') },
          },
          {
            provide: UiThemeService,
            useValue: { applyFromNavigationStorage: jasmine.createSpy('applyFromNavigationStorage') },
          },
          {
            provide: BofcLayoutService,
            useValue: { initDocumentClass: jasmine.createSpy('initDocumentClass') },
          },
          {
            provide: ReceiptPrinterService,
            useValue: {
              modalState$: of({
                isOpen: false,
                payload: null,
                isRetrying: false,
                errorMessage: '',
                showPreview: false,
              }),
            },
          },
          {
            provide: StoreService,
            useValue: { getStoreData: () => ({ name: 'Nembus Mobile Store' }) },
          },
        ],
      }).compileComponents();

      doc = TestBed.inject(DOCUMENT);
      fixture = TestBed.createComponent(MobileAppComponent);
      component = fixture.componentInstance;
      component.currentUrl.set('/dashboard/pos');
      fixture.detectChanges();
    });

    it('renders shell chrome without errors under both dir="ltr" and Arabic dir="rtl"', async () => {
      doc.documentElement.setAttribute('dir', 'ltr');
      doc.documentElement.setAttribute('lang', 'en');
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('header[role="banner"]')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('nav[aria-label="Mobile bottom navigation"]')).not.toBeNull();
      expect(doc.documentElement.getAttribute('dir')).toBe('ltr');

      localStorage.setItem('app_language', 'ar');
      await component.ngOnInit();
      fixture.detectChanges();

      expect(doc.documentElement.getAttribute('dir')).toBe('rtl');
      expect(doc.documentElement.getAttribute('lang')).toBe('ar');
      expect(fixture.nativeElement.querySelector('header[role="banner"]')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('aside[aria-label="Primary POS navigation"]')).not.toBeNull();
    });

    it('enforces >=44px touch target classes on interactive mobile navigation and header controls', () => {
      const railToggle = fixture.nativeElement.querySelector(
        'button[aria-label="Toggle navigation rail"]'
      ) as HTMLElement | null;
      expect(railToggle).not.toBeNull();
      expect(railToggle?.className).toContain('min-h-[44px]');
      expect(railToggle?.className).toContain('min-w-[44px]');

      const railLinks: NodeListOf<HTMLAnchorElement> = fixture.nativeElement.querySelectorAll(
        'aside[aria-label="Primary POS navigation"] a'
      );
      expect(railLinks.length).toBe(5);
      railLinks.forEach((link) => {
        expect(link.className).toContain('min-h-[44px]');
        expect(link.className).toContain('min-w-[44px]');
      });

      const bottomNavLinks: NodeListOf<HTMLAnchorElement> = fixture.nativeElement.querySelectorAll(
        'nav[aria-label="Mobile bottom navigation"] a'
      );
      expect(bottomNavLinks.length).toBe(5);
      bottomNavLinks.forEach((link) => {
        expect(hasMin44pxTouchTarget(link)).toBeTrue();
      });

      const syncPill = fixture.nativeElement.querySelector(
        'button[aria-label="Open sync status drawer"]'
      ) as HTMLElement | null;
      expect(syncPill).not.toBeNull();
      expect(syncPill?.className).toContain('min-h-[44px]');
      expect(syncPill?.className).toContain('min-w-[44px]');
    });
  });

  describe('MobileCartDrawerComponent', () => {
    let fixture: ComponentFixture<MobileCartDrawerComponent>;
    let component: MobileCartDrawerComponent;

    const sampleItems: CartItem[] = [
      {
        id: 'prod-1',
        cartItemId: 'line-1',
        name: 'Arabic Coffee',
        price: 15,
        quantity: 2,
      },
      {
        id: 'prod-2',
        cartItemId: 'line-2',
        name: 'Date Croissant',
        price: 12.5,
        quantity: 1,
      },
    ];

    beforeEach(async () => {
      await TestBed.configureTestingModule({
        imports: [MobileCartDrawerComponent],
      }).compileComponents();

      doc = TestBed.inject(DOCUMENT);
      fixture = TestBed.createComponent(MobileCartDrawerComponent);
      component = fixture.componentInstance;
      fixture.componentRef.setInput('items', sampleItems);
      fixture.componentRef.setInput('subtotal', 36.96);
      fixture.componentRef.setInput('taxAmount', 5.54);
      fixture.componentRef.setInput('totalAmount', 42.5);
      fixture.componentRef.setInput('currencyCode', 'SAR');
      fixture.detectChanges();
    });

    it('renders under both dir="ltr" and dir="rtl" without errors', () => {
      for (const dir of ['ltr', 'rtl'] as const) {
        doc.documentElement.setAttribute('dir', dir);
        fixture.detectChanges();

        const summaryBar = fixture.nativeElement.querySelector('.mobile-cart-summary-bar');
        expect(summaryBar).not.toBeNull();
        expect(summaryBar?.textContent).toContain('3 items in cart');
        expect(summaryBar?.textContent).toContain('42.50 SAR');
      }
    });

    it('expands sticky bottom summary bar into bottom sheet, enforces 44px touch targets, and emits checkout event', () => {
      expect(fixture.nativeElement.querySelector('#mobile-cart-sheet')).toBeNull();

      const expandBtn = fixture.nativeElement.querySelector(
        'button[aria-controls="mobile-cart-sheet"]'
      ) as HTMLButtonElement | null;
      expect(expandBtn).not.toBeNull();
      expect(expandBtn?.className).toContain('min-h-[44px]');

      expandBtn!.click();
      fixture.detectChanges();

      const sheet = fixture.nativeElement.querySelector('#mobile-cart-sheet') as HTMLElement | null;
      expect(sheet).not.toBeNull();
      expect(component.expanded()).toBeTrue();

      const closeBtn = sheet!.querySelector('button[aria-label="Close cart drawer"]') as HTMLElement | null;
      expect(closeBtn?.className).toContain('min-h-[44px]');
      expect(closeBtn?.className).toContain('min-w-[44px]');

      const stepperBtns = sheet!.querySelectorAll(
        'button[aria-label^="Decrease quantity"], button[aria-label^="Increase quantity"], button[aria-label^="Remove "]'
      );
      expect(stepperBtns.length).toBe(6);
      stepperBtns.forEach((btn) => {
        expect(btn.className).toContain('min-h-[44px]');
        expect(btn.className).toContain('min-w-[44px]');
      });

      const emitted: MobileCartCheckoutEvent[] = [];
      component.checkout.subscribe((event) => emitted.push(event));

      const cardRadio = Array.from(sheet!.querySelectorAll('button[role="radio"]')).find((btn) =>
        btn.textContent?.includes('Card')
      ) as HTMLButtonElement | undefined;
      expect(cardRadio).toBeDefined();
      expect(cardRadio?.className).toContain('min-h-[44px]');
      cardRadio!.click();
      fixture.detectChanges();

      const checkoutBtn = Array.from(sheet!.querySelectorAll('button')).find((btn) =>
        btn.textContent?.includes('Checkout')
      ) as HTMLButtonElement | undefined;
      expect(checkoutBtn).toBeDefined();
      expect(hasMin44pxTouchTarget(checkoutBtn!)).toBeTrue();
      checkoutBtn!.click();
      fixture.detectChanges();

      expect(emitted).toEqual([{ paymentMethod: 'card' }]);
    });
  });

  describe('MobileRestaurantTabsComponent', () => {
    let fixture: ComponentFixture<MobileRestaurantTabsComponent>;
    let component: MobileRestaurantTabsComponent;

    beforeEach(async () => {
      await TestBed.configureTestingModule({
        imports: [MobileRestaurantTabsComponent],
        providers: [provideRouter([])],
      }).compileComponents();

      doc = TestBed.inject(DOCUMENT);
      fixture = TestBed.createComponent(MobileRestaurantTabsComponent);
      component = fixture.componentInstance;
      fixture.componentRef.setInput('activeTab', 'tables');
      fixture.componentRef.setInput('badges', {
        tables: 4,
        menu: 0,
        checkout: 99,
        kds: 145,
        bills: 100,
      });
      fixture.detectChanges();
    });

    it('renders all 5 tabs under dir="ltr" and dir="rtl" with 44px touch targets and caps badges at 99+', () => {
      const expectedLabels = ['Tables', 'Menu', 'Checkout', 'KDS', 'Bills'];

      for (const dir of ['ltr', 'rtl'] as const) {
        doc.documentElement.setAttribute('dir', dir);
        fixture.detectChanges();

        const tabElements: NodeListOf<HTMLElement> = fixture.nativeElement.querySelectorAll('[role="tab"]');
        expect(tabElements.length).toBe(5);

        expectedLabels.forEach((label, idx) => {
          expect(tabElements[idx].textContent).toContain(label);
          expect(tabElements[idx].className).toContain('min-h-[44px]');
          expect(tabElements[idx].className).toContain('min-w-[44px]');
        });

        // Tables = 4, Checkout = 99, KDS = 145 -> 99+, Bills = 100 -> 99+
        expect(tabElements[0].textContent).toContain('4');
        expect(tabElements[2].textContent).toContain('99');
        expect(tabElements[2].textContent).not.toContain('99+');
        expect(tabElements[3].textContent).toContain('99+');
        expect(tabElements[4].textContent).toContain('99+');
      }

      const selected: MobileRestaurantTabId[] = [];
      component.tabSelected.subscribe((id) => selected.push(id));

      const kdsTab = fixture.nativeElement.querySelectorAll('[role="tab"]')[3] as HTMLElement;
      kdsTab.click();
      expect(selected).toEqual(['kds']);
    });
  });

  describe('MobileSyncDrawerComponent', () => {
    let fixture: ComponentFixture<MobileSyncDrawerComponent>;
    let component: MobileSyncDrawerComponent;
    let engineStub: ReturnType<typeof createMobileEngineStub>;
    let syncStub: ReturnType<typeof createMobileSyncStub>;

    beforeEach(async () => {
      engineStub = createMobileEngineStub();
      syncStub = createMobileSyncStub();
      syncStub.pendingCount.set(7);
      syncStub.syncedCount.set(42);
      syncStub.failedCount.set(2);

      await TestBed.configureTestingModule({
        imports: [MobileSyncDrawerComponent],
        providers: [
          { provide: MobileEngineService, useValue: engineStub },
          { provide: MobileSyncService, useValue: syncStub },
        ],
      }).compileComponents();

      doc = TestBed.inject(DOCUMENT);
      fixture = TestBed.createComponent(MobileSyncDrawerComponent);
      component = fixture.componentInstance;
      fixture.detectChanges();
    });

    it('renders under dir="ltr" and dir="rtl", toggles drawer open/closed, displays pending/failed counters, and enforces 44px targets', () => {
      for (const dir of ['ltr', 'rtl'] as const) {
        doc.documentElement.setAttribute('dir', dir);
        fixture.detectChanges();

        const pillBtn = fixture.nativeElement.querySelector(
          'button[aria-label="Open sync status drawer"]'
        ) as HTMLButtonElement | null;
        expect(pillBtn).not.toBeNull();
        expect(pillBtn?.className).toContain('min-h-[44px]');
        expect(pillBtn?.className).toContain('min-w-[44px]');
        expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();

        pillBtn!.click();
        fixture.detectChanges();

        expect(component.isOpen()).toBeTrue();
        const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement | null;
        expect(dialog).not.toBeNull();
        expect(dialog?.textContent).toContain('Pending');
        expect(dialog?.textContent).toContain('7');
        expect(dialog?.textContent).toContain('Synced');
        expect(dialog?.textContent).toContain('42');
        expect(dialog?.textContent).toContain('Failed');
        expect(dialog?.textContent).toContain('2');

        const closeBtn = dialog!.querySelector(
          'button[aria-label="Close sync status drawer"]'
        ) as HTMLButtonElement | null;
        expect(closeBtn).not.toBeNull();
        expect(closeBtn?.className).toContain('min-h-[44px]');
        expect(closeBtn?.className).toContain('min-w-[44px]');

        const syncNowBtn = Array.from(dialog!.querySelectorAll('button')).find((btn) =>
          btn.textContent?.includes('Sync Now')
        ) as HTMLButtonElement | undefined;
        expect(syncNowBtn).toBeDefined();
        expect(syncNowBtn?.className).toContain('min-h-[44px]');
        expect(syncNowBtn?.className).toContain('min-w-[44px]');

        closeBtn!.click();
        fixture.detectChanges();

        expect(component.isOpen()).toBeFalse();
        expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
      }
    });
  });
});
