import { AppEnvironment } from './environment.model';

export const environment: AppEnvironment = {
  production: true,
  appMode: 'pos',
  pos: true,
  localdev: false,
  baseUrl: 'http://localhost:8080',
  cloudBaseUrl: 'https://nembus.nashrms.com',
  m2mBootstrapSecret: '96a4f0d46e6b9ec8604766288a1f16767ef4c53c361c8dc3dfeb418a9cb7637c',
};
