import { AppEnvironment } from './environment.model';

export const environment: AppEnvironment = {
  production: false,
  appMode: 'mobile',
  pos: true,
  mobile: true,
  localdev: true,
  baseUrl: 'http://localhost:8080',
  m2mBootstrapSecret: '96a4f0d46e6b9ec8604766288a1f16767ef4c53c361c8dc3dfeb418a9cb7637c',
  cloudBaseUrl: 'https://nembus.nashrms.com',
  grpcAddress: 'nembus.nashrms.com:50051',
  zatcaEnv: 'sandbox',
};
