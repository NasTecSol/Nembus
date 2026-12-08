import { Injectable } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';
import { Store } from '@ngxs/store';
import { CartState } from '../store/cart/cart.state';
import { CartStateModel } from '../store/cart/cart.model';
import { RestaurantOrderStateModel } from '../store/restaurant/restaurant-order.model';
import { RestaurantOrderState } from '../store/restaurant/restaurant-order.state';

@Injectable({
  providedIn: 'root'
})
export class CustomerDisplayService {
  private channel = new BroadcastChannel('npos_customer_display');
  private displayWindow: Window | null = null;
  private isBroadcasting = false;

  constructor(private store: Store, private router: Router) {
    // Listen for requests from the customer display (e.g. on reload) to send the current cart state
    this.channel.onmessage = (event) => {
      if (event.data && event.data.type === 'REQUEST_CURRENT_CART') {
        this.broadcastActiveCart();
      }
    };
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
    this.displayWindow = window.open(
      '/index.html?route=customer-display',
      'NPOS_CustomerDisplay',
      `left=${left},top=${top},width=${width},height=${height},menubar=no,toolbar=no,location=no,status=no,resizable=yes`
    );

    if (!this.displayWindow) {
      console.warn('⚠️ CustomerDisplay: Popup blocker blocked opening the customer display.');
    } else {
      console.log('✅ CustomerDisplay: Window successfully opened');
      
      // Instantly broadcast the current state so the freshly opened window has data
      setTimeout(() => {
        const currentCart = this.store.selectSnapshot(CartState.selectCart);
        this.broadcastCart(currentCart);
      }, 1000);
    }
  }

  /**
   * Subscribes to CartState changes and forwards them to the BroadcastChannel.
   * This is safe to call multiple times; it will prevent duplicate subscriptions.
   */
  initBroadcasting(): void {
    if (this.isBroadcasting) return;

    this.isBroadcasting = true;
    this.store.select(CartState.selectCart).subscribe((cart) => {
      this.broadcastActiveCart();
    });
    this.store.select(RestaurantOrderState.selectOrder).subscribe(() => {
      this.broadcastActiveCart();
    });
    this.router.events.pipe(filter(event => event instanceof NavigationEnd)).subscribe(() => {
      this.broadcastActiveCart();
    });
  }

  /** Broadcast restaurant basket updates using the customer display's cart shape. */
  broadcastRestaurantOrder(order: RestaurantOrderStateModel): void {
    this.broadcastCart(this.toCustomerDisplayCart(order));
  }

  /** Show the completed restaurant sale after the server confirms settlement. */
  broadcastRestaurantOrderCompleted(order: RestaurantOrderStateModel, qrDataUrl?: string | null): void {
    try {
      this.channel.postMessage({
        type: 'ORDER_COMPLETED',
        payload: this.toCustomerDisplayCart(order),
        qrDataUrl: qrDataUrl ?? null
      });
    } catch (e) {
      console.error('CustomerDisplayService: Failed to broadcast completed restaurant order', e);
    }
  }

  private broadcastActiveCart(): void {
    if (this.isRestaurantPosRoute(this.router.url)) {
      const restaurantOrder = this.store.selectSnapshot(RestaurantOrderState.selectOrder);
      this.broadcastRestaurantOrder(restaurantOrder);
      return;
    }
    this.broadcastCart(this.store.selectSnapshot(CartState.selectCart));
  }

  private isRestaurantPosRoute(url: string): boolean {
    const path = url.split(/[?#]/, 1)[0];
    return /^\/dashboard\/(restaurant-tables|restaurant-menu|restaurant-checkout|kitchen-orders|active-orders)(\/|$)/.test(path);
  }

  private toCustomerDisplayCart(order: RestaurantOrderStateModel): CartStateModel {
    const discountAmount = Number((order.subTotal * (order.discountPercentage || 0) / 100).toFixed(2));
    return {
      items: (order.items || []).map(item => ({
        id: item.id,
        name: item.name,
        price: Number(item.unitPrice) || 0,
        quantity: Number(item.quantity) || 0,
        subtotal: Number(item.subtotal) || 0,
        selectedModifiers: item.selectedModifiers || [],
        selectedComboComponents: item.selectedComboComponents || [],
        preparationTimeMin: item.preparationTimeMin,
        notes: item.notes || '',
        menuItemId: item.menuItemId
      })),
      subTotal: Number(order.subTotal) || 0,
      taxAmount: Number(order.taxAmount) || 0,
      totalAmount: Number(order.totalAmount) || 0,
      totalQuantity: Number(order.totalQuantity) || 0,
      discount: Number(order.discountPercentage) || 0,
      discountAmount,
      customer: order.customer,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      notes: order.notes,
      orderType: order.orderType,
      tableId: order.tableId,
      tableName: order.tableName,
      restaurantStatus: order.status,
      kitchenSentAt: order.kitchenSentAt,
      orderedAt: order.orderedAt
    };
  }

  /**
   * Broadcasts that the order has been completed successfully.
   * @param cart  The completed cart snapshot.
   * @param qrDataUrl  Optional QR code data-URL to display on the customer screen.
   */
  broadcastOrderCompleted(cart: CartStateModel, qrDataUrl?: string | null): void {
    try {
      this.channel.postMessage({
        type: 'ORDER_COMPLETED',
        payload: cart,
        qrDataUrl: qrDataUrl ?? null
      });
    } catch (e) {
      console.error('CustomerDisplayService: Failed to broadcast order completed', e);
    }
  }

  private broadcastCart(cart: CartStateModel): void {
    try {
      this.channel.postMessage({
        type: 'CART_UPDATE',
        payload: cart
      });
    } catch (e) {
      console.error('CustomerDisplayService: Failed to broadcast cart update', e);
    }
  }
}
