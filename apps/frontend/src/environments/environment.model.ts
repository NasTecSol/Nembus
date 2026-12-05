export type AppMode = 'cloud' | 'pos' | 'mobile';

export type ZatcaEnvironment = 'sandbox' | 'simulation' | 'production';

export interface AppEnvironment {
  production: boolean;
  appMode: AppMode;
  /** Backwards-compatible boolean flag derived from POS-capable modes (pos or mobile). */
  pos: boolean;
  /** True when running in the Capacitor mobile POS target. */
  mobile?: boolean;
  localdev: boolean;
  baseUrl: string;
  m2mBootstrapSecret: string;
  /** Cloud API base URL used by Mobile POS sync and provisioning. */
  cloudBaseUrl?: string;
  /** Cloud gRPC sync endpoint (host:port) used by Mobile POS. */
  grpcAddress?: string;
  /** Target ZATCA FATOORA environment. */
  zatcaEnv?: ZatcaEnvironment;
}

export function isPosMode(env: Pick<AppEnvironment, 'appMode'>): boolean {
  return env.appMode === 'pos' || env.appMode === 'mobile';
}

export function isCloudMode(env: Pick<AppEnvironment, 'appMode'>): boolean {
  return env.appMode === 'cloud';
}

export function isMobileMode(env: Pick<AppEnvironment, 'appMode'>): boolean {
  return env.appMode === 'mobile';
}
