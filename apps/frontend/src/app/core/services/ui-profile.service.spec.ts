import { TestBed } from '@angular/core/testing';
import { AppCapabilitiesService } from '../config/app-capabilities';
import { UiProfileService } from './ui-profile.service';

const storeNavigation = (payload: unknown): void =>
  sessionStorage.setItem('UI-navigations', JSON.stringify(payload));

describe('UiProfileService', () => {
  let service: UiProfileService;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [AppCapabilitiesService] });
    service = TestBed.inject(UiProfileService);
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('returns null config and shell fallbacks without a navigation payload', () => {
    expect(service.uiConfig()).toBeNull();
    expect(service.primaryLanguage()).toBeNull();
    expect(service.supportedLanguages()).toEqual([]);
    expect(service.textDirection()).toBeNull();
    expect(service.defaultLocale()).toBeNull();
    expect(service.defaultCurrency()).toBeNull();
    expect(service.landingFor('back_office')).toBe('/dashboard');
    expect(service.landingFor('pos')).toBe('/dashboard');
    expect(service.landingFor('mobile')).toBe('/dashboard/pos');
  });

  it('rejects invalid localization values instead of leaking them', () => {
    storeNavigation({
      metadata: {
        ui_config: { primary_language: '  ', supported_languages: 'ar', text_direction: 'sideways', default_currency: '' },
      },
    });

    expect(service.primaryLanguage()).toBeNull();
    expect(service.supportedLanguages()).toEqual([]);
    expect(service.textDirection()).toBeNull();
    expect(service.defaultCurrency()).toBeNull();
  });

  it('reads the merged ui_config envelope from response metadata', () => {
    storeNavigation({
      data: [],
      metadata: {
        ui_config: {
          profile_code: 'Retail',
          theme_preset: 'emerald-light',
          theme_tokens: { '--brand-primary': '#16a34a', '--sidebar-bg': '#0f172a', empty: '' },
          sidebar_density: 'comfortable',
          primary_language: 'AR',
          supported_languages: ['ar', 'en', 7],
          text_direction: 'rtl',
          default_locale: 'ar-SA',
          default_currency: 'sar',
          default_landing_route: '/dashboard',
          pinned_shortcuts: ['pos_dashboard', 42],
          label_overrides: { inventory_products: 'Items' },
          feature_flags: { mobile_kds: false, table_service: 'yes' },
          enabled_surfaces: ['back_office', 'pos', 'mobile', 7],
        },
      },
    });

    expect(service.profileCode()).toBe('retail');
    expect(service.themePreset()).toBe('emerald-light');
    expect(service.themeTokens()).toEqual({ '--brand-primary': '#16a34a', '--sidebar-bg': '#0f172a' });
    expect(service.sidebarDensity()).toBe('comfortable');
    expect(service.primaryLanguage()).toBe('ar');
    expect(service.supportedLanguages()).toEqual(['ar', 'en']);
    expect(service.textDirection()).toBe('rtl');
    expect(service.defaultLocale()).toBe('ar-SA');
    expect(service.defaultCurrency()).toBe('SAR');
    expect(service.pinnedShortcuts()).toEqual(['pos_dashboard']);
    expect(service.featureFlags()).toEqual({ mobile_kds: false });
    expect(service.enabledSurfaces()).toEqual(['back_office', 'pos', 'mobile']);
  });

  it('resolves labels case-insensitively with fallback then humanization', () => {
    storeNavigation({ metadata: { ui_config: { label_overrides: { inventory_products: 'Items' } } } });

    expect(service.labelFor('inventory_products')).toBe('Items');
    expect(service.labelFor('INVENTORY-PRODUCTS')).toBe('Items');
    expect(service.labelFor('unknown_code', 'Catalog Name')).toBe('Catalog Name');
    expect(service.labelFor('unknown_code')).toBe('Unknown Code');
    expect(service.labelFor(null)).toBe('');
  });

  it('fails open for unknown feature flags and closes only on explicit false', () => {
    expect(service.isFeatureEnabled('mobile_kds')).toBeTrue();

    storeNavigation({ metadata: { ui_config: { feature_flags: { mobile_kds: false, table_service: true } } } });

    expect(service.isFeatureEnabled('mobile_kds')).toBeFalse();
    expect(service.isFeatureEnabled('table_service')).toBeTrue();
    expect(service.isFeatureEnabled('offline_sync')).toBeTrue();
  });

  it('maps POS landing routes onto the POS shell and rejects surface mismatches', () => {
    storeNavigation({ metadata: { ui_config: { default_landing_route: '/pos-dashboard/restaurant-menu' } } });

    expect(service.landingFor('pos')).toBe('/dashboard/restaurant-menu');
    expect(service.landingFor('back_office')).toBe('/dashboard');
    expect(service.landingFor('mobile')).toBe('/dashboard/pos');
  });

  it('keeps mobile workspaces on the mobile surface', () => {
    storeNavigation({ metadata: { ui_config: { default_landing_route: '/mobile/kds' } } });

    expect(service.landingFor('mobile')).toBe('/mobile/kds');
    expect(service.landingFor('back_office')).toBe('/dashboard');
    expect(service.landingFor('pos')).toBe('/dashboard');
  });

  it('never lands a non-master tenant on master-only admin routes', () => {
    localStorage.setItem('tenantId', 'chezious');
    storeNavigation({ metadata: { ui_config: { default_landing_route: '/admin/tenants' } } });

    expect(service.landingFor('back_office')).toBe('/dashboard');
  });

  it('allows the master tenant on admin landing routes', () => {
    localStorage.setItem('tenantId', 'master');
    storeNavigation({ metadata: { ui_config: { default_landing_route: '/admin/tenants' } } });

    expect(service.landingFor('back_office')).toBe('/admin/tenants');
  });
});
