import { Injectable, OnDestroy } from '@angular/core';
import { Store } from '@ngxs/store';
import { Subscription } from 'rxjs';
import { CartState } from '../store/cart/cart.state';
import { CartStateModel } from '../store/cart/cart.model';
import { environment } from '../../../environments/environment';
import { HttpClient } from '@angular/common/http';
import { RestaurantOrderState } from '../store/restaurant/restaurant-order.state';
import { RestaurantOrderStateModel } from '../store/restaurant/restaurant-order.model';

export const CFD_STORAGE_KEY = 'npos_cfd_last_payload';

@Injectable({
  providedIn: 'root'
})
export class CustomerDisplayService implements OnDestroy {
  private channel: BroadcastChannel | null = new BroadcastChannel('npos_customer_display');
  private displayWindow: Window | null = null;
  private isBroadcasting = false;
  private subscriptions = new Subscription();
  private stateApiBase = environment.baseUrl;
  private orderCompletedHoldUntil = 0;

  constructor(private store: Store, private http: HttpClient) {
    const bridge = (window as any)?.go?.main?.App;
    if (bridge?.GetLocalDisplayBaseURL) {
      Promise.resolve(bridge.GetLocalDisplayBaseURL()).then((base: string) => this.stateApiBase = base).catch(() => undefined);
    } else if (window.location.origin.startsWith('http')) {
      this.stateApiBase = window.location.origin;
    }
    // Listen for requests from the customer display (e.g. on reload) to send the current cart or restaurant order state
    if (this.channel) {
      this.channel.onmessage = (event) => {
        if (event.data && event.data.type === 'REQUEST_CURRENT_CART') {
          this.broadcastCurrentSnapshot();
        }
      };
    }
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.isBroadcasting = false;
    if (this.channel) {
      this.channel.onmessage = null;
      this.channel.close();
      this.channel = null;
    }
  }

  /**
   * Maps a RestaurantOrderStateModel (cafe/restaurant POS) into a CartStateModel
   * so the Customer Facing Display renders full item details, modifiers, notes, and totals.
   */
  static mapRestaurantOrderToCart(order: RestaurantOrderStateModel): CartStateModel {
    const subTotal = Number(order.subTotal) || 0;
    const discountPct = Number(order.discountPercentage) || 0;
    const discountAmount = Number(((subTotal * discountPct) / 100).toFixed(2));

    return {
      items: (order.items || []).map((item) => ({
        id: item.id,
        name: item.name,
        price: Number(item.unitPrice) || 0,
        quantity: Number(item.quantity) || 0,
        subtotal: Number(item.subtotal) || 0,
        menuItemId: item.menuItemId,
        productId: item.productId,
        selectedModifiers: (item.selectedModifiers || []).map((m) => ({
          id: m.id,
          name: m.name,
          priceAdjustment: Number(m.priceAdjustment) || 0
        })),
        selectedComboComponents: item.selectedComboComponents || [],
        notes: item.notes || ''
      })),
      subTotal,
      taxAmount: Number(order.taxAmount) || 0,
      totalAmount: Number(order.totalAmount) || 0,
      totalQuantity: Number(order.totalQuantity) || 0,
      discount: discountPct || undefined,
      discountAmount: discountAmount || undefined,
      customer: order.customer,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      orderType: order.orderType,
      tableId: order.tableId,
      tableName: order.tableName,
      restaurantStatus: order.status,
      notes: order.notes || ''
    };
  }

  private hasActiveRestaurantOrder(order: RestaurantOrderStateModel | null | undefined): boolean {
    return !!order && ((order.items?.length ?? 0) > 0 || !!order.customer?.name || !!order.orderId);
  }

  private broadcastCurrentSnapshot(): void {
    const restOrder = this.store.selectSnapshot(RestaurantOrderState.selectOrder);
    if (this.hasActiveRestaurantOrder(restOrder)) {
      this.broadcastCart(CustomerDisplayService.mapRestaurantOrderToCart(restOrder));
      return;
    }
    const currentCart = this.store.selectSnapshot(CartState.selectCart);
    this.broadcastCart(currentCart);
  }

  /**
   * Closes the customer-facing display window if it is open.
   */
  closeCustomerDisplay(): void {
    if (this.displayWindow && !this.displayWindow.closed) {
      this.displayWindow.close();
      this.displayWindow = null;
    }
  }

  /**
   * Opens the customer-facing display in a new window/tab.
   * If a secondary monitor is detected, automatically places it on that screen.
   */
  async openCustomerDisplay(): Promise<void> {
    if (this.displayWindow && !this.displayWindow.closed) {
      this.displayWindow.focus();
      return;
    }

    let left = 100;
    let top = 100;
    let width = 1024;
    let height = 768;

    try {
      // Check if Window Management API is supported and permission is granted
      if ('getScreenDetails' in window) {
        // @ts-ignore
        const screenDetails = await window.getScreenDetails();
        const secondary = screenDetails.screens.find((s: any) => !s.isPrimary);
        if (secondary) {
          left = secondary.availLeft;
          top = secondary.availTop;
          width = secondary.availWidth;
          height = secondary.availHeight;
          console.log(`🖥️ CustomerDisplay: Secondary screen detected! Opening at left=${left}, top=${top}`);
        }
      }
    } catch (err) {
      console.warn('⚠️ CustomerDisplay: Failed to query multi-screen details, using default bounds:', err);
    }

    // Opens the entrypoint index.html with a query parameter route indicating the target subroute.
    // This allows Wails to load the file successfully (no 404) and Angular handles the routing client-side.
    const wailsApp = (window as any)?.go?.main?.App;
    const baseUrl = wailsApp?.GetLocalDisplayBaseURL
      ? await wailsApp.GetLocalDisplayBaseURL()
      : (window.location.origin.startsWith('http') ? window.location.origin : environment.baseUrl);
    const displayUrl = `${String(baseUrl).replace(/\/$/, '')}/?route=customer-display`;
    if (wailsApp?.OpenExternalDisplayWindow) {
      try {
        await wailsApp.OpenExternalDisplayWindow(displayUrl, left, top, width, height);
        console.log('✅ CustomerDisplay: Edge app window launched');
        setTimeout(() => this.broadcastCurrentSnapshot(), 1000);
        return;
      } catch (error) {
        console.warn('Could not launch customer display in Edge; using a browser window.', error);
      }
    }
    this.displayWindow = window.open(
      displayUrl,
      'NPOS_CustomerDisplay',
      `left=${left},top=${top},width=${width},height=${height},menubar=no,toolbar=no,location=no,status=no,resizable=yes`
    );

    if (!this.displayWindow) {
      console.warn('⚠️ CustomerDisplay: Popup blocker blocked opening the customer display.');
    } else {
      console.log('✅ CustomerDisplay: Window successfully opened');

      // Instantly broadcast the current state so the freshly opened window has data
      setTimeout(() => {
        this.broadcastCurrentSnapshot();
      }, 1000);
    }
  }

