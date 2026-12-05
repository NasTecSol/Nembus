import { Inject, Injectable, InjectionToken, Optional } from '@angular/core';
import { environment } from '../../../environments/environment';
import { AppMode } from '../../../environments/environment.model';

export interface AppCapabilities {
  readonly mode: AppMode;
  readonly isPos: boolean;
  readonly isCloud: boolean;
  /** Capacitor Mobile POS runtime */
  readonly isMobile: boolean;
  /** Embedded local mobile engine (e.g. gomobile / local SQLite runtime) */
  readonly usesLocalEngine: boolean;
  /** Native mobile hardware bridges (Capacitor Bluetooth/USB printers, camera, NFC) */
  readonly supportsNativeHardware: boolean;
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
  const isMobile = mode === 'mobile';
  const isDesktopPos = mode === 'pos';
  const isPos = isDesktopPos || isMobile;
  return {
    mode,
    isPos,
    isCloud: mode === 'cloud',
    isMobile,
    usesLocalEngine: isMobile,
    supportsNativeHardware: isMobile,
    hasLocalHardware: isPos,
    hasWailsBridge: isDesktopPos,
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

  get isMobile(): boolean {
    return this.capabilities.isMobile;
  }

  get usesLocalEngine(): boolean {
    return this.capabilities.usesLocalEngine;
  }

  get supportsNativeHardware(): boolean {
    return this.capabilities.supportsNativeHardware;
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
