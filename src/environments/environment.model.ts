export type AppMode = 'cloud' | 'pos';

export interface AppEnvironment {
  production: boolean;
  appMode: AppMode;
  /** Backwards-compatible boolean flag derived from appMode === 'pos'. */
  pos: boolean;
  localdev: boolean;
  baseUrl: string;
  m2mBootstrapSecret: string;
}

export function isPosMode(env: Pick<AppEnvironment, 'appMode'>): boolean {
  return env.appMode === 'pos';
}

export function isCloudMode(env: Pick<AppEnvironment, 'appMode'>): boolean {
  return env.appMode === 'cloud';
}
