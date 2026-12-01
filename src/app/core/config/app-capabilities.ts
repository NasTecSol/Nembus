import { Inject, Injectable, InjectionToken, Optional } from '@angular/core';
import { environment } from '../../../environments/environment';
import { AppMode } from '../../../environments/environment.model';

export interface AppCapabilities {
  readonly mode: AppMode;
  readonly isPos: boolean;
  readonly isCloud: boolean;
  /** Thermal printers, biometric agents, and payment terminals */
  readonly hasLocalHardware: boolean;
  /** Desktop Wails Go bridge (window.go.main.App) */
  readonly hasWailsBridge: boolean;
  /** POS shift open/close session lifecycle */
  readonly hasCashierSession: boolean;
  /** Embedded /backoffice route prefix inside POS mode */
  readonly hasLocalBackoffice: boolean;
}

export function createAppCapabilities(
  mode: AppMode = environment.appMode
): AppCapabilities {
  const isPos = mode === 'pos';
  return {
    mode,
    isPos,
    isCloud: !isPos,
    hasLocalHardware: isPos,
    hasWailsBridge: isPos,
    hasCashierSession: isPos,
    hasLocalBackoffice: isPos,
  };
}

export const APP_CAPABILITIES = new InjectionToken<AppCapabilities>(
  'APP_CAPABILITIES',
  {
    providedIn: 'root',
    factory: () => createAppCapabilities(environment.appMode),
  }
);

@Injectable({ providedIn: 'root' })
export class AppCapabilitiesService {
  readonly capabilities: AppCapabilities;

  constructor(
    @Optional() @Inject(APP_CAPABILITIES) injected?: AppCapabilities
  ) {
    this.capabilities = injected ?? createAppCapabilities(environment.appMode);
  }

  get mode(): AppMode {
    return this.capabilities.mode;
  }

  get isPos(): boolean {
    return this.capabilities.isPos;
  }

  get isCloud(): boolean {
    return this.capabilities.isCloud;
  }

  get hasLocalHardware(): boolean {
    return this.capabilities.hasLocalHardware;
  }

  get hasWailsBridge(): boolean {
    return this.capabilities.hasWailsBridge;
  }

  get hasCashierSession(): boolean {
    return this.capabilities.hasCashierSession;
  }

  /**
   * Resolves a backoffice route path, prefixing `/backoffice` only when
   * running in POS mode where backoffice is mounted under `/backoffice`.
   */
  backofficeRoute(path: string): string {
    const normalized = path.startsWith('/') ? path : `/${path}`;
    if (
      this.capabilities.hasLocalBackoffice &&
      !normalized.startsWith('/backoffice')
    ) {
      return `/backoffice${normalized}`;
    }
    return normalized;
  }
}
