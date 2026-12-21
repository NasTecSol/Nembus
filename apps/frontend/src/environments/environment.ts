import { AppEnvironment } from './environment.model';

const isLocalDev = false;

export const environment: AppEnvironment = {
  production: false,
  appMode: 'pos',
  pos: true,
  localdev: isLocalDev,
  baseUrl: isLocalDev ? 'https://nembus.nashrms.com' : 'http://localhost:8080',
  cloudBaseUrl: 'https://affiliates-peter-herbs-economics.trycloudflare.com',
  m2mBootstrapSecret: '96a4f0d46e6b9ec8604766288a1f16767ef4c53c361c8dc3dfeb418a9cb7637c',
};
