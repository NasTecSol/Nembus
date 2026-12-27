/**
 * @nembus/storefront-sdk Core API Client
 * 
 * Makes authenticated calls to the Nembus storefront API.
 * All instances are initialized with { baseUrl, storefrontKey }.
 */
export class NembusApiClient {
  private baseUrl: string;
  private storefrontKey: string;
  private authToken: string | null = null;

  constructor(config: { baseUrl: string; storefrontKey: string }) {
    this.baseUrl = config.baseUrl;
    this.storefrontKey = config.storefrontKey;
    // Extract bearer token from storefront key (SHA-256 hash used server-side)
    this.authToken = `Bearer ${this.storefrontKey}`;
  }

  private async fetch<T>(endpoint: string, init: RequestInit = {}): Promise<T> {
    const url = new URL(endpoint, this.baseUrl).toString();
    const headers = {
      "Content-Type": "application/json",
      "X-Storefront-Key": this.storefrontKey,
      ...init.headers,
    };

    const response = await fetch(url, {
      ...init,
      headers,
      credentials: "include",
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(
        errorData.message || `API request failed: ${response.status}`
      );
    }

    return response.json() as Promise<T>;
  }

  /**
   * Set an auth token for subsequent requests (e.g., after OTP verification).
   */
  setAuthToken(token: string) {
    this.authToken = token;
  }
}