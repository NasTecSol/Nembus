import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AppCapabilitiesService } from '../../../core/config/app-capabilities';
import { masterTenantGuard } from './master-tenant.guard';

describe('masterTenantGuard', () => {
  let navigate: jasmine.Spy;

  beforeEach(() => {
    localStorage.clear();
    navigate = jasmine.createSpy('navigateByUrl').and.resolveTo(true);
    TestBed.configureTestingModule({
      providers: [
        AppCapabilitiesService,
        { provide: Router, useValue: { navigateByUrl: navigate } },
      ],
    });
  });

  afterEach(() => localStorage.clear());

  const run = () =>
    TestBed.runInInjectionContext(() => masterTenantGuard({} as any, {} as any));

  it('allows the master tenant', () => {
    localStorage.setItem('tenantId', 'master');
    expect(run()).toBeTrue();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('blocks every non-master tenant and redirects to the dashboard', () => {
    localStorage.setItem('tenantId', 'chezious');
    expect(run()).toBeFalse();
    expect(navigate).toHaveBeenCalled();
    expect(navigate.calls.mostRecent().args[0]).toContain('/dashboard');
  });

  it('blocks when no tenant context exists', () => {
    expect(run()).toBeFalse();
    expect(navigate).toHaveBeenCalled();
  });
});
