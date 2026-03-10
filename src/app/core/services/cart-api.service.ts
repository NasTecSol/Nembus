import { Injectable, NgZone } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Store } from '@ngxs/store';
import { RefreshCartTotals } from '../store/cart/cart.actions';

@Injectable({
  providedIn: 'root',
})
export class CartApiService {
  private readonly apiUrl = environment.baseUrl;

  /** Debounce timer for cart refresh — avoids hammering GET /api/carts/{id} */
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private http: HttpClient, private ngZone: NgZone) {}

  // ─── Private helpers ───────────────────────────────────────────────────────

  private getDecodedToken(): any {
    const raw = localStorage.getItem('decoded');
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }

  private getStoreId(): number {
    return parseInt(localStorage.getItem('store_id') ?? '0', 10);
  }

  private getCashierId(): number {
    return parseInt(localStorage.getItem('cashier_id') ?? '0', 10);
  }

  private getTerminalId(): number {
    return parseInt(localStorage.getItem('terminal_id') ?? '0', 10);
  }

  private getOrganizationId(): number {
    const decoded = this.getDecodedToken();
    return parseInt(decoded?.organization_id ?? '1', 10);
  }

  private getUserId(): number {
    const decoded = this.getDecodedToken();
    return parseInt(decoded?.user_id ?? '1', 10);
  }

  /** Generate a simple unique cart number */
  private buildCartNumber(): string {
    const now = new Date();
    const date = now.toISOString().split('T')[0].replace(/-/g, '');
    const seq = String(Math.floor(Math.random() * 9999)).padStart(4, '0');
    return `CART-${date}-${seq}`;
  }

  // ─── Public API ────────────────────────────────────────────────────────────

  /**
   * POST /api/carts
   * Creates a new cart. For known customers pass customerId; for guests leave it null.
   * Returns the UUID of the created cart.
   */
  async createCart(guest: {
    name: string;
    phone: string;
    email?: string;
    customerId?: number | string | null;
  }): Promise<string> {
    const url = `${this.apiUrl}/api/carts`;

    const payload = {
      billing_address: {},
      cart_number: this.buildCartNumber(),
      cart_status: 'active',
      cart_type: 'standard',
      cashier_id: this.getCashierId(),
      channel: 'pos',
      coupon_code: '',
      created_by_user_id: this.getUserId(),
      customer_id: guest.customerId ?? null,
      device_info: {},
      discount_code: '',
      expires_at: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
      guest_email: guest.email ?? '',
      guest_identifier: `guest-${Date.now()}`,
      guest_phone: guest.phone,
      metadata: {},
      notes: '',
      organization_id: this.getOrganizationId(),
      pos_terminal_id: this.getTerminalId(),
      shipping_address: {},
      shipping_method: 'standard',
      store_id: this.getStoreId(),
    };

    console.log('🛒 Creating cart with payload:', payload);

    const response = await firstValueFrom(this.http.post<any>(url, payload));
    console.log('✅ Cart created:', response);

    // Support both { data: { id } } and { id } response shapes
    const cartId = response?.data?.id ?? response?.data?.cart?.id ?? response?.id;
    if (!cartId) {
      throw new Error('Cart creation failed: no cart ID in response');
    }

    return String(cartId);
  }

  /**
   * GET /api/carts/{id}
   * Returns the full cart with server-computed totals (subtotal, tax, total, discount).
   */
  async getCart(cartId: number | string): Promise<any> {
    const url = `${this.apiUrl}/api/carts/${cartId}`;
    const response = await firstValueFrom(this.http.get<any>(url));
    console.log(`📊 Cart fetched from server (id=${cartId}):`, response);
    return response;
  }

  /**
   * Schedules a debounced refresh of the server cart totals.
   * Fires 300 ms after the last call so rapid sequential mutations only
   * produce one GET /api/carts/{id} request.
   *
   * @param cartId  The backend cart ID
   * @param store   The NGXS Store — passed in to avoid circular DI
   */
