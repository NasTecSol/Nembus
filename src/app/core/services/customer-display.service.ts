import { Injectable } from '@angular/core';
import { Store } from '@ngxs/store';
import { CartState } from '../store/cart/cart.state';
import { CartStateModel } from '../store/cart/cart.model';

@Injectable({
  providedIn: 'root'
})
export class CustomerDisplayService {
  private channel = new BroadcastChannel('npos_customer_display');
  private displayWindow: Window | null = null;
  private isBroadcasting = false;

  constructor(private store: Store) {
    // Listen for requests from the customer display (e.g. on reload) to send the current cart state
    this.channel.onmessage = (event) => {
      if (event.data && event.data.type === 'REQUEST_CURRENT_CART') {
        const currentCart = this.store.selectSnapshot(CartState.selectCart);
        this.broadcastCart(currentCart);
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
   */
  openCustomerDisplay(): void {
    if (this.displayWindow && !this.displayWindow.closed) {
      this.displayWindow.focus();
      return;
    }

    // Opens a clean window designed to be moved to a secondary monitor
    this.displayWindow = window.open(
      '/customer-display',
      'NPOS_CustomerDisplay',
      'width=1024,height=768,menubar=no,toolbar=no,location=no,status=no,resizable=yes'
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
      this.broadcastCart(cart);
    });
  }

  /**
   * Broadcasts that the order has been completed successfully.
   */
  broadcastOrderCompleted(cart: CartStateModel): void {
    try {
      this.channel.postMessage({
        type: 'ORDER_COMPLETED',
        payload: cart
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
