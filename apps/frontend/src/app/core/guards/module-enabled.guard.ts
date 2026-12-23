import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { UiProfileService } from '../services/ui-profile.service';

/**
 * Route guard enforcing `ui_config.feature_flags`.
 *
 * Routes declare the flag they depend on:
 * `data: { moduleCode: 'mobile_kds' }`
 *
 * Unknown flags stay enabled (fail-open) so older navigation payloads never
 * remove routes; a flag explicitly set to `false` redirects to the
 * surface-aware landing route.
 */
export const moduleEnabledGuard: CanActivateFn = (route) => {
  const profile = inject(UiProfileService);
  const router = inject(Router);

  const moduleCode =
    (route.data?.['moduleCode'] as string | undefined) ??
    (route.data?.['module_code'] as string | undefined);

  if (!moduleCode || profile.isFeatureEnabled(moduleCode)) {
    return true;
  }
  return router.parseUrl(profile.landingFor());
};
