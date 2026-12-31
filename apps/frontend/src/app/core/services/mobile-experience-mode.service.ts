import { Injectable, computed, inject, signal } from '@angular/core';
import { UiProfileService } from './ui-profile.service';

export type MobileExperienceMode = 'sme' | 'enterprise_pos';

interface StoredMobileExperienceMode {
  mode: MobileExperienceMode;
  remember: boolean;
}

const STORAGE_PREFIX = 'nembus_mobile_experience_mode';
const REMEMBER_PREFIX = 'nembus_mobile_experience_remember';

function isMode(value: unknown): value is MobileExperienceMode {
  return value === 'sme' || value === 'enterprise_pos';
}

@Injectable({ providedIn: 'root' })
export class MobileExperienceModeService {
  private readonly uiProfile = inject(UiProfileService);

  readonly mode = signal<MobileExperienceMode | null>(this.readMode());
  readonly remembered = signal<boolean>(this.readRemember());
  readonly recommendedMode = computed<MobileExperienceMode>(() => {
    const profile = this.uiProfile.profileCode();
    if (profile.startsWith('sme_') || profile === 'apparel_bespoke_atelier') {
      return 'sme';
    }
    return 'enterprise_pos';
  });

  /** Resolved mode for pre-selection (stored choice wins, else recommendation). */
  readonly activeOrRecommended = computed<MobileExperienceMode>(
    () => this.mode() ?? this.recommendedMode(),
  );

  setMode(mode: MobileExperienceMode, remember = this.remembered()): void {
    this.mode.set(mode);
    this.remembered.set(remember);
    this.writeMode(mode);
    this.writeRemember(remember);
  }

  setRemembered(remember: boolean): void {
    this.remembered.set(remember);
    this.writeRemember(remember);
    const current = this.mode();
    if (current) {
      this.writeMode(current);
    }
  }

  clearMode(): void {
    this.mode.set(null);
    this.remembered.set(false);
    try {
      localStorage.removeItem(this.storageKey());
      localStorage.removeItem(this.rememberKey());
    } catch {
      // ignore storage failures (private mode / quota)
    }
  }

  /**
   * Route for the selected mode. Enterprise POS respects restaurant profile
   * landing (tables) when available, otherwise defaults to /dashboard/pos.
   */
  routeForMode(mode: MobileExperienceMode): string {
    if (mode === 'sme') {
      return '/mobile/sme/sell';
    }
    const landing = this.uiProfile.landingFor('mobile');
    if (landing.startsWith('/dashboard/restaurant-tables') || landing.startsWith('/dashboard/pos')) {
      return landing;
    }
    return '/dashboard/pos';
  }

  /**
   * When the user remembered a choice, return its route; otherwise null so
   * the launch screen is shown.
   */
  rememberedRoute(): string | null {
    if (!this.remembered()) return null;
    const mode = this.mode();
    if (!mode) return null;
    return this.routeForMode(mode);
  }

  /** Switch mode and return the destination route. */
  switchTo(mode: MobileExperienceMode): string {
    this.setMode(mode, this.remembered());
    return this.routeForMode(mode);
  }

  /** Label for the switcher pill shown in the opposite-mode shell. */
  switchLabel(current: MobileExperienceMode): string {
    return current === 'sme' ? 'Switch to Enterprise POS' : 'Switch to SME Simple Mode';
  }

  alternateMode(current: MobileExperienceMode): MobileExperienceMode {
    return current === 'sme' ? 'enterprise_pos' : 'sme';
  }

  private tenantScope(): string {
    try {
      const raw = sessionStorage.getItem('UI-navigations');
      if (!raw) return 'anon';
      const parsed = JSON.parse(raw);
      const tenantId = parsed?.tenant?.tenant_id || parsed?.tenant_id || 'tenant';
      const userId = parsed?.user?.user_id || parsed?.user?.id || parsed?.user_id || 'user';
      return `${tenantId}:${userId}`;
    } catch {
      return 'anon';
    }
  }

  private storageKey(): string {
    return `${STORAGE_PREFIX}:${this.tenantScope()}`;
  }

  private rememberKey(): string {
    return `${REMEMBER_PREFIX}:${this.tenantScope()}`;
  }

  private readMode(): MobileExperienceMode | null {
    try {
      const raw = localStorage.getItem(this.storageKey());
      if (!raw) return null;
      // Support legacy plain string or JSON object
      if (isMode(raw)) return raw;
      const parsed = JSON.parse(raw) as Partial<StoredMobileExperienceMode>;
      return isMode(parsed.mode) ? parsed.mode : null;
    } catch {
      return null;
    }
  }

  private readRemember(): boolean {
    try {
      return localStorage.getItem(this.rememberKey()) === 'true';
    } catch {
      return false;
    }
  }

  private writeMode(mode: MobileExperienceMode): void {
    try {
      localStorage.setItem(this.storageKey(), mode);
    } catch {
      // ignore
    }
  }

  private writeRemember(remember: boolean): void {
    try {
      localStorage.setItem(this.rememberKey(), remember ? 'true' : 'false');
    } catch {
      // ignore
    }
  }
}
