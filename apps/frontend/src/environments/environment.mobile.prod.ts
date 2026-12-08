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
  m2mBootstrapSecret: '',
  cloudBaseUrl: readRuntimeValue(runtimeEnv?.cloudBaseUrl),
  grpcAddress: readRuntimeValue(runtimeEnv?.grpcAddress),
  zatcaEnv: runtimeZatcaEnv,
};
