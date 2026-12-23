import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AppCapabilitiesService } from '../../../core/config/app-capabilities';
import { isMasterTenant } from '../../../core/utils/tenant-context';

/**
 * Blocks the tenant control plane (`/admin/tenants/*`) for every profile and
 * tenant except the master tenant. Mirrors the backend `requireMasterOperator`
 * guard and never relies on the sidebar merely hiding the link.
 */
export const masterTenantGuard: CanActivateFn = () => {
  const router = inject(Router);
  const capabilities = inject(AppCapabilitiesService);
  if (isMasterTenant()) {
    return true;
  }
  void router.navigateByUrl(capabilities.backofficeRoute('/dashboard'));
  return false;
};
