import { TestBed } from '@angular/core/testing';
import { UiThemeService } from './ui-theme.service';

describe('UiThemeService', () => {
  let service: UiThemeService;
  const root = (): HTMLElement => document.documentElement;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(UiThemeService);
  });

  afterEach(() => {
    service.resetTheme();
    sessionStorage.clear();
    localStorage.clear();
    root().removeAttribute('lang');
    root().removeAttribute('dir');
  });

  it('applies theme preset, tokens, brand aliases and density from ui_config', () => {
    sessionStorage.setItem(
      'UI-navigations',
      JSON.stringify({
        metadata: {
          ui_config: {
            theme_preset: 'emerald-light',
            theme_tokens: {
              '--brand-primary': '#16a34a',
              '--brand-accent': '#f59e0b',
              '--sidebar-bg': '#0f172a',
              '--custom-token': '1px',
            },
            sidebar_density: 'compact',
          },
        },
      }),
    );

    service.applyFromNavigationStorage();

    expect(root().getAttribute('data-theme-preset')).toBe('emerald-light');
    expect(root().style.getPropertyValue('--brand-primary')).toBe('#16a34a');
    expect(root().style.getPropertyValue('--app-color-primary')).toBe('#16a34a');
    expect(root().style.getPropertyValue('--app-color-selectedobj')).toBe('#f59e0b');
    expect(root().style.getPropertyValue('--app-color-header')).toBe('#0f172a');
    expect(root().style.getPropertyValue('--custom-token')).toBe('1px');
    expect(document.body.getAttribute('data-density')).toBe('compact');
  });

  it('ignores token keys that are not CSS custom properties', () => {
    service.applyProfileConfig({ theme_tokens: { 'brand-primary': '#000', '--brand-primary': '#fff' } });

    expect(root().style.getPropertyValue('brand-primary')).toBe('');
    expect(root().style.getPropertyValue('--brand-primary')).toBe('#fff');
  });

  it('applies profile localization when the user has not chosen a language', () => {
    service.applyProfileConfig({
      primary_language: 'ar',
      supported_languages: ['ar', 'en'],
      text_direction: 'rtl',
      default_locale: 'ar-SA',
      default_currency: 'sar',
    });

    expect(root().getAttribute('lang')).toBe('ar');
    expect(root().getAttribute('dir')).toBe('rtl');
    expect(root().getAttribute('data-profile-locale')).toBe('ar-SA');
    expect(root().getAttribute('data-profile-currency')).toBe('SAR');
  });

  it('derives text direction from the primary language when not supplied', () => {
    service.applyProfileConfig({ primary_language: 'ar' });
    expect(root().getAttribute('dir')).toBe('rtl');

    service.applyProfileConfig({ primary_language: 'en' });
    expect(root().getAttribute('dir')).toBe('ltr');
  });

  it('never overrides a manual language choice stored in localStorage', () => {
    localStorage.setItem('app_language', 'en');

    service.applyProfileConfig({ primary_language: 'ar', text_direction: 'rtl', default_locale: 'ar-SA' });

    expect(root().getAttribute('dir')).not.toBe('rtl');
    expect(root().getAttribute('data-profile-locale')).toBe('ar-SA');
  });

  it('resetTheme clears every applied token and attribute', () => {
    service.applyProfileConfig({
      theme_preset: 'rose-light',
      theme_tokens: { '--brand-primary': '#e11d48', '--extra': '2px' },
      sidebar_density: 'comfortable',
      default_locale: 'en-US',
      default_currency: 'USD',
    });

    service.resetTheme();

    expect(root().getAttribute('data-theme-preset')).toBeNull();
    expect(root().style.getPropertyValue('--brand-primary')).toBe('');
    expect(root().style.getPropertyValue('--extra')).toBe('');
    expect(root().style.getPropertyValue('--app-color-primary')).toBe('');
    expect(root().getAttribute('data-profile-locale')).toBeNull();
    expect(root().getAttribute('data-profile-currency')).toBeNull();
    expect(document.body.getAttribute('data-density')).toBeNull();
  });
});
