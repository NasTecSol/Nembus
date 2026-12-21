import { TestBed } from '@angular/core/testing';
import { UiThemeService } from './ui-theme.service';

describe('UiThemeService', () => {
  let service: UiThemeService;
  const root = (): HTMLElement => document.documentElement;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(UiThemeService);
  });

  afterEach(() => {
    service.resetTheme();
    sessionStorage.clear();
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

  it('resetTheme clears every applied token and attribute', () => {
    service.applyProfileConfig({
      theme_preset: 'rose-light',
      theme_tokens: { '--brand-primary': '#e11d48', '--extra': '2px' },
      sidebar_density: 'comfortable',
    });

    service.resetTheme();

    expect(root().getAttribute('data-theme-preset')).toBeNull();
    expect(root().style.getPropertyValue('--brand-primary')).toBe('');
    expect(root().style.getPropertyValue('--extra')).toBe('');
    expect(root().style.getPropertyValue('--app-color-primary')).toBe('');
    expect(document.body.getAttribute('data-density')).toBeNull();
  });
});
