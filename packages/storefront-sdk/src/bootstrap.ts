/**
 * @nembus/storefront-sdk - Module: bootstrap
 * 
 * Authenticates a storefront app and returns the app context.
 * Initialized strictly with { baseUrl, storefrontKey }.
 */
export interface BootstrapResult {
  storeApp: {
    storeId: number;
    defaultPriceListId: number;
    channelType: string;
    defaultCurrency: string;
    allowedCurrencies: string[];
    allowedPaymentMethods: string[];
    scopes: string[];
    whatsappOtpEnabled: boolean;
    metadata: Record<string, any>;
  };
  tenantSlug: string;
  organizationId: number;
}

/**
 * Initialize the SDK and bootstrap the app context.
 * 
 * @param baseUrl - The API base URL (e.g., "https://api.nembus.example.com")
 * @param storefrontKey - The storefront API key (sf_live_* prefix)
 * @returns Bootstrap result with store app context
 */
export async function bootstrap(baseUrl: string, storefrontKey: string): Promise<BootstrapResult> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/bootstrap`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Storefront-Key": storefrontKey,
    },
    body: JSON.stringify({
      storefrontKey,
    }),
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Bootstrap failed: ${response.status}`);
  }

  const result = await response.json();
  return result;
}