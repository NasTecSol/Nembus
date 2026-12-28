import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { UiProfileService } from '../services/ui-profile.service';

const NAV_STORAGE_KEY = 'UI-navigations';

function navHasSapModule(): boolean {
  try {
    const raw = sessionStorage.getItem(NAV_STORAGE_KEY);
    if (!raw) return false;
    const payload = JSON.parse(raw);
    const modules = Array.isArray(payload?.modules) ? payload.modules : [];
    return modules.some((m: any) => {
      const code = String(m?.code ?? m?.module_code ?? m?.moduleCode ?? m?.id ?? '').trim().toLowerCase();
      return code === 'sap';
    });
  } catch {
    return false;
  }
}

/**
 * Strict SAP entitlement guard (fail-closed).
 * SAP UI is visible only when the tenant's navigation/profile explicitly includes
 * the SAP module or an explicit SAP feature flag is enabled. Unknown/missing => block.
 */
export const sapEntitlementGuard: CanActivateFn = () => {
  const profile = inject(UiProfileService);
  const router = inject(Router);

  const flags = (profile.uiConfig()?.feature_flags ?? {}) as Record<string, boolean>;
  if (Object.prototype.hasOwnProperty.call(flags, 'sap') && flags['sap'] === false) {
    return router.parseUrl(profile.landingFor());
  }
  if (Object.prototype.hasOwnProperty.call(flags, 'sap') && flags['sap'] === true) {
    return true;
  }
  if (navHasSapModule()) {
    return true;
  }
  return router.parseUrl(profile.landingFor());
};
