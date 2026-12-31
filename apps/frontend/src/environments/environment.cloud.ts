import { AppEnvironment } from './environment.model';

const runtimeHost =
  typeof window !== 'undefined' ? window.location.hostname : '';
const isLocalHost = runtimeHost === 'localhost' || runtimeHost === '127.0.0.1';
const runtimeOrigin =
  typeof window !== 'undefined' && window.location.origin.startsWith('http')
    ? window.location.origin
    : 'https://nembus.nashrms.com';

export const environment: AppEnvironment = {
  production: false,
  appMode: 'cloud',
  pos: false,
  localdev: false,
  baseUrl: isLocalHost ? runtimeOrigin : 'https://nembus.nashrms.com',
  m2mBootstrapSecret: '96a4f0d46e6b9ec8604766288a1f16767ef4c53c361c8dc3dfeb418a9cb7637c',
};
