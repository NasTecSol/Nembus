import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { MobileExperienceMode, MobileExperienceModeService } from '../../../../core/services/mobile-experience-mode.service';
import { UiProfileService } from '../../../../core/services/ui-profile.service';

@Component({
  selector: 'app-mobile-mode-launch',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './mobile-mode-launch.component.html',
  styleUrls: ['./mobile-mode-launch.component.scss'],
})
export class MobileModeLaunchComponent implements OnInit {
  private readonly router = inject(Router);
  readonly modeService = inject(MobileExperienceModeService);
  readonly uiProfile = inject(UiProfileService);

  readonly selected = signal<MobileExperienceMode>(this.modeService.activeOrRecommended());
  readonly rememberChoice = signal<boolean>(this.modeService.remembered());
  readonly tenantName = signal<string>(this.resolveTenantName());
  readonly currency = signal<string>(this.uiProfile.defaultCurrency() || 'SAR');

  ngOnInit(): void {
    // Allow explicit "Switch Mode" to open picker even when a remembered mode exists.
    const forcePick =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('pick') === '1';
    if (forcePick) {
      return;
    }
    const remembered = this.modeService.rememberedRoute();
    if (remembered) {
      void this.router.navigateByUrl(remembered, { replaceUrl: true });
    }
  }

  select(mode: MobileExperienceMode): void {
    this.selected.set(mode);
  }

  continue(): void {
    const mode = this.selected();
    this.modeService.setMode(mode, this.rememberChoice());
    void this.router.navigateByUrl(this.modeService.routeForMode(mode), { replaceUrl: true });
  }

  toggleRemember(): void {
    const next = !this.rememberChoice();
    this.rememberChoice.set(next);
    this.modeService.setRemembered(next);
  }

  isSelected(mode: MobileExperienceMode): boolean {
    return this.selected() === mode;
  }

  recommendedLabel(mode: MobileExperienceMode): string {
    return this.modeService.recommendedMode() === mode ? 'Recommended for your profile' : 'Available for all tenants';
  }

  private resolveTenantName(): string {
    try {
      const raw = sessionStorage.getItem('UI-navigations');
      if (!raw) return 'Your Business';
      const parsed = JSON.parse(raw);
      return parsed?.tenant?.name || parsed?.tenant?.tenant_name || parsed?.tenant_name || 'Your Business';
    } catch {
      return 'Your Business';
    }
  }
}
