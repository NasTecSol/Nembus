import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AppCapabilitiesService } from '../config/app-capabilities';
import { moduleEnabledGuard } from './module-enabled.guard';

describe('moduleEnabledGuard', () => {
  let parseUrl: jasmine.Spy;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    parseUrl = jasmine.createSpy('parseUrl').and.callFake((url: string) => ({ url }) as any);
    TestBed.configureTestingModule({
      providers: [
        AppCapabilitiesService,
        { provide: Router, useValue: { parseUrl } },
      ],
    });
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  const run = (data: Record<string, unknown> = {}) =>
    TestBed.runInInjectionContext(() => moduleEnabledGuard({ data } as any, {} as any));

  it('allows routes without a module code', () => {
    expect(run()).toBeTrue();
    expect(parseUrl).not.toHaveBeenCalled();
  });

  it('fails open when no feature flag is present', () => {
    expect(run({ moduleCode: 'mobile_kds' })).toBeTrue();
    expect(parseUrl).not.toHaveBeenCalled();
  });

  it('redirects to the landing route when the feature flag is false', () => {
    sessionStorage.setItem(
      'UI-navigations',
      JSON.stringify({
        metadata: {
          ui_config: { feature_flags: { mobile_kds: false }, default_landing_route: '/dashboard' },
        },
      }),
    );

    const result = run({ moduleCode: 'mobile_kds' });

    expect(parseUrl).toHaveBeenCalledWith('/dashboard');
    expect((result as any).url).toBe('/dashboard');
  });

  it('allows routes whose feature flag is explicitly true', () => {
    sessionStorage.setItem(
      'UI-navigations',
      JSON.stringify({ metadata: { ui_config: { feature_flags: { mobile_kds: true } } } }),
    );

    expect(run({ moduleCode: 'mobile_kds' })).toBeTrue();
    expect(parseUrl).not.toHaveBeenCalled();
  });
});
