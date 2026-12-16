import { Injectable } from '@angular/core';
import { Store } from '@ngxs/store';
import { CartState } from '../store/cart/cart.state';
import { CartStateModel } from '../store/cart/cart.model';
import { environment } from '../../../environments/environment';
import { HttpClient } from '@angular/common/http';

@Injectable({
  providedIn: 'root'
})
export class CustomerDisplayService {
  private channel = new BroadcastChannel('npos_customer_display');
  private displayWindow: Window | null = null;
  private isBroadcasting = false;
  private stateApiBase = environment.baseUrl;

  constructor(private store: Store, private http: HttpClient) {
    const bridge = (window as any)?.go?.main?.App;
    if (bridge?.GetLocalDisplayBaseURL) {
      Promise.resolve(bridge.GetLocalDisplayBaseURL()).then((base: string) => this.stateApiBase = base).catch(() => undefined);
    } else if (window.location.origin.startsWith('http')) {
      this.stateApiBase = window.location.origin;
    }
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
    const displayUrl = `${String(baseUrl).replace(/\/$/, '')}/index.html?route=customer-display`;
    if (wailsApp?.OpenExternalDisplayWindow) {
      try {
        await wailsApp.OpenExternalDisplayWindow(displayUrl, left, top, width, height);
        console.log('✅ CustomerDisplay: Edge app window launched');
        setTimeout(() => this.broadcastCart(this.store.selectSnapshot(CartState.selectCart)), 1000);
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
   * @param cart  The completed cart snapshot.
   * @param qrDataUrl  Optional QR code data-URL to display on the customer screen.
   * @param qrMode  Whether the QR launches the live order tracker App Clip or static receipt.
   */
  broadcastOrderCompleted(
    cart: CartStateModel,
    qrDataUrl?: string | null,
    qrMode: 'order_tracker' | 'receipt' = 'receipt'
  ): void {
    const state = { type: 'ORDER_COMPLETED', payload: cart, qrDataUrl: qrDataUrl ?? null, qrMode };
    try {
      this.channel.postMessage(state);
    } catch (e) {
      console.error('CustomerDisplayService: Failed to broadcast order completed', e);
    }
    this.publishState(state);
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
    this.publishState({ type: 'CART_UPDATE', payload: cart });
  }

  private publishState(state: unknown): void {
    this.http.post(`${this.stateApiBase.replace(/\/$/, '')}/api/customer-display/state`, state).subscribe({
      error: error => console.debug('Customer display local API is not available:', error?.message || error)
    });
  }
}