scheduleCartRefresh(cartId: number | string, store: Store): void {
  if (this.refreshTimer) {
    clearTimeout(this.refreshTimer);
  }

  this.refreshTimer = setTimeout(async () => {
    this.refreshTimer = null;

    try {
      const res = await this.getCart(cartId);
      const cart = res?.data?.cart ?? res?.cart ?? res;

      // Extract server values with clear, intention-revealing names
      const serverValues = {
        subtotal: Number(cart.subtotal ?? 0),
        taxAmount: Number(cart.tax_amount ?? 0),
        total: Number(cart.total_amount ?? 0),
        discountAmount: Number(cart.discount_amount ?? 0),
      };

      console.log('Dispatching server totals:', serverValues);

      // Only dispatch when the server returns meaningful totals.
      // Prevents overwriting optimistic local values with zeros on empty cart.
      if (serverValues.total > 0 || serverValues.subtotal > 0) {
        this.ngZone.run(() => {
          store.dispatch(
            new RefreshCartTotals(
              serverValues.subtotal,
              serverValues.taxAmount,
              serverValues.total,
              serverValues.discountAmount
            )
          );
        });

        console.log(
          `✅ Cart totals refreshed: ` +
          `subtotal=${serverValues.subtotal}, ` +
          `tax=${serverValues.taxAmount}, ` +
          `total=${serverValues.total}, ` +
          `discount=${serverValues.discountAmount}`
        );
      } else {
        console.log('⚠️ Cart refresh skipped — server returned zero totals (cart probably empty)');
      }
    } catch (err) {
      console.warn('⚠️ Failed to refresh cart totals from server:', err);
    }
  }, 300);
}

  /**
   * POST /api/carts/{id}/items
   * Adds a single product line to the cart.
   * Returns the backend cart item UUID so callers can store it for future PATCH calls.
   */
  async addItemToCart(
    cartId: string | number,
    item: {
      product_id: any;
      product_variant_id?: number;
      quantity: number;
      uom_id: number;
      price_list_id?: number;
    }
  ): Promise<string | null> {
    const url = `${this.apiUrl}/api/carts/${cartId}/items`;

    const payload = {
      organization_id: this.getOrganizationId(),
      price_list_id: item.price_list_id ?? 1,
      product_id: item.product_id,
      // product_variant_id: item.product_variant_id ?? 0,
      quantity: item.quantity,
      uom_id: item.uom_id,
    };

    console.log(`🛒 Adding item to cart #${cartId}:`, payload);

    const response = await firstValueFrom(this.http.post<any>(url, payload));
    console.log('✅ Item added to cart:', response);

    // Return the backend cart item UUID for future PATCH calls
    const itemId = response?.data?.item_id ?? response?.data?.id ?? response?.id ?? null;
    return itemId ? String(itemId) : null;
  }

  /**
   * DELETE /api/cart-items/{item_id}
   * Deletes a single item from the cart.
   */
  async deleteCartItem(cartItemId: string): Promise<any> {
    const url = `${this.apiUrl}/api/cart-items/${cartItemId}`;
    console.log(`🗑️ Deleting cart item ${cartItemId}...`);
    const response = await firstValueFrom(this.http.delete<any>(url));
    console.log('✅ Cart item deleted:', response);
    return response;
  }

  /**
   * DELETE /api/carts/{id}
   * Deletes the entire cart.
   */
  async deleteCart(cartId: string | number): Promise<any> {
    const url = `${this.apiUrl}/api/carts/${cartId}`;
    console.log(`🗑️ Deleting cart #${cartId}...`);
    const response = await firstValueFrom(this.http.delete<any>(url));
    console.log('✅ Cart deleted:', response);
    return response;
  }

  /**
   * PATCH /api/cart-items/{item_id}/quantity
   * Updates the quantity of an existing cart item using delta quantity.
   */
  async updateCartItemQuantity(
    cartItemId: string,
    deltaQuantity: number
  ): Promise<void> {
    const url = `${this.apiUrl}/api/cart-items/${cartItemId}/quantity`;
    const payload = { delta_quantity: deltaQuantity.toFixed(2) };
    console.log(`✏️ Updating cart item qty (itemId=${cartItemId}, delta=${deltaQuantity})`);
    const response = await firstValueFrom(this.http.patch<any>(url, payload));
    console.log('✅ Cart item qty updated:', response);
  }

  /**
   * PUT /api/carts/{id}/status
   * Parks a sale by marking it as active/draft.
   */
  async markCartAsDraft(cartId: string | number): Promise<any> {
    const url = `${this.apiUrl}/api/carts/${cartId}/status`;
    const payload = {
      cart_status: 'active',
      converted_at: new Date().toISOString(),
      // converted_to_order_id can be passed if converting to an order
    };
    console.log(`⏸️ Parking cart #${cartId} as draft`);
    const response = await firstValueFrom(this.http.put<any>(url, payload));
    console.log('✅ Cart parked:', response);
    return response;
  }

  /**
   * GET /api/carts/abandoned
   * Retrieves a list of abandoned carts.
   */
  async getAbandonedCarts(): Promise<any> {
    const storeId = this.getStoreId();
    const url = `${this.apiUrl}/api/carts/abandoned?store_id=${storeId}`;
    console.log('🔍 Fetching abandoned carts for store', storeId, '...');
    const response = await firstValueFrom(this.http.get<any>(url));
    console.log('✅ Abandoned carts fetched:', response);
    return response;
  }

  /**
   * GET /api/carts/by-number/{cart_number}
   * Retrieves a cart by its cart_number to resume it.
   */
  async getCartByNumber(cartNumber: string): Promise<any> {
    const url = `${this.apiUrl}/api/carts/by-number/${cartNumber}`;
    console.log(`🔍 Fetching cart by number #${cartNumber}...`);
    const response = await firstValueFrom(this.http.get<any>(url));
    console.log('✅ Cart fetched by number:', response);
    return response;
  }

  /**
   * POST /api/carts/{id}/checkout
   * Initiates checkout for the given cart. Returns the checkout/order response.
   */
  async checkoutCart(cartId: string | number): Promise<any> {
    const url = `${this.apiUrl}/api/carts/${cartId}/checkout`;

    console.log(`\ud83d\uded2 Checking out cart #${cartId}`);

    const response = await firstValueFrom(this.http.post<any>(url, {}));
    console.log('✅ Cart checkout response:', response);

    return response;
  }


  // ─── Complete Order: 3-step sequence ───────────────────────────────────────

  /**
   * PUT /api/orders/{id}/payment-status
   * Step 1: Mark the order payment as completed.
   * Required body: { payment_status, paid_amount, payment_method, payment_gateway }
   */
  async updatePaymentStatus(
    orderId: string | number,
    paymentStatus: string,
    paidAmount: number,
    paymentMethod: string,
    paymentGateway: string = 'pos'
  ): Promise<any> {
    const url = `${this.apiUrl}/api/orders/${orderId}/payment-status`;
    const payload = {
      payment_status: paymentStatus,
      paid_amount: paidAmount.toFixed(2),   // API expects string e.g. "95.00"
      payment_method: paymentMethod,
      payment_gateway: paymentGateway,
    };
    console.log(`💳 Step 1 — Updating payment status for order #${orderId}`, payload);
    const response = await firstValueFrom(this.http.put<any>(url, payload));
    console.log('✅ Payment status updated:', response);
    return response;
  }

  /**
   * PATCH /api/orders/{id}/fulfillment-status
   * Step 2: Mark the order as fulfilled.
   */
  async updateFulfillmentStatus(orderId: string | number): Promise<any> {
    const url = `${this.apiUrl}/api/orders/${orderId}/fulfillment-status`;
    const payload = { fulfillment_status: 'fulfilled' };
    console.log(`📦 Step 2 — Updating fulfillment status for order #${orderId}`);
    const response = await firstValueFrom(this.http.put<any>(url, payload));
    console.log('✅ Fulfillment status updated:', response);
    return response;
  }

  /**
   * PATCH /api/orders/{id}/status
   * Step 3: Set the overall order status to fulfilled.
   */
  async updateOrderStatus(orderId: string | number): Promise<any> {
    const url = `${this.apiUrl}/api/orders/${orderId}/status`;
    const payload = { order_status: 'fulfilled' };
    console.log(`✔️  Step 3 — Updating order status for order #${orderId}`);
    const response = await firstValueFrom(this.http.put<any>(url, payload));
    console.log('✅ Order status updated:', response);
    return response;
  }

  /**
   * Runs all 3 steps in sequence to complete an order:
   * 1. PUT payment-status  { payment_status, paid_amount, payment_method, payment_gateway }
   * 2. PUT fulfillment-status  { fulfillment_status: "fulfilled" }
   * 3. PUT status              { order_status: "fulfilled" }
   */
  async completeOrder(
    orderId: string | number,
    paymentStatus: string,
    paidAmount: number,
    paymentMethod: string,
    paymentGateway: string = 'pos'
  ): Promise<void> {
    await this.updatePaymentStatus(orderId, paymentStatus, paidAmount, paymentMethod, paymentGateway);
    await this.updateFulfillmentStatus(orderId);
    await this.updateOrderStatus(orderId);
    console.log(`🎉 Order #${orderId} fully completed`);
  }
}
