import { Injectable, inject } from '@angular/core';
import { AppCapabilitiesService } from '../config/app-capabilities';
import { isMasterTenant } from '../utils/tenant-context';

/**
 * Server-driven UI envelope returned as `metadata.ui_config` by
 * `GET /api/navigation/user/:id` (see `usecase/buildUIConfig` in nembus-core).
 */
export interface UiConfig {
  profile_code?: string;
  theme_preset?: string;
  theme_tokens?: Record<string, string>;
  sidebar_density?: string;
  primary_language?: string;
  supported_languages?: string[];
  text_direction?: string;
  default_locale?: string;
  default_currency?: string;
  default_landing_route?: string;
  pinned_shortcuts?: string[];
  label_overrides?: Record<string, string>;
  feature_flags?: Record<string, boolean>;
  enabled_surfaces?: string[];
}

export type NavSurface = 'back_office' | 'pos' | 'mobile';

const NAV_STORAGE_KEY = 'UI-navigations';

/**
 * Single-frontend profile engine: reads the `ui_config` envelope persisted at
 * sign-in so Cloud BO, POS (embedded backoffice) and Mobile all resolve the
 * same profile, labels, feature flags and landing route.
 *
 * Always reads fresh from sessionStorage (navigation rotates per session).
 */
@Injectable({ providedIn: 'root' })
export class UiProfileService {
  private readonly capabilities = inject(AppCapabilitiesService);

  private navigationPayload(): any {
    try {
      const raw = sessionStorage.getItem(NAV_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  /** Merged profile + tenant override envelope; null when the backend predates v7. */
  uiConfig(): UiConfig | null {
    const payload = this.navigationPayload();
    const config = payload?.['metadata']?.['ui_config'] ?? payload?.['ui_config'];
    if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
    return config as UiConfig;
  }

  profileCode(): string {
    const config = this.uiConfig();
    if (!config?.profile_code) return '';
    return String(config.profile_code).trim().toLowerCase();
  }

  themePreset(): string | null {
    const preset = this.uiConfig()?.theme_preset;
    return typeof preset === 'string' && preset.trim() ? preset.trim() : null;
  }

  themeTokens(): Record<string, string> {
    const tokens = this.uiConfig()?.theme_tokens;
    if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(tokens)) {
      if (typeof value === 'string' && value.trim()) out[key] = value;
    }
    return out;
  }

  sidebarDensity(): string | null {
    const density = this.uiConfig()?.sidebar_density;
    return typeof density === 'string' && density.trim() ? density.trim() : null;
  }

  /** Profile primary language (`en`, `ar`, …) or null when the backend predates localization. */
  primaryLanguage(): string | null {
    const language = this.uiConfig()?.primary_language;
    return typeof language === 'string' && language.trim() ? language.trim().toLowerCase() : null;
  }

  supportedLanguages(): string[] {
    const languages = this.uiConfig()?.supported_languages;
    if (!Array.isArray(languages)) return [];
    return languages
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim().toLowerCase());
  }

  /** `rtl` / `ltr` from the profile envelope, or null when absent/invalid. */
  textDirection(): 'ltr' | 'rtl' | null {
    const direction = this.uiConfig()?.text_direction;
    if (typeof direction !== 'string') return null;
    const normalized = direction.trim().toLowerCase();
    return normalized === 'rtl' || normalized === 'ltr' ? normalized : null;
  }

  defaultLocale(): string | null {
    const locale = this.uiConfig()?.default_locale;
    return typeof locale === 'string' && locale.trim() ? locale.trim() : null;
  }

  defaultCurrency(): string | null {
    const currency = this.uiConfig()?.default_currency;
    return typeof currency === 'string' && currency.trim() ? currency.trim().toUpperCase() : null;
  }

  pinnedShortcuts(): string[] {
    const pinned = this.uiConfig()?.pinned_shortcuts;
    return Array.isArray(pinned) ? pinned.filter((item): item is string => typeof item === 'string') : [];
  }

  labelOverrides(): Record<string, string> {
    const overrides = this.uiConfig()?.label_overrides;
    if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(overrides)) {
      if (typeof value === 'string' && value.trim()) out[key] = value;
    }
    return out;
  }

  featureFlags(): Record<string, boolean> {
    const flags = this.uiConfig()?.feature_flags;
    if (!flags || typeof flags !== 'object' || Array.isArray(flags)) return {};
    const out: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(flags)) {
      if (typeof value === 'boolean') out[key] = value;
    }
    return out;
  }

  enabledSurfaces(): string[] {
    const surfaces = this.uiConfig()?.enabled_surfaces;
    return Array.isArray(surfaces) ? surfaces.filter((item): item is string => typeof item === 'string') : [];
  }

  /**
   * Feature-flag lookup for a module/flag code. Unknown codes stay enabled so
   * older payloads never remove navigation, and `module_<code>` aliases are
   * accepted for module-scoped flags.
   */
  isFeatureEnabled(code: string): boolean {
    if (!code) return true;
    const flags = this.featureFlags();
    if (Object.prototype.hasOwnProperty.call(flags, code)) return flags[code] !== false;
    const moduleKey = `module_${code}`;
    if (Object.prototype.hasOwnProperty.call(flags, moduleKey)) return flags[moduleKey] !== false;
    return true;
  }

  /**
   * Tenant integration entitlement (zatca | fbr | sap) as stamped by the
   * backend into `feature_flags.integration_<pack>`. Returns true when the
   * backend predates the flag so legacy behaviour (probe + handle 403) holds.
   */
  isIntegrationEnabled(pack: string): boolean {
    const flags = this.featureFlags();
    const key = `integration_${pack.toLowerCase()}`;
    return Object.prototype.hasOwnProperty.call(flags, key) ? flags[key] === true : true;
  }

  isModuleEnabled(moduleCode: string): boolean {
    return this.isFeatureEnabled(moduleCode);
  }

  /**
   * Resolves a display label from `label_overrides` (case/format tolerant),
   * falling back to the provided catalog name and finally a humanized code.
   */
  labelFor(code: string | null | undefined, fallback?: string | null): string {
    const key = (code ?? '').trim();
    const overrides = this.labelOverrides();
    const normalized: Record<string, string> = {};
    for (const [overrideKey, value] of Object.entries(overrides)) {
      normalized[overrideKey.trim().toLowerCase()] = value;
    }
    const candidates = [
      key.toLowerCase(),
      key.replace(/\s+/g, '_').toLowerCase(),
      key.replace(/_/g, '-').toLowerCase(),
      key.replace(/[\s-]+/g, '_').toLowerCase(),
    ].filter(Boolean);
    for (const candidate of candidates) {
      if (normalized[candidate]) return normalized[candidate];
    }
    if (fallback && fallback.trim()) return fallback;
    return this.humanize(key);
  }

  private humanize(code: string): string {
    return code
      .replace(/[_-]+/g, ' ')
      .trim()
      .replace(/\b\w/g, (char) => char.toUpperCase());
  }

  /** Surface of the running shell (cloud backoffice, POS or mobile). */
  currentSurface(): NavSurface {
    if (this.capabilities.isMobile) return 'mobile';
    if (this.capabilities.isPos) return 'pos';
    return 'back_office';
  }

  /**
   * Surface-aware `default_landing_route`:
   * - back_office: profile route unless it is a POS/mobile or master-only route
   * - pos: `/pos-dashboard*` mapped onto the POS shell `/dashboard*`
   * - mobile: `/mobile/*` (or an existing `/dashboard*` route)
   * Falls back to the shell home when the configured route does not apply.
   */
  landingFor(surface: NavSurface = this.currentSurface()): string {
    const fallback = surface === 'mobile' ? '/dashboard/pos' : '/dashboard';
    const configured = (this.uiConfig()?.default_landing_route ?? '').trim();
    if (!configured) return fallback;
    return this.normalizeLanding(configured, surface) ?? fallback;
  }

  private normalizeLanding(route: string, surface: NavSurface): string | null {
    const clean = route.split(/[?#]/)[0].trim();
    if (!clean.startsWith('/')) return null;

    const isAdminRoute = clean === '/admin' || clean.startsWith('/admin/');
    if (isAdminRoute && !isMasterTenant()) return null;

    const isPosRoute = /^\/pos-dashboard(\/|$)/.test(clean);
    const isMobileRoute = clean === '/mobile' || clean.startsWith('/mobile/');

    if (surface === 'back_office') {
      return isPosRoute || isMobileRoute ? null : clean;
    }
    if (surface === 'pos') {
      if (isMobileRoute) return null;
      if (isPosRoute) return `/dashboard${clean.slice('/pos-dashboard'.length)}`;
      return clean.startsWith('/dashboard') ? clean : null;
    }
    // mobile
    if (isPosRoute) return null;
    if (isMobileRoute) return clean;
    return clean.startsWith('/dashboard') ? clean : null;
  }
}
