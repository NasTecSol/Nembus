import { Component, Inject, OnInit } from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { RouterOutlet, Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';
import { TranslateService } from '@ngx-translate/core';
import { environment } from '../../../environments/environment';
import { DeviceConfigService } from '../../core/services/device-config.service';
import { AuthService } from '../../core/services/auth.service';
import { CashierSessionService } from '../../core/services/cashier-session.service';
import { UiThemeService } from '../../core/services/ui-theme.service';
import { BofcLayoutService } from '../../core/services/bofc-layout.service';
import { PrinterErrorModalComponent } from '../../shared/printer-error-modal/printer-error-modal.component';
import { PosPrinterConfigModalComponent } from '../../shared/pos-printer-config-modal/pos-printer-config-modal.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, PrinterErrorModalComponent, PosPrinterConfigModalComponent],
  template: `
    <router-outlet></router-outlet>
    <app-printer-error-modal></app-printer-error-modal>
    <app-pos-printer-config-modal></app-pos-printer-config-modal>
  `,
})
export class PosAppComponent implements OnInit {
  constructor(
    private router: Router,
    private deviceConfig: DeviceConfigService,
    private translateService: TranslateService,
    private authService: AuthService,
    private cashierSessionService: CashierSessionService,
    private uiTheme: UiThemeService,
    private bofcLayout: BofcLayoutService,
    @Inject(DOCUMENT) private document: Document
  ) {
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe((event: NavigationEnd) => {
        const url = event.urlAfterRedirects || event.url || '';
        const isBackoffice = url.includes('/backoffice');
        const root = this.document.documentElement;
        root.classList.remove('pos-theme', 'bofc-theme');
        root.classList.add(isBackoffice ? 'bofc-theme' : 'pos-theme');
        root.setAttribute('data-app-mode', isBackoffice ? 'bofc' : 'pos');
        if (isBackoffice) {
          this.bofcLayout.initDocumentClass();
        }
      });
  }

  async ngOnInit(): Promise<void> {
    const urlParams = new URLSearchParams(window.location.search);
    const pairingCode = urlParams.get('pair_code');
    if (pairingCode) {
      try {
        const response = await fetch(`${window.location.origin}/api/kitchen/pair/exchange`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: pairingCode })
        });
        const result = await response.json();
        if (!response.ok || !result?.data?.access_token) throw new Error(result?.message || 'Station pairing failed');
        sessionStorage.setItem('kitchen_display_token', result.data.access_token);
        sessionStorage.setItem('kitchen_display_station_id', result.data.station_id);
        sessionStorage.setItem('kitchen_display_store_id', String(result.data.store_id));
        urlParams.delete('pair_code');
        const cleanUrl = `${window.location.pathname}?${urlParams.toString()}`;
        window.history.replaceState({}, '', cleanUrl);
      } catch (error) {
        console.error('Kitchen station pairing failed:', error);
        return;
      }
    }
    const handoffCode = urlParams.get('handoff');
    if (handoffCode) {
      try {
        const response = await fetch(`${window.location.origin}/api/display/handoff?code=${encodeURIComponent(handoffCode)}`);
        if (response.ok) {
          const data = await response.json();
          if (data?.token) {
            localStorage.setItem('token', data.token);
            sessionStorage.setItem('UI-navigations', sessionStorage.getItem('UI-navigations') || '[]');
          }
          if (data?.tenant_id) {
            localStorage.setItem('tenantId', data.tenant_id);
            localStorage.setItem('last_cloned_tenant', data.tenant_id);
          }
          if (data?.m2m_token && data?.m2m_tenant_id && data.m2m_tenant_id === data.tenant_id) {
            localStorage.setItem('pos_m2m_token', data.m2m_token);
            localStorage.setItem('pos_m2m_tenant_id', data.m2m_tenant_id);
          }
          if (data?.store_id) {
            localStorage.setItem('store_id', String(data.store_id));
          }
          if (data?.store_data) {
            localStorage.setItem('store_data', data.store_data);
          }
          if (data?.currency_code) {
            localStorage.setItem('currency_code', data.currency_code);
          }
        }
      } catch (error) {
        console.warn('Display handoff exchange failed:', error);
      } finally {
        urlParams.delete('handoff');
        const nextQuery = urlParams.toString();
        const cleanUrl = nextQuery ? `${window.location.pathname}?${nextQuery}` : window.location.pathname;
        window.history.replaceState({}, '', cleanUrl);
      }
    }
    const targetRoute = urlParams.get('route');
    if (targetRoute) {
      const queryParams: Record<string, string> = {};
      urlParams.forEach((value, key) => {
        if (key !== 'route') queryParams[key] = value;
      });
      await this.router.navigate([`/${targetRoute}`], { queryParams });
      return;
    }

    const preserveForcedLocalSetup =
      environment.localdev &&
      window.location.pathname === '/auth/setup' &&
      urlParams.get('forceSetup') === 'true';

    try {
      await this.deviceConfig.restore();
      this.initPersistentLanguage();
      this.uiTheme.applyFromNavigationStorage();
      this.bofcLayout.initDocumentClass();

      if (preserveForcedLocalSetup) {
        return;
      }

      const wailsApp = (window as any)?.go?.main?.App;
      if (wailsApp) {
        const isSetup = await wailsApp.IsAppSetup();
        if (isSetup) {
          await this.waitForBackend();
          if (this.authService.isLoggedIn()) {
            const currentPath = window.location.pathname;
            if (currentPath === '/' || currentPath === '/auth/login' || currentPath === '') {
              await this.router.navigate(['/dashboard']);
            }
          } else {
            this.authService.logout();
            this.cashierSessionService.clearSession();
            await this.router.navigate(['/auth/login']);
          }
        } else {
          await this.router.navigate(['/auth/setup']);
        }
      } else {
        // POS web-dev fallback (browser without Wails runtime)
        if (this.authService.isLoggedIn()) {
          const currentPath = window.location.pathname;
          if (currentPath === '/' || currentPath === '/auth/login' || currentPath === '') {
            await this.router.navigate(['/dashboard']);
          }
        } else {
          this.authService.logout();
          this.cashierSessionService.clearSession();
          await this.router.navigate(['/auth/login']);
        }
      }
    } catch (err) {
      console.error('Error in PosAppComponent initialization:', err);
    }
  }

  private initPersistentLanguage(): void {
    const savedLang = (localStorage.getItem('app_language') as 'en' | 'ar') || 'en';
    this.translateService.setDefaultLang('en');
    this.translateService.use(savedLang);

    const htmlTag = this.document.documentElement;
    htmlTag.setAttribute('lang', savedLang);
    htmlTag.setAttribute('dir', savedLang === 'ar' ? 'rtl' : 'ltr');
  }

  private waitForBackend(timeoutMs = 120000): Promise<void> {
    return new Promise((resolve) => {
      const interval = 500;
      let elapsed = 0;

      const check = async () => {
        try {
          const ready = await (window as any)?.go?.main?.App?.IsBackendReady();
          if (ready) {
            resolve();
            return;
          }
        } catch {
          // Ignore transient startup polling errors
        }

        elapsed += interval;
        if (elapsed >= timeoutMs) {
          console.warn('Backend readiness timeout reached — proceeding anyway');
          resolve();
          return;
        }

        setTimeout(check, interval);
      };

      check();
    });
  }
}
