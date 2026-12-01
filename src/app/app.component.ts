// app.component.ts
import { Component, Inject, OnInit } from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { RouterOutlet, Router, NavigationEnd } from '@angular/router';
import { DeviceConfigService } from './core/services/device-config.service';
import { filter } from 'rxjs/operators';
import { environment } from '../environments/environment';
import { isPosMode } from '../environments/environment.model';
import { TranslateService } from '@ngx-translate/core';

import { AuthService } from './core/services/auth.service';
import { CashierSessionService } from './core/services/cashier-session.service';
import { PrinterErrorModalComponent } from './shared/printer-error-modal/printer-error-modal.component';
import { UiThemeService } from './core/services/ui-theme.service';
import { BofcLayoutService } from './core/services/bofc-layout.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, PrinterErrorModalComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit {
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
      .subscribe((event: any) => {
        const url = event.urlAfterRedirects || event.url || '';
        const isPos = isPosMode(environment);
        const isBackoffice = url.includes('/backoffice');
        const root = document.documentElement;
        root.classList.remove('pos-theme', 'bofc-theme');
        root.classList.add(isBackoffice ? 'bofc-theme' : (isPos ? 'pos-theme' : 'bofc-theme'));
        root.setAttribute('data-app-mode', isBackoffice ? 'bofc' : (isPos ? 'pos' : 'bofc'));
        if (isBackoffice || !isPos) {
          this.bofcLayout.initDocumentClass();
        }
      });
  }

  async ngOnInit() {
    console.log('AppComponent initialized');

    // Check if we need to redirect to a specific sub-route (e.g. for desktop popup 404 bypass)
    const urlParams = new URLSearchParams(window.location.search);
    const targetRoute = urlParams.get('route');
    if (targetRoute) {
      console.log(`AppComponent: Redirecting to target route: /${targetRoute}`);
      await this.router.navigate([`/${targetRoute}`]);
      return; // Stop execution here so we bypass setup & auth checks for secondary windows
    }
    const preserveForcedLocalSetup = environment.localdev &&
      window.location.pathname === '/auth/setup' &&
      urlParams.get('forceSetup') === 'true';

    try {
      // Restore device config from disk (or localStorage) first
      await this.deviceConfig.restore();

      // Apply persistent language globally at boot
      this.initPersistentLanguage();

      // Apply org/tenant theme overrides when API provides ui_settings.theme
      this.uiTheme.applyFromNavigationStorage();
      this.bofcLayout.initDocumentClass();

      // Keep the local onboarding test URL on setup instead of applying the
      // normal startup redirect to login/dashboard.
      if (preserveForcedLocalSetup) {
        console.log('Local forced setup requested — preserving setup route.');
      // @ts-ignore
      } else if (window.go && window.go.main && window.go.main.App) {
        // Running inside Wails desktop app — check if already configured
        // @ts-ignore
        const isSetup = await window.go.main.App.IsAppSetup();
        console.log('Is app setup?', isSetup);

        if (isSetup) {
          await this.waitForBackend();
          if (this.authService.isLoggedIn()) {
            console.log('User already logged in — preserving session.');
            const currentPath = window.location.pathname;
            if (currentPath === '/' || currentPath === '/auth/login' || currentPath === '') {
              await this.router.navigate(['/dashboard']);
            }
          } else {
            console.log('Backend ready — clearing stale session & navigating to login...');
            if (isPosMode(environment)) {
              this.authService.logout();
              this.cashierSessionService.clearSession();
            }
            await this.router.navigate(['/auth/login']);
          }
        } else {
          console.log('Navigating to setup...');
          await this.router.navigate(['/auth/setup']);
        }
      } else if (isPosMode(environment)) {
        // Web mode fallback
        if (this.authService.isLoggedIn()) {
          console.log('User already logged in in POS mode — preserving session.');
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
      console.error('Error in AppComponent initialization:', err);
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

  /**
   * Polls IsBackendReady() every 500 ms until it returns true or the timeout
   * (10 seconds) is reached.
   */
  private waitForBackend(timeoutMs = 120000): Promise<void> {
    return new Promise((resolve) => {
      const interval = 500;
      let elapsed = 0;

      const check = async () => {
        try {
          // @ts-ignore
          const ready = await window.go.main.App.IsBackendReady();
          if (ready) {
            resolve();
            return;
          }
        } catch {
          // Ignore errors during startup polling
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
