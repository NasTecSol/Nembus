/**
 * Active-tenant helpers shared by navigation and route guards.
 *
 * The cloud backoffice stores the active tenant slug under `tenantId` at
 * sign-in; `tenant_slug` and `last_cloned_tenant` are legacy fallbacks used by
 * older shells (POS embedded backoffice, mobile).
 */
export function currentTenantSlug(): string {
  try {
    return (
      localStorage.getItem('tenantId') ||
      localStorage.getItem('tenant_slug') ||
      localStorage.getItem('last_cloned_tenant') ||
      ''
    )
      .trim()
      .toLowerCase();
  } catch {
    return '';
  }
}

/** True only when the active tenant is the master control-plane tenant. */
export function isMasterTenant(): boolean {
  return currentTenantSlug() === 'master';
}

/**
 * True when the route belongs to the master-only tenant control plane
 * (`/admin/tenants*`, optionally prefixed with `/backoffice` in POS mode).
 * Matching is segment-aware so `/admin/tenants-archive` is not master-only.
 */
export function isMasterOnlyRoute(path: string): boolean {
  const clean = (path || '').split(/[?#]/)[0].trim().toLowerCase();
  if (!clean) {
    return false;
  }
  const marker = '/admin/tenants';
  const idx = clean.indexOf(marker);
  if (idx < 0) {
    return false;
  }
  const rest = clean.slice(idx + marker.length);
  return rest === '' || rest.startsWith('/');
}
