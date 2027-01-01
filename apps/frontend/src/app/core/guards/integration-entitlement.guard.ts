import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { UiProfileService } from '../services/ui-profile.service';

const NAV_STORAGE_KEY = 'UI-navigations';

export type IntegrationPackCode = 'zatca' | 'fbr' | 'sap';

function normalizeCode(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

function navHasIntegrationModule(pack: IntegrationPackCode): boolean {
  try {
    const raw = sessionStorage.getItem(NAV_STORAGE_KEY);
    if (!raw) return false;
    const payload = JSON.parse(raw);
    const modules = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.modules)
          ? payload.modules
          : Array.isArray(payload?.data?.modules)
            ? payload.data.modules
            : [];
    return modules.some((m: any) => {
      const code = normalizeCode(m?.code ?? m?.module_code ?? m?.moduleCode ?? m?.id);
      return code === pack;
    });
  } catch {
    return false;
  }
}

/**
 * Strict integration-pack entitlement guard (fail-closed).
 * A pack route is allowed only when the tenant navigation/profile explicitly
 * includes the pack module or an explicit feature flag enables it.
 * An explicit feature flag set to false always blocks.
 */
export function integrationEntitlementGuard(pack: IntegrationPackCode): CanActivateFn {
  return () => {
    const profile = inject(UiProfileService);
    const router = inject(Router);

    const flags = (profile.uiConfig()?.feature_flags ?? {}) as Record<string, boolean>;
    const hasFlag = Object.prototype.hasOwnProperty.call(flags, pack);
    if (hasFlag && flags[pack] === false) {
      return router.parseUrl(profile.landingFor());
    }
    if (hasFlag && flags[pack] === true) {
      return true;
    }
    if (navHasIntegrationModule(pack)) {
      return true;
    }
    return router.parseUrl(profile.landingFor());
  };
}

/** Backward-compatible SAP guard wrapper. */
export const sapEntitlementGuard: CanActivateFn = integrationEntitlementGuard('sap');
