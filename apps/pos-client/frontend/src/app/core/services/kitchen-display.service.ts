import { Injectable } from '@angular/core';
import { ApiEntityId } from '../utils/api-ids';

@Injectable({
  providedIn: 'root'
})
export class KitchenDisplayService {
  private channel = new BroadcastChannel('npos_kitchen_display');
  private displayWindow: Window | null = null;

  constructor() {
    // Listen for messages from the kitchen display if needed
    this.channel.onmessage = (event) => {
      if (event.data?.type === 'REQUEST_INITIAL_STATE') {
        this.broadcastRefresh();
      }
    };
  }

  /**
   * Closes the kitchen display window if it is open.
   */
  closeKitchenDisplay(): void {
    if (this.displayWindow && !this.displayWindow.closed) {
      this.displayWindow.close();
      this.displayWindow = null;
    }
  }

  /**
   * Opens the kitchen display in a new window/tab.
   * If a secondary monitor is detected, automatically places it on that screen.
   */
  async openKitchenDisplay(): Promise<void> {
    if (this.displayWindow && !this.displayWindow.closed) {
      this.displayWindow.focus();
      return;
    }

    let left = 200;
    let top = 150;
    let width = 1280;
    let height = 800;

    try {
      // Check if Window Management API is supported and permission is granted
      if ('getScreenDetails' in window) {
        // @ts-ignore
        const screenDetails = await window.getScreenDetails();
        const nonPrimary = screenDetails.screens.filter((s: any) => !s.isPrimary);
        // If multiple secondary screens exist, use the second one for kitchen display (leaving the first for customer display)
        const targetScreen = nonPrimary.length > 1 ? nonPrimary[1] : nonPrimary[0];
        if (targetScreen) {
          left = targetScreen.availLeft;
          top = targetScreen.availTop;
          width = targetScreen.availWidth;
          height = targetScreen.availHeight;
          console.log(`🖥️ KitchenDisplay: Screen detected! Opening at left=${left}, top=${top}`);
        }
      }
    } catch (err) {
      console.warn('⚠️ KitchenDisplay: Failed to query multi-screen details, using default bounds:', err);
    }

    // Opens the entrypoint index.html with a query parameter route indicating the target subroute.
    // This allows Wails / Electron / browser to load the file successfully (no 404) and Angular handles routing client-side.
    this.displayWindow = window.open(
      '/index.html?route=kitchen-display',
      'NPOS_KitchenDisplay',
      `left=${left},top=${top},width=${width},height=${height},menubar=no,toolbar=no,location=no,status=no,resizable=yes`
    );

    if (!this.displayWindow) {
      console.warn('⚠️ KitchenDisplay: Popup blocker blocked opening the kitchen display.');
    } else {
      console.log('✅ KitchenDisplay: Window successfully opened');
      setTimeout(() => {
        this.broadcastRefresh();
      }, 1000);
    }
  }

  /**
   * Broadcasts that a new order has been sent to the kitchen.
   */
  broadcastNewOrder(order: any): void {
    try {
      this.channel.postMessage({
        type: 'NEW_ORDER',
        payload: order,
        timestamp: Date.now()
      });
    } catch (e) {
      console.error('KitchenDisplayService: Failed to broadcast new order', e);
    }
  }

  /**
   * Broadcasts that an order status changed.
   */
  broadcastOrderStatusChanged(orderId: ApiEntityId, status: string): void {
    try {
      this.channel.postMessage({
        type: 'ORDER_STATUS_CHANGED',
        payload: { orderId, status },
        timestamp: Date.now()
      });
    } catch (e) {
      console.error('KitchenDisplayService: Failed to broadcast status change', e);
    }
  }

  /**
   * Broadcasts a trigger for the KDS to refresh all orders.
   */
  broadcastRefresh(): void {
    try {
      this.channel.postMessage({
        type: 'REFRESH_ORDERS',
        timestamp: Date.now()
      });
    } catch (e) {
      console.error('KitchenDisplayService: Failed to broadcast refresh', e);
    }
  }
}
