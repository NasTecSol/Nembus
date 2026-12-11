import { AppEnvironment, ZatcaEnvironment } from './environment.model';

interface MobileRuntimeEnv {
  baseUrl?: string;
  cloudBaseUrl?: string;
  grpcAddress?: string;
  zatcaEnv?: ZatcaEnvironment;
}

function readRuntimeValue(value?: string): string {
  return value && !value.includes('${') ? value : '';
}

const runtimeEnv: MobileRuntimeEnv | undefined =
  typeof window !== 'undefined'
    ? (window as Window & { __NEMBUS_ENV__?: MobileRuntimeEnv }).__NEMBUS_ENV__
    : undefined;

const runtimeZatcaEnv: ZatcaEnvironment =
  runtimeEnv?.zatcaEnv === 'sandbox' ||
  runtimeEnv?.zatcaEnv === 'simulation' ||
  runtimeEnv?.zatcaEnv === 'production'
    ? runtimeEnv.zatcaEnv
    : 'production';

export const environment: AppEnvironment = {
  production: true,
  appMode: 'mobile',
  pos: true,
  mobile: true,
  localdev: false,
  baseUrl: readRuntimeValue(runtimeEnv?.baseUrl) || 'http://127.0.0.1:8080',
  m2mBootstrapSecret: '96a4f0d46e6b9ec8604766288a1f16767ef4c53c361c8dc3dfeb418a9cb7637c',
  cloudBaseUrl: readRuntimeValue(runtimeEnv?.cloudBaseUrl) || 'https://nembus.nashrms.com',
  grpcAddress: readRuntimeValue(runtimeEnv?.grpcAddress) || 'nembus.nashrms.com:50051',
  zatcaEnv: runtimeZatcaEnv,
};
