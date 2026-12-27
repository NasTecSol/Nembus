/**
 * @nembus/storefront-sdk - Module: orders
 * 
 * Order history and details retrieval.
 */
export interface OrderSummary {
  order_number: string;
  order_id: string;
  organization_id: number;
  store_id: number;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  grand_total: number;
  currency_code: string;
  status: string;
  created_at: string;
}

export interface OrderDetails {
  order_number: string;
  order_id: string;
  organization_id: number;
  store_id: number;
  customer_id?: number;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  grand_total: number;
  currency_code: string;
  status: string;
  created_at: string;
  items?: Array<{
    product_id: number;
    product_variant_id?: number;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
}

/**
 * List storefront orders for the authenticated app.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param params - Optional filter and pagination
 * @returns Paginated order list
 */
export async function listOrders(
  baseUrl: string,
  storefrontKey: string,
  params: { status?: string; limit?: number; offset?: number } = {}
): Promise<{
  orders: OrderSummary[];
  total: number;
  limit: number;
  offset: number;
}> {
  const queryParams = new URLSearchParams();
  if (params.status) queryParams.append("status", params.status);
  if (params.limit !== undefined) queryParams.append("limit", String(params.limit));
  if (params.offset !== undefined) queryParams.append("offset", String(params.offset));

  const response = await fetch(`${baseUrl}/api/storefront/v1/orders?${queryParams.toString()}`, {
    method: "GET",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `List orders failed: ${response.status}`);
  }

  return response.json();
}

/**
 * Get a specific order by order number.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param orderNumber - The order number
 * @returns Order details
 */
export async function getOrder(
  baseUrl: string,
  storefrontKey: string,
  orderNumber: string
): Promise<OrderDetails> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/orders/${orderNumber}`, {
    method: "GET",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Get order failed: ${response.status}`);
  }

  return response.json();
}