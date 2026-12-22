import { Injectable } from '@angular/core';

/** Organization / navigation UI theme tokens — ready for per-tenant customization via API ui_settings */
export interface BofcThemeTokens {
  header?: string;
  primary?: string;
  accent?: string;
  surface?: string;
  radiusPill?: string;
}

/** Narrow subset of the server-driven `metadata.ui_config` envelope. */
export interface NavigationUIConfig {
  theme_preset?: string;
  theme_tokens?: Record<string, string>;
  sidebar_density?: string;
  primary_language?: string;
  supported_languages?: string[];
  text_direction?: string;
  default_locale?: string;
  default_currency?: string;
}

@Injectable({ providedIn: 'root' })
export class UiThemeService {
  /** CSS custom properties / attributes applied from ui_config, for a clean reset. */
  private readonly appliedKeys = new Set<string>();

  applyTheme(tokens: BofcThemeTokens): void {
    const root = document.documentElement;
    if (tokens.header) root.style.setProperty('--app-color-header', tokens.header);
    if (tokens.primary) root.style.setProperty('--app-color-primary', tokens.primary);
    if (tokens.accent) root.style.setProperty('--app-color-selectedobj', tokens.accent);
    if (tokens.surface) root.style.setProperty('--app-color-surface', tokens.surface);
    if (tokens.radiusPill) root.style.setProperty('--app-radius-pill', tokens.radiusPill);
  }

  /**
   * Applies the profile `ui_config`: theme preset attribute, theme tokens onto
   * `:root` CSS variables (brand tokens also aliased onto the legacy shell
   * variables) and `data-density` on `<body>`.
   *
   * Frozen markup (`layout-theme-toggle`, latest-design screens) is untouched:
   * only CSS variables/attributes are written.
   */
  applyProfileConfig(config: NavigationUIConfig | null | undefined): void {
    if (!config || typeof config !== 'object') return;
    const root = document.documentElement;

    if (config.theme_preset && config.theme_preset.trim()) {
      root.setAttribute('data-theme-preset', config.theme_preset.trim());
      this.appliedKeys.add('@data-theme-preset');
    }

    const tokens = config.theme_tokens ?? {};
    for (const [key, value] of Object.entries(tokens)) {
      if (!key.startsWith('--') || typeof value !== 'string' || !value.trim()) continue;
      root.style.setProperty(key, value);
      this.appliedKeys.add(key);
    }

    // Canonical brand tokens drive the existing shell variables.
    const aliases: Array<[string, string]> = [
      ['--brand-primary', '--app-color-primary'],
      ['--brand-accent', '--app-color-selectedobj'],
      ['--sidebar-bg', '--app-color-header'],
    ];
    for (const [brandToken, legacyToken] of aliases) {
      const value = tokens[brandToken];
      if (typeof value === 'string' && value.trim()) {
        root.style.setProperty(legacyToken, value);
        this.appliedKeys.add(legacyToken);
      }
    }

    if (config.sidebar_density && config.sidebar_density.trim()) {
      document.body.setAttribute('data-density', config.sidebar_density.trim());
      this.appliedKeys.add('@data-density');
    }

    this.applyLocalization(config);
  }

  /**
   * Applies profile localization (language + text direction) unless the user
   * picked a language manually (`app_language` / `preferredLanguage` in
   * localStorage always win). Locale and currency stay available as
   * `data-profile-locale` / `data-profile-currency` for downstream consumers.
   */
  private applyLocalization(config: NavigationUIConfig): void {
    const root = document.documentElement;

    const locale = typeof config.default_locale === 'string' ? config.default_locale.trim() : '';
    if (locale) root.setAttribute('data-profile-locale', locale);

    const currency =
      typeof config.default_currency === 'string' ? config.default_currency.trim().toUpperCase() : '';
    if (currency) root.setAttribute('data-profile-currency', currency);

    const manualLanguage =
      localStorage.getItem('app_language') ?? localStorage.getItem('preferredLanguage');
    if (manualLanguage) return;

    const primary =
      typeof config.primary_language === 'string' ? config.primary_language.trim().toLowerCase() : '';
    const direction =
      typeof config.text_direction === 'string' ? config.text_direction.trim().toLowerCase() : '';
    const resolvedDirection =
      direction === 'rtl' || direction === 'ltr'
        ? direction
        : primary === 'ar'
          ? 'rtl'
          : primary
            ? 'ltr'
            : '';

    if (primary) root.setAttribute('lang', primary);
    if (resolvedDirection) root.setAttribute('dir', resolvedDirection);
  }

  /** Read ui_settings / ui_config from navigation session data at boot. */
  applyFromNavigationStorage(): void {
    try {
      const raw = sessionStorage.getItem('UI-navigations');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const theme = parsed?.theme ?? parsed?.data?.[0]?.metadata?.theme;
      if (theme && typeof theme === 'object') {
        this.applyTheme(theme);
      }
      const uiConfig = parsed?.metadata?.ui_config ?? parsed?.ui_config;
      if (uiConfig && typeof uiConfig === 'object') {
        this.applyProfileConfig(uiConfig);
      }
    } catch {
      // no-op until API supplies theme payload
    }
  }

  resetTheme(): void {
    const root = document.documentElement;
    root.style.removeProperty('--app-color-header');
    root.style.removeProperty('--app-color-primary');
    root.style.removeProperty('--app-color-selectedobj');
    root.style.removeProperty('--app-color-surface');
    root.style.removeProperty('--app-radius-pill');
    for (const key of this.appliedKeys) {
      if (key.startsWith('--')) {
        root.style.removeProperty(key);
      }
    }
    this.appliedKeys.clear();
    root.removeAttribute('data-theme-preset');
    root.removeAttribute('data-profile-locale');
    root.removeAttribute('data-profile-currency');
    document.body.removeAttribute('data-density');

    // Restore the user's manual language choice (shell default) after a reset.
    const savedLanguage = localStorage.getItem('app_language');
    if (savedLanguage === 'ar' || savedLanguage === 'en') {
      root.setAttribute('lang', savedLanguage);
      root.setAttribute('dir', savedLanguage === 'ar' ? 'rtl' : 'ltr');
    }
  }
}
