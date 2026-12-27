/**
 * @nembus/storefront-sdk - Module: cart
 * 
 * Cart operations: create, add items, get, checkout.
 */
export interface AddCartItemInput {
  product_id: number;
  product_variant_id?: number;
  quantity: number;
  uom_id: number;
  price_list_id: number;
  customization_details?: Record<string, any>;
  spec_template_id?: string;
}

export interface CartItem {
  id: string;
  product_id: number;
  product_variant_id?: number;
  quantity: number;
  unit_price: number;
  line_total: number;
  price_list_id: number;
  customization_details?: Record<string, any>;
}

export interface Cart {
  id: string;
  cart_number: string;
  organization_id: number;
  store_id: number;
  customer_id?: number;
  guest_identifier?: string;
  cart_status: string;
  channel?: string;
  subtotal: number;
  discount_amount: number;
  grand_total: number;
  currency_code: string;
  item_count: number;
  created_at: string;
  updated_at: string;
  items: CartItem[];
}

/**
 * Create a new cart.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param organizationId - The organization ID
 * @returns New cart
 */
export async function createCart(
  baseUrl: string,
  storefrontKey: string,
  organizationId: number
): Promise<Cart> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/carts`, {
    method: "POST",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ organization_id: organizationId }),
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Create cart failed: ${response.status}`);
  }

  return response.json();
}

/**
 * Get a cart by ID.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param cartId - The cart UUID
 * @returns Cart data
 */
export async function getCart(
  baseUrl: string,
  storefrontKey: string,
  cartId: string
): Promise<Cart> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/carts/${cartId}`, {
    method: "GET",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Get cart failed: ${response.status}`);
  }

  return response.json();
}

/**
 * Add an item to the cart.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param cartId - The cart UUID
 * @param itemInput - Item input with product ID, variant, quantity, etc.
 * @returns Added cart item
 */
export async function addCartItem(
  baseUrl: string,
  storefrontKey: string,
  cartId: string,
  itemInput: AddCartItemInput
): Promise<CartItem> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/carts/${cartId}/items`, {
    method: "POST",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(itemInput),
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Add cart item failed: ${response.status}`);
  }

  return response.json();
}

/**
 * Checkout a cart (atomic conversion to order).
 * 
 * This performs an atomic conversion with store_id binding,
 * allowed_payment_methods check, stock reserve, and CreateFromSalesOrder hooks.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param cartId - The cart UUID
 * @param checkoutInput - Checkout payload with customer details and payment method
 * @returns Order confirmation
 */
export async function checkoutCart(
  baseUrl: string,
  storefrontKey: string,
  cartId: string,
  checkoutInput: {
    customer_name: string;
    customer_email: string;
    customer_phone: string;
    shipping_address: string;
    city: string;
    country: string;
    postal_code?: string;
    notes?: string;
    payment_method: string;
  }
): Promise<{
  order_number: string;
  order_id?: string;
  subtotal: number;
  grand_total: number;
  currency_code: string;
}> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/carts/${cartId}/checkout`, {
    method: "POST",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(checkoutInput),
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Cart checkout failed: ${response.status}`);
  }

  return response.json();
}