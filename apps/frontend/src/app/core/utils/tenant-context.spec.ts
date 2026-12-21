import {
  currentTenantSlug,
  isMasterOnlyRoute,
  isMasterTenant,
} from './tenant-context';

describe('tenant-context', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('resolves the active tenant from tenantId and lowercases it', () => {
    localStorage.setItem('tenantId', '  Master ');
    expect(currentTenantSlug()).toBe('master');
    expect(isMasterTenant()).toBeTrue();
  });

  it('falls back to legacy tenant_slug / last_cloned_tenant', () => {
    localStorage.setItem('tenant_slug', 'chezious');
    expect(currentTenantSlug()).toBe('chezious');
    localStorage.clear();
    localStorage.setItem('last_cloned_tenant', 'tst');
    expect(currentTenantSlug()).toBe('tst');
    expect(isMasterTenant()).toBeFalse();
  });

  it('treats a missing tenant as non-master', () => {
    expect(currentTenantSlug()).toBe('');
    expect(isMasterTenant()).toBeFalse();
  });

  it('matches /admin/tenants* segment-aware, including POS /backoffice prefix', () => {
    for (const route of [
      '/admin/tenants',
      '/admin/tenants/list',
      '/admin/tenants/new',
      '/admin/tenants/config/42',
      '/admin/tenants/catalog?tab=profiles',
      '/backoffice/admin/tenants/catalog',
    ]) {
      expect(isMasterOnlyRoute(route))
        .withContext(route)
        .toBeTrue();
    }
    for (const route of [
      '',
      '/dashboard',
      '/admin/organizations/list',
      '/admin/tenants-archive',
      '/tenants',
    ]) {
      expect(isMasterOnlyRoute(route))
        .withContext(route)
        .toBeFalse();
    }
  });
});
