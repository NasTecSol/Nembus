declare const process: { env?: Record<string, string | undefined> };

export const storefrontConfig = {
  baseUrl: process?.env?.NEMBUS_API_BASE_URL ?? '',
  storefrontKey: process?.env?.NEMBUS_STOREFRONT_KEY ?? '',
} as const;

export function assertStorefrontConfig() {
  if (!storefrontConfig.baseUrl || !storefrontConfig.storefrontKey) {
    throw new Error('Missing NEMBUS_API_BASE_URL or NEMBUS_STOREFRONT_KEY');
  }
  return storefrontConfig;
}
