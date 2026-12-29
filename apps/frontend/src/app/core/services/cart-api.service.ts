import { Injectable, NgZone } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Store } from '@ngxs/store';
import { RefreshCartTotals, LoadCartItems, SetCartNotes } from '../store/cart/cart.actions';
import { CartState } from '../store/cart/cart.state';
import { CartStateModel } from '../store/cart/cart.model';
import { CashierSessionService } from './cashier-session.service';
import { NavPermissionService } from './nav-permission.service';

export interface OrderPaymentLegPayload {
  payment_id?: string;
  payment_method: string;
  payment_gateway?: string;
  amount: string;
  reference_number?: string;
  rrn?: string;
  auth_code?: string;
  card_scheme?: string;
  masked_pan?: string;
  metadata?: Record<string, any>;
}

@Injectable({
  providedIn: 'root',
})
export class CartApiService {
  private readonly apiUrl = environment.baseUrl;

  /** Debounce timer for cart refresh — avoids hammering GET /api/carts/{id} */
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private http: HttpClient,
    private ngZone: NgZone,
    private cashierSessionService: CashierSessionService,
    private navPermission: NavPermissionService
  ) {}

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

  private getTerminalCode(): string {
    const raw =
      localStorage.getItem('terminal_code') ||
      localStorage.getItem('terminal_name') ||
      (localStorage.getItem('terminal_id') ? `T${localStorage.getItem('terminal_id')}` : 'POS');
    return (raw || 'POS').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'POS';
  }

  private generateRandomHex6(): string {
    const bytes = new Uint8Array(3);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 3; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  /** Generate a terminal-scoped unique cart number */
  private buildCartNumber(): string {
    const now = new Date();
    const date = now.toISOString().split('T')[0].replace(/-/g, '');
    const terminalCode = this.getTerminalCode();
    const hex = this.generateRandomHex6();
    return `CART-${terminalCode}-${date}-${hex}`;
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
    cartType?: string;
    notes?: string;
    metadata?: any;
  }): Promise<string> {
    const url = `${this.apiUrl}/api/carts`;

    const payload = {
      billing_address: {},
      cart_number: this.buildCartNumber(),
      cart_status: 'active',
      cart_type: guest.cartType ?? 'standard',
      cashier_id: this.getCashierId(),
      channel: 'pos',
      coupon_code: '',
      created_by_user_id: this.getUserId(),
      customer_id: guest.customerId === 'guest-hardcoded' ? null : (guest.customerId ?? null),
      device_info: {},
      discount_code: '',
      expires_at: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
      guest_name: guest.name ?? '',
      guest_email: guest.email ?? '',
      guest_identifier: `guest-${Date.now()}`,
      guest_phone: guest.phone ?? '',
      metadata: {
        customer_name: guest.name ?? '',
        ...(guest.metadata || {})
      },
      notes: guest.notes ?? '',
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
        couponCode: cart.coupon_code || null,
      };

      console.log('Dispatching server totals:', serverValues);

      this.ngZone.run(() => {
        // Sync items list if it is returned as an array in the response
        const itemsList = res?.data?.items ?? res?.items;
        const currentCart = store.selectSnapshot<CartStateModel>(CartState.selectCart);
        const existingItems = currentCart?.items || [];
        let returnItems = existingItems.filter((e: any) => e.isReturn);

        // If NGXS state lacks return items (e.g. resuming draft/abandoned exchange cart), check cart metadata
        const cartMetadata = cart.metadata || (res?.data?.cart?.metadata) || (res?.data?.metadata);
        if (returnItems.length === 0 && cartMetadata?.return_items && Array.isArray(cartMetadata.return_items)) {
          returnItems = cartMetadata.return_items.map((ritem: any) => ({
            id: `return_${ritem.product_id}_${Date.now()}_${Math.random()}`,
            productId: ritem.product_id,
            product_id: ritem.product_id,
            product_variant_id: ritem.product_variant_id || null,
            line_id: ritem.line_id,
            name: ritem.product_name,
            price: ritem.unit_price,
            quantity: ritem.quantity,
            barcode: ritem.product_sku || '',
            itemNo: ritem.product_sku || '',
            isReturn: true,
            condition: ritem.condition,
            restock: ritem.restock,
            returnReason: ritem.reason,
            originalBillNumber: cartMetadata.original_bill_number,
            originalTransactionId: cartMetadata.original_transaction_id,
            original_transaction_id: cartMetadata.original_transaction_id,
            subtotal: ritem.subtotal,
            taxAmount: ritem.tax_amount,
            totalAmount: ritem.total
          }));
        }

        let restaurantPromotionPriceReduction = 0;
        if (Array.isArray(itemsList)) {
          const mappedItems = itemsList.map((item: any) => {
            const prodId = item.product_id || item.product?.id;
            const priceListId = item.price_list_id || item.price_list?.id || 0;
            const uomId = item.uom_id || item.product_package?.uom_id || item.product_package?.id || 0;
            const variantId = item.product_variant_id || item.product_variant?.id || 0;
            const uniqueId = `${prodId}_${priceListId}_${uomId}_${variantId}`;

            const existing = existingItems.find((e: any) => 
              (e.cartItemId && String(e.cartItemId) === String(item.id)) || 
              String(e.id) === uniqueId
            );
            const packageSize = item.product_package
              ? `${item.product_package.uom_name} (${item.product_package.uom_code})`
              : (item.uom_name || existing?.size);
            const serverUnitPrice = Number(item.unit_price ?? item.price);
            const keepMenuPromotionPrice = !!existing?.isPromotional &&
              Number(existing.price) > 0 && Number.isFinite(serverUnitPrice) &&
              serverUnitPrice > Number(existing.price);
            if (keepMenuPromotionPrice) {
              restaurantPromotionPriceReduction += (serverUnitPrice - Number(existing.price)) * Number(item.quantity || 0);
            }

            return {
              id: existing?.id || uniqueId,
              name: item.product_name || item.product?.name || existing?.name || 'Unknown Item',
              price: keepMenuPromotionPrice
                ? Number(existing.price)
                : (serverUnitPrice || existing?.price || 0),
              quantity: Number(item.quantity),
              cartItemId: String(item.id),
              productId: Number(prodId) || existing?.productId,
              barcode: existing?.barcode || item.product?.barcode || item.product?.barcodes?.[0] || '',
              itemNo: item.product_sku || item.product?.item_code || existing?.itemNo || '',
              category: item.category_name || (typeof item.product?.category === 'string' ? item.product.category : item.product?.category?.name) || item.category || item.product?.category_name || existing?.category || '',
              image: item.product?.image_url || existing?.image,
              size: packageSize,
              availableStock: existing?.availableStock ?? item.product?.quantity_available,
              stockUnitsPerQuantity: existing?.stockUnitsPerQuantity,
              stockUomCode: existing?.stockUomCode || item.product?.uom_code,
              wholesaleQuantityStep: existing?.wholesaleQuantityStep,
              wholesaleMaxQuantity: existing?.wholesaleMaxQuantity,
              selectedModifiers: existing?.selectedModifiers,
              selectedComboComponents: existing?.selectedComboComponents,
              notes: existing?.notes,
              menuItemId: existing?.menuItemId,
              priceListId: Number(item.price_list_id ?? item.price_list?.id) || existing?.priceListId,
              isPromotional: existing?.isPromotional,
              promotionName: existing?.promotionName,
              discountPercent: existing?.discountPercent,
              taxAmount: !keepMenuPromotionPrice && item.tax_amount !== undefined && item.tax_amount !== null
                ? Number(item.tax_amount)
                : existing?.taxAmount,
              totalAmount: !keepMenuPromotionPrice && (item.line_total ?? item.total_amount) !== undefined && (item.line_total ?? item.total_amount) !== null
                ? Number(item.line_total ?? item.total_amount)
                : existing?.totalAmount
            };
          });

          // Always preserve local return items that are loaded for an exchange
          const combinedItems = [...returnItems, ...mappedItems];
          store.dispatch(new LoadCartItems(combinedItems));
          console.log(`✅ Cart items synced: ${combinedItems.length} items (${returnItems.length} returns preserved)`);
        }

        let finalSubtotal = serverValues.subtotal;
        let finalTaxAmount = serverValues.taxAmount;
        let finalTotal = serverValues.total;

        if (restaurantPromotionPriceReduction > 0) {
          const serverTaxableAmount = Math.max(0, serverValues.subtotal - serverValues.discountAmount);
          const effectiveTaxRate = serverTaxableAmount > 0 ? serverValues.taxAmount / serverTaxableAmount : 0;
          const taxReduction = restaurantPromotionPriceReduction * effectiveTaxRate;
          finalSubtotal = Math.max(0, Number((finalSubtotal - restaurantPromotionPriceReduction).toFixed(2)));
          finalTaxAmount = Math.max(0, Number((finalTaxAmount - taxReduction).toFixed(2)));
          finalTotal = Math.max(0, Number((finalTotal - restaurantPromotionPriceReduction - taxReduction).toFixed(2)));
        }

        if (returnItems.length > 0) {
          const returnSubtotal = returnItems.reduce(
            (sum: number, it: any) => sum + (Number(it.price || 0) * Number(it.quantity || 0)),
            0
          );

          finalSubtotal = Number((serverValues.subtotal - returnSubtotal).toFixed(2));
          finalTaxAmount = serverValues.taxAmount; // Server tax is only for sales items; no tax returned on returns
          finalTotal = Number((serverValues.total - returnSubtotal).toFixed(2));
        }

        // Dispatch server totals (adjusted for return items if present)
        store.dispatch(
          new RefreshCartTotals(
            finalSubtotal,
            finalTaxAmount,
            finalTotal,
            serverValues.discountAmount,
            serverValues.couponCode
          )
        );
        if (cart.notes !== undefined) {
          store.dispatch(new SetCartNotes(cart.notes || ''));
        }
      });

      console.log(
        `✅ Cart totals refreshed: ` +
        `subtotal=${serverValues.subtotal}, ` +
        `tax=${serverValues.taxAmount}, ` +
        `total=${serverValues.total}, ` +
        `discount=${serverValues.discountAmount}`
      );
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
   * Parks a sale by marking it as draft.
   */
  async markCartAsDraft(cartId: string | number): Promise<any> {
    const url = `${this.apiUrl}/api/carts/${cartId}/status`;
    const payload = {
      cart_status: 'draft',
      converted_at: new Date().toISOString(), // Always UTC (ISO 8601 with Z)
    };
    console.log(`⏸️ Parking cart #${cartId} as draft`, payload);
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
   * GET /api/carts/drafts/by-cashier/{cashier_id}
   * Retrieves draft carts belonging to the currently logged-in cashier.
   * Used for the draft limit check and the abandoned-orders list panel.
   */
  async getDraftsByCashier(cashierId?: number): Promise<any> {
    const id = cashierId ?? this.getCashierId();
    const url = `${this.apiUrl}/api/carts/drafts/by-cashier/${id}`;
    console.log(`🔍 Fetching draft carts for cashier ${id}...`);
    const response = await firstValueFrom(this.http.get<any>(url));
    console.log('✅ Cashier draft carts fetched:', response);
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
   * PUT /api/carts/{id}
   * Persists the selected payment method/gateway on the cart before checkout creates sales_orders_v2.
   */
  async updateCartPaymentMethod(
    cartId: string | number,
    totals: { subtotal: number; discountAmount: number; taxAmount: number; totalAmount: number },
    paymentMethod: string,
    paymentGateway: string = 'pos'
  ): Promise<any> {
    const url = `${this.apiUrl}/api/carts/${cartId}`;
    const payload = {
      subtotal: (totals.subtotal || 0).toFixed(2),
      discount_amount: (totals.discountAmount || 0).toFixed(2),
      tax_amount: (totals.taxAmount || 0).toFixed(2),
      shipping_amount: '0.00',
      total_amount: (totals.totalAmount || 0).toFixed(2),
      shipping_address: {},
      billing_address: {},
      payment_method: paymentMethod,
      payment_gateway: paymentGateway,
    };
    return firstValueFrom(this.http.put<any>(url, payload));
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
    paymentGateway: string = 'pos',
    amountTendered?: number,
    changeGiven?: number,
    payments?: OrderPaymentLegPayload[]
  ): Promise<any> {
    const url = `${this.apiUrl}/api/orders/${orderId}/payment-status`;
    const payload: any = {
      payment_status: paymentStatus,
      paid_amount: paidAmount.toFixed(2),   // API expects string e.g. "95.00"
      payment_method: paymentMethod,
      payment_gateway: paymentGateway,
    };

    if (amountTendered !== undefined && !isNaN(amountTendered)) {
      payload.amount_tendered = amountTendered.toFixed(2);
      payload.tendered_amount = amountTendered.toFixed(2);
    }
    if (changeGiven !== undefined && !isNaN(changeGiven)) {
      payload.change_given = changeGiven.toFixed(2);
      payload.change_amount = changeGiven.toFixed(2);
      payload.change = changeGiven.toFixed(2);
    }
    if (payments && payments.length > 0) {
      payload.payments = payments;
    }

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
   * 1. PUT payment-status  { payment_status, paid_amount, payment_method, payment_gateway, amount_tendered, change_given }
   * 2. PUT fulfillment-status  { fulfillment_status: "fulfilled" }
   * 3. PUT status              { order_status: "fulfilled" }
   */
  async completeOrder(
    orderId: string | number,
    paymentStatus: string,
    paidAmount: number,
    paymentMethod: string,
    paymentGateway: string = 'pos',
    amountTendered?: number,
    changeGiven?: number,
    payments?: OrderPaymentLegPayload[]
  ): Promise<void> {
    if (!this.navPermission.canProcessSales()) {
      throw new Error('You do not have permission to process sales.');
    }
    if (!this.cashierSessionService.hasActiveSession()) {
      throw new Error('A valid open cashier session is required to complete this transaction.');
    }
    if (orderId === null || orderId === undefined || String(orderId).trim() === '') {
      throw new Error('A valid saved order is required to complete this transaction.');
    }

    await this.updatePaymentStatus(orderId, paymentStatus, paidAmount, paymentMethod, paymentGateway, amountTendered, changeGiven, payments);
    await this.updateFulfillmentStatus(orderId);
    await this.updateOrderStatus(orderId);
    console.log(`🎉 Order #${orderId} fully completed`);
  }

  /**
   * PUT /api/carts/{id}/status
   * Reverts a converted cart back to 'active' status and clears order reference.
   */
  async revertCartToActive(cartId: string | number, remarks: string = ''): Promise<any> {
    const url = `${this.apiUrl}/api/carts/${cartId}/status`;
    const payload: any = {
      cart_status: 'active',
      converted_at: '',
      converted_to_order_id: '',
      notes: remarks
    };
    if (remarks) {
      payload.metadata = {
        remarks: remarks
      };
    }
    console.log(`🔄 Reverting cart #${cartId} back to active with remarks: ${remarks}`);
    const response = await firstValueFrom(this.http.put<any>(url, payload));
    console.log('✅ Cart reverted to active:', response);
    return response;
  }

  async reopenCart(cartId: string | number): Promise<any> {
    const url = `${this.apiUrl}/api/carts/${cartId}/reopen`;
    console.log(`🔓 Reopening cart #${cartId} via API (no payload)`);
    const response = await firstValueFrom(this.http.post<any>(url, {}));
    console.log('✅ Cart reopened successfully:', response);
    return response;
  }

  /**
   * DELETE /api/orders/{id}
   * Permanently deletes an order.
   */
  async deleteOrder(orderId: string | number): Promise<any> {
    const url = `${this.apiUrl}/api/orders/${orderId}`;
    console.log(`🗑️ Deleting order #${orderId}`);
    const response = await firstValueFrom(this.http.delete<any>(url));
    console.log('✅ Order deleted:', response);
    return response;
  }

  /**
   * POST /api/orders/{id}/cancel
   * Cancels an order.
   */
  async cancelOrder(orderId: string | number): Promise<any> {
    const url = `${this.apiUrl}/api/orders/${orderId}/cancel`;
    console.log(`❌ Cancelling order #${orderId}`);
    const response = await firstValueFrom(this.http.post<any>(url, {}));
    console.log('✅ Order cancelled:', response);
    return response;
  }

  /**
   * Deletes order with fallback to cancelling if deletion fails.
   */
  async deleteOrCancelOrder(orderId: string | number): Promise<void> {
    try {
      await this.deleteOrder(orderId);
    } catch (err) {
      console.warn('⚠️ Order deletion failed, attempting cancellation instead:', err);
      try {
        await this.cancelOrder(orderId);
      } catch (cancelErr) {
        console.error('❌ Failed to cancel order:', cancelErr);
      }
    }
  }

  /**
   * POST /api/promotions/apply-coupon
   * Applies a coupon code to a cart using the promotions engine.
   */
  async applyCoupon(cartId: string | number, couponCode: string): Promise<any> {
    const url = `${this.apiUrl}/api/promotions/apply-coupon`;
    const payload = {
      cart_id: String(cartId),
      coupon_code: couponCode || "",
      organization_id: this.getOrganizationId()
    };
    console.log('🎫 Applying coupon to cart via promotion engine:', payload);
    const response = await firstValueFrom(this.http.post<any>(url, payload));
    console.log('✅ Coupon apply response:', response);
    return response;
  }

  /**
   * POST /api/promotions/validate-coupon
   * Validates a coupon code for a cart using the promotions engine without applying it.
   */
  async validateCoupon(cartId: string | number, couponCode: string): Promise<any> {
    const url = `${this.apiUrl}/api/promotions/validate-coupon`;
    const payload = {
      cart_id: String(cartId),
      coupon_code: couponCode || "",
      organization_id: this.getOrganizationId()
    };
    console.log('🎫 Validating coupon for cart via promotion engine:', payload);
    const response = await firstValueFrom(this.http.post<any>(url, payload));
    console.log('✅ Coupon validation response:', response);
    return response;
  }

  /**
   * GET /api/promotions
   * Lists all active promotions.
   */
  async getPromotions(): Promise<any[]> {
    const url = `${this.apiUrl}/api/promotions`;
    const orgId = this.getOrganizationId();
    const response = await firstValueFrom(this.http.get<any>(`${url}?organization_id=${orgId}`));
    console.log('📊 Promotions listed:', response);
    const candidates = [
      response,
      response?.data,
      response?.data?.data,
      response?.data?.promotions,
      response?.data?.items,
      response?.promotions,
      response?.items
    ];
    return candidates.find(Array.isArray) ?? [];
  }
}