  /**
   * Subscribes to both CartState (retail) and RestaurantOrderState (cafe/restaurant) changes
   * and forwards them to the Customer Facing Display BroadcastChannel.
   * This is safe to call multiple times; it will prevent duplicate subscriptions.
   */
  initBroadcasting(): void {
    if (this.isBroadcasting) return;

    this.isBroadcasting = true;
    this.subscriptions.add(
      this.store.select(CartState.selectCart).subscribe((cart) => {
        const restOrder = this.store.selectSnapshot(RestaurantOrderState.selectOrder);
        // Avoid overwriting an active restaurant/cafe order with an empty retail cart
        if (!cart?.items?.length && !cart?.customer?.name && this.hasActiveRestaurantOrder(restOrder)) {
          return;
        }
        this.broadcastCart(cart);
      })
    );

    this.subscriptions.add(
      this.store.select(RestaurantOrderState.selectOrder).subscribe((order) => {
        const retailCart = this.store.selectSnapshot(CartState.selectCart);
        // Avoid overwriting an active retail cart with an empty restaurant order
        if (!this.hasActiveRestaurantOrder(order) && (retailCart?.items?.length || retailCart?.customer?.name)) {
          return;
        }
        this.broadcastCart(CustomerDisplayService.mapRestaurantOrderToCart(order));
      })
    );
  }

  /**
   * Broadcasts that a cafe/restaurant order has been sent to the kitchen,
   * including full order details and the live App Clip tracking QR code.
   */
  broadcastOrderSentToKitchen(
    order: RestaurantOrderStateModel,
    qrDataUrl?: string | null,
    qrMode: 'order_tracker' | 'receipt' = 'order_tracker',
    qrUrl?: string | null
  ): void {
    const holdMs = qrMode === 'order_tracker' ? 25000 : 15000;
    this.orderCompletedHoldUntil = Date.now() + holdMs;
    const cartSnapshot = CustomerDisplayService.mapRestaurantOrderToCart(order);
    this.postMessage({
      type: 'ORDER_SENT_TO_KITCHEN',
      payload: cartSnapshot,
      qrDataUrl: qrDataUrl ?? null,
      qrMode,
      qrUrl: qrUrl ?? null
    });
  }

  /**
   * Broadcasts that the order has been completed successfully.
   * @param cart  The completed cart snapshot.
   * @param qrDataUrl  Optional QR code data-URL to display on the customer screen.
   * @param qrMode  Whether the QR launches the live order tracker App Clip or static receipt.
   * @param qrUrl  Optional App Clip / receipt URL encoded in the QR code.
   */
  broadcastOrderCompleted(
    cart: CartStateModel,
    qrDataUrl?: string | null,
    qrMode: 'order_tracker' | 'receipt' = 'receipt',
    qrUrl?: string | null
  ): void {
    const holdMs = qrMode === 'order_tracker' ? 25000 : 15000;
    this.orderCompletedHoldUntil = Date.now() + holdMs;
    this.postMessage({
      type: 'ORDER_COMPLETED',
      payload: cart,
      qrDataUrl: qrDataUrl ?? null,
      qrMode,
      qrUrl: qrUrl ?? null
    });
  }

  private broadcastCart(cart: CartStateModel): void {
    const hasActiveContent = Boolean((cart?.items && cart.items.length > 0) || cart?.customer?.name);
    if (hasActiveContent) {
      this.orderCompletedHoldUntil = 0;
    }
    const skipRemotePublish = !hasActiveContent && Date.now() < this.orderCompletedHoldUntil;
    this.postMessage(
      {
        type: 'CART_UPDATE',
        payload: cart
      },
      skipRemotePublish
    );
  }

  private postMessage(message: Record<string, any>, skipRemotePublish = false): void {
    try {
      localStorage.setItem(CFD_STORAGE_KEY, JSON.stringify({ ...message, timestamp: Date.now() }));
    } catch {
      // Ignore storage quota errors
    }
    try {
      this.channel?.postMessage(message);
    } catch (e) {
      console.error('CustomerDisplayService: Failed to broadcast message', e);
    }
    if (!skipRemotePublish) {
      this.publishState(message);
    }
  }

  private publishState(state: unknown): void {
    this.http.post(`${this.stateApiBase.replace(/\/$/, '')}/api/customer-display/state`, state).subscribe({
      error: error => console.debug('Customer display local API is not available:', error?.message || error)
    });
  }
}
