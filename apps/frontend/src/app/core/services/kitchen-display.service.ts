import { Injectable } from '@angular/core';
import { ApiEntityId } from '../utils/api-ids';
import { environment } from '../../../environments/environment';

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

    // Opens the root SPA entrypoint with a query parameter route indicating the target subroute.
    // In Wails desktop, launch in Edge via the local Gin HTTP server with a one-time auth handoff.
    const wailsApp = (window as any)?.go?.main?.App;
    const baseUrl = wailsApp?.GetLocalDisplayBaseURL
      ? await wailsApp.GetLocalDisplayBaseURL()
      : (window.location.origin.startsWith('http') ? window.location.origin : environment.baseUrl);
    let lanBaseUrl = localStorage.getItem('kitchen_hub_url')?.trim().replace(/\/$/, '') || '';
    if (!lanBaseUrl && wailsApp?.GetDisplayLANBaseURL) {
      try { lanBaseUrl = (await wailsApp.GetDisplayLANBaseURL())?.trim().replace(/\/$/, '') || ''; }
      catch { /* the kitchen display can still be opened; pairing will ask for a LAN address */ }
    }
    const storeId = localStorage.getItem('store_id') || '';
    const storeQuery = storeId ? `&store_id=${encodeURIComponent(storeId)}` : '';
    const lanQuery = lanBaseUrl ? `&lan_base_url=${encodeURIComponent(lanBaseUrl)}` : '';
    let handoffQuery = '';
    if (wailsApp?.CreateDisplayHandoff) {
      try {
        const token = localStorage.getItem('token') || '';
        if (token) {
          const tenantId = localStorage.getItem('tenantId') || localStorage.getItem('last_cloned_tenant') || '';
          const storeData = localStorage.getItem('store_data') || '';
          const currencyCode = localStorage.getItem('currency_code') || '';
          const m2mToken = localStorage.getItem('pos_m2m_token') || '';
          const m2mTenantId = localStorage.getItem('pos_m2m_tenant_id') || '';
          const handoffCode = await wailsApp.CreateDisplayHandoff(token, tenantId, storeId, storeData, currencyCode, m2mToken, m2mTenantId);
          if (handoffCode) {
            handoffQuery = `&handoff=${encodeURIComponent(handoffCode)}`;
          }
        }
      } catch (error) {
        console.warn('Could not create display handoff code:', error);
      }
    }
    const displayUrl = `${String(baseUrl).replace(/\/$/, '')}/?route=kitchen-display${storeQuery}${lanQuery}${handoffQuery}`;

    if (wailsApp?.OpenExternalDisplayWindow) {
      try {
        await wailsApp.OpenExternalDisplayWindow(displayUrl, left, top, width, height);
        console.log('✅ KitchenDisplay: Edge app window launched');
        setTimeout(() => {
          this.broadcastRefresh();
        }, 1000);
        return;
      } catch (error) {
        console.warn('Could not launch kitchen display in Edge; using a browser window.', error);
      }
    }

    this.displayWindow = window.open(
      displayUrl,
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
