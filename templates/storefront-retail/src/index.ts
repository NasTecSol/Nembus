import { createStorefrontSDK } from '../../../packages/storefront-sdk/src/index';
import { assertStorefrontConfig } from './config';

export function createRetailStorefront() {
  const cfg = assertStorefrontConfig();
  return createStorefrontSDK({ baseUrl: cfg.baseUrl, storefrontKey: cfg.storefrontKey });
}
