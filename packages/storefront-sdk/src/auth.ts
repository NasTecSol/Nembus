/**
 * @nembus/storefront-sdk - Module: auth
 * 
 * WhatsApp OTP authentication for storefront customers.
 * 
 * OTP flow:
 * 1. POST /api/storefront/v1/auth/otp/request - request OTP
 * 2. POST /api/storefront/v1/auth/otp/verify - verify OTP and get session cookie
 * 3. POST /api/storefront/v1/auth/otp/refresh - refresh session
 * 4. POST /api/storefront/v1/auth/otp/logout - logout
 */
export interface OtpRequest {
  phone_e164: string;
  /** Optional: organization context for multi-tenant setups */
  organization_id?: number;
}

export interface OtpVerifyRequest {
  otp_code: string;
}

/**
 * Response from OTP request endpoint.
 */
export interface OtpRequestResponse {
  success: boolean;
  request_id: string;
  expires_at: string;
  /** Short-lived session cookie set by the server */
  session_cookie?: string;
}

/**
 * Response from OTP verify endpoint.
 */
export interface OtpVerifyResponse {
  success: boolean;
  customer: {
    customer_id: number;
    organization_id: number;
    name?: string;
    email?: string;
    phone_e164?: string;
  };
  session: {
    access_token: string;
    expires_at: string;
    refresh_token?: string;
  };
  whatsapp_verified: boolean;
}

/**
 * Response from OTP refresh endpoint.
 */
export interface OtpRefreshResponse {
  success: boolean;
  session: {
    access_token: string;
    expires_at: string;
    refresh_token?: string;
  };
}

/**
 * Response from OTP logout endpoint.
 */
export interface OtpLogoutResponse {
  success: boolean;
  message: string;
}

/**
 * Request OTP for WhatsApp authentication.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param otpRequest - Phone number and optional organization ID
 * @returns OTP request response with request ID and expiry
 */
export async function requestOtp(
  baseUrl: string,
  storefrontKey: string,
  otpRequest: OtpRequest
): Promise<OtpRequestResponse> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/auth/otp/request`, {
    method: "POST",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(otpRequest),
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `OTP request failed: ${response.status}`);
  }

  return response.json();
}

/**
 * Verify OTP code and establish session.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param otpVerify - OTP code
 * @returns Verified customer and session data
 */
export async function verifyOtp(
  baseUrl: string,
  storefrontKey: string,
  otpVerify: OtpVerifyRequest
): Promise<OtpVerifyResponse> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/auth/otp/verify`, {
    method: "POST",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(otpVerify),
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `OTP verify failed: ${response.status}`);
  }

  return response.json();
}

/**
 * Refresh an existing session.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @returns Refreshed session data
 */
export async function refreshOtp(
  baseUrl: string,
  storefrontKey: string
): Promise<OtpRefreshResponse> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/auth/otp/refresh`, {
    method: "POST",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `OTP refresh failed: ${response.status}`);
  }

  return response.json();
}

/**
 * Logout and invalidate the current session.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @returns Logout response
 */
export async function logoutOtp(
  baseUrl: string,
  storefrontKey: string
): Promise<OtpLogoutResponse> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/auth/otp/logout`, {
    method: "POST",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `OTP logout failed: ${response.status}`);
  }

  return response.json();
}