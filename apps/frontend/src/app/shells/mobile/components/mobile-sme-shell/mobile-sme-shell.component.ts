import { CommonModule } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { UiProfileService } from '../../../../core/services/ui-profile.service';
import { MobileExperienceModeService } from '../../../../core/services/mobile-experience-mode.service';
import { MobileSyncDrawerComponent } from '../mobile-sync-drawer/mobile-sync-drawer.component';

interface SmeTab {
  id: 'sell' | 'stock' | 'reports' | 'alerts' | 'jobs';
  label: string;
  route: string;
  icon: string;
}

@Component({
  selector: 'app-mobile-sme-shell',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive, MobileSyncDrawerComponent],
  templateUrl: './mobile-sme-shell.component.html',
  styleUrls: ['./mobile-sme-shell.component.scss'],
})
export class MobileSmeShellComponent {
  private readonly router = inject(Router);
  readonly uiProfile = inject(UiProfileService);
  readonly modeService = inject(MobileExperienceModeService);

  readonly currency = computed(() => this.uiProfile.defaultCurrency() || 'SAR');
  readonly direction = computed<'ltr' | 'rtl'>(() => {
    const dir = this.uiProfile.textDirection();
    if (dir) return dir;
    const lang = this.uiProfile.primaryLanguage();
    return lang === 'ar' ? 'rtl' : 'ltr';
  });
  readonly tenantName = computed(() => this.resolveTenantName());

  // Strict isolation: show fiscal/compliance indicators only when explicitly enabled.
  readonly showZatca = computed(() => this.isExplicitlyEnabled('zatca'));
  readonly showFbr = computed(() => this.isExplicitlyEnabled('fbr'));
  readonly showSap = computed(() => this.isExplicitlyEnabled('sap'));

  readonly showJobs = computed(
    () => this.isExplicitlyEnabled('manufacturing') || this.isExplicitlyEnabled('work_orders'),
  );

  readonly tabs = computed<SmeTab[]>(() => {
    const base: SmeTab[] = [
      { id: 'sell', label: 'Sell', route: '/mobile/sme/sell', icon: 'sell' },
      { id: 'stock', label: 'Stock', route: '/mobile/sme/stock', icon: 'stock' },
      { id: 'reports', label: 'Reports', route: '/mobile/sme/reports', icon: 'reports' },
      { id: 'alerts', label: 'Alerts', route: '/mobile/sme/alerts', icon: 'alerts' },
    ];
    if (this.showJobs()) {
      base.push({ id: 'jobs', label: 'Jobs', route: '/mobile/sme/jobs', icon: 'jobs' });
    }
    return base;
  });

  switchToEnterprise(): void {
    const target = this.modeService.switchTo('enterprise_pos');
    void this.router.navigateByUrl(target);
  }

  openModePicker(): void {
    void this.router.navigateByUrl('/mobile/launch?pick=1');
  }

  private isExplicitlyEnabled(code: string): boolean {
    const flags = this.uiProfile.featureFlags();
    if (Object.prototype.hasOwnProperty.call(flags, code)) return flags[code] === true;
    const moduleKey = `module_${code}`;
    if (Object.prototype.hasOwnProperty.call(flags, moduleKey)) return flags[moduleKey] === true;
    return false;
  }

  private resolveTenantName(): string {
    try {
      const raw = sessionStorage.getItem('UI-navigations');
      if (!raw) return 'SME Workspace';
      const parsed = JSON.parse(raw);
      return parsed?.tenant?.name || parsed?.tenant?.tenant_name || parsed?.tenant_name || 'SME Workspace';
    } catch {
      return 'SME Workspace';
    }
  }
}
