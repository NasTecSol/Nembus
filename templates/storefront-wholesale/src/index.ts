import { createStorefrontSDK } from '../../../packages/storefront-sdk/src/index';
import { assertStorefrontConfig } from './config';

export function createWholesaleStorefront() {
  const cfg = assertStorefrontConfig();
  const sdk = createStorefrontSDK({ baseUrl: cfg.baseUrl, storefrontKey: cfg.storefrontKey });
  // Wholesale template: trade-login gated flows use the same 2 env vars;
  // channel/price-list/credit terms are resolved server-side by storefront_apps.
  return sdk;
}
