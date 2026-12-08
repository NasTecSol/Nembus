import { AppEnvironment } from './environment.model';

export const environment: AppEnvironment = {
  production: false,
  appMode: 'mobile',
  pos: true,
  mobile: true,
  localdev: true,
  baseUrl: 'http://localhost:8080',
  m2mBootstrapSecret: '',
  cloudBaseUrl: 'http://localhost:8080',
  grpcAddress: 'localhost:50051',
  zatcaEnv: 'sandbox',
};
