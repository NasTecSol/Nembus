import { Injectable } from '@angular/core';

/** Organization / navigation UI theme tokens — ready for per-tenant customization via API ui_settings */
export interface BofcThemeTokens {
  header?: string;
  primary?: string;
  accent?: string;
  surface?: string;
  radiusPill?: string;
}

@Injectable({ providedIn: 'root' })
export class UiThemeService {
  applyTheme(tokens: BofcThemeTokens): void {
    const root = document.documentElement;
    if (tokens.header) root.style.setProperty('--app-color-header', tokens.header);
    if (tokens.primary) root.style.setProperty('--app-color-primary', tokens.primary);
    if (tokens.accent) root.style.setProperty('--app-color-selectedobj', tokens.accent);
    if (tokens.surface) root.style.setProperty('--app-color-surface', tokens.surface);
    if (tokens.radiusPill) root.style.setProperty('--app-radius-pill', tokens.radiusPill);
  }

  /** Read ui_settings from navigation session data when backend provides per-org theme overrides */
  applyFromNavigationStorage(): void {
    try {
      const raw = sessionStorage.getItem('UI-navigations');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const theme = parsed?.theme ?? parsed?.data?.[0]?.metadata?.theme;
      if (theme && typeof theme === 'object') {
        this.applyTheme(theme);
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
  }
}