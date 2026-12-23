import { AppEnvironment } from './environment.model';

declare global {
  interface Window {
    __NEMBUS_ENV__?: {
      baseUrl?: string;
    };
  }
}

const runtimeBaseUrl =
  typeof window !== 'undefined' &&
  window.__NEMBUS_ENV__?.baseUrl &&
  !window.__NEMBUS_ENV__.baseUrl.includes('${')
    ? window.__NEMBUS_ENV__.baseUrl
    : 'https://nembus.nashrms.com';

export const environment: AppEnvironment = {
  production: true,
  appMode: 'cloud',
  pos: false,
  localdev: false,
  baseUrl: runtimeBaseUrl,
  m2mBootstrapSecret: '96a4f0d46e6b9ec8604766288a1f16767ef4c53c361c8dc3dfeb418a9cb7637c',
};
