/**
 * @nembus/storefront-sdk - Module: account
 * 
 * Customer account functions: saved addresses, profile, loyalty, etc.
 */
export interface CustomerAddress {
  id: number;
  customer_id: number;
  address_line1: string;
  address_line2?: string;
  city: string;
  province?: string;
  postal_code: string;
  country: string;
  is_default: boolean;
  created_at: string;
}

export interface CustomerMeResponse {
  customer_id: number;
  organization_id: number;
  name?: string;
  email?: string;
  phone_e164?: string;
  origin_channel?: string;
  whatsapp_verified: boolean;
  created_at: string;
}

/**
 * Get the current authenticated customer's profile.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @returns Customer profile data
 */
export async function me(
  baseUrl: string,
  storefrontKey: string
): Promise<CustomerMeResponse> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/auth/me`, {
    method: "GET",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Me request failed: ${response.status}`);
  }

  return response.json();
}

/**
 * Get saved addresses for the current customer.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @returns List of saved addresses
 */
export async function getSavedAddresses(
  baseUrl: string,
  storefrontKey: string
): Promise<CustomerAddress[]> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/account/addresses`, {
    method: "GET",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Get addresses failed: ${response.status}`);
  }

  const data = await response.json();
  return data.addresses || data;
}

/**
 * Set a default address for the customer.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param addressId - The address ID to set as default
 * @returns Success response
 */
export async function setDefaultAddress(
  baseUrl: string,
  storefrontKey: string,
  addressId: number
): Promise<{ success: boolean }> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/account/addresses/default`, {
    method: "POST",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ address_id: addressId }),
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Set default address failed: ${response.status}`);
  }

  return response.json();
}