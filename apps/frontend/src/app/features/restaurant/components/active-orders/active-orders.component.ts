import { Component, OnInit, OnDestroy, NgZone } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { forkJoin, of } from "rxjs";
import { catchError } from "rxjs/operators";
import {
  RestaurantApiService,
  RestaurantOrder,
  RestaurantOrderItem,
  RestaurantTable,
  MenuItem,
  ApiEntityId,
} from "../../../../core/services/restaurant-api.service";
import { toApiPathId } from "../../../../core/utils/api-ids";
import { KitchenApiService, KitchenTask, KitchenStation } from "../../../../core/services/kitchen-api.service";
import { OrderQrService, OrderQrResult } from "../../../../core/services/order-qr.service";

export interface RestaurantOrderItemUI {
  name: string;
  quantity: number | string;
  modifiers?: string[];
  notes?: string;
}

export interface RestaurantOrderUI {
  id: string;
  rawId: ApiEntityId;
  table: string;
  isTakeaway: boolean;
  items: string;
  parsedItems: RestaurantOrderItemUI[];
  orderNote?: string;
  elapsedTime: number; // in minutes
  waiter: string;
  status: "PENDING" | "PREPARING" | "READY" | "SERVED";
  createdAt?: string;
  orderNumber?: string;
  kitchenTaskId?: string;
  kitchenTaskVersion?: number;
}

@Component({
  selector: "app-active-orders",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./active-orders.component.html",
})
export class ActiveOrdersComponent implements OnInit, OnDestroy {
  public storeId: number = 0;
  public storeName: string = "Kitchen Display";
  public orders: RestaurantOrderUI[] = [];
  public tables: RestaurantTable[] = [];
  public menuItems: MenuItem[] = [];
  public currentTime: Date = new Date();
  public isMuted: boolean = false;
  public isFullscreen: boolean = false;
  public isLoading: boolean = false;
  public stations: KitchenStation[] = [];
  public selectedStationId: string = '';
  public pairingUrl: string | null = null;
  public pairingQrDataUrl: string | null = null;
  public pairingError: string | null = null;
  public orderQrDataUrl: string | null = null;
  public orderQrUrl: string | null = null;
  public orderQrTitle = '';
  public orderQrMode: 'order_tracker' | 'receipt' | null = null;

  private channel: BroadcastChannel | null = null;
  private pollIntervalId: any = null;
  private clockIntervalId: any = null;
  private elapsedIntervalId: any = null;
  private knownOrderIds: Set<string> = new Set();

  // Persistent cache of order items & order-level notes
  private orderItemsCache = new Map<string, RestaurantOrderItem[]>();
  private orderNotesCache = new Map<string, string>();
  private stationId: string | null = null;
  public displaySession = false;

  private orderCacheKey(id: ApiEntityId | undefined | null): string | null {
    const path = toApiPathId(id);
    return path || null;
  }

  constructor(
    private restaurantApi: RestaurantApiService,
    private kitchenApi: KitchenApiService,
    private orderQr: OrderQrService,
    private router: Router,
    private ngZone: NgZone
  ) {}

  ngOnInit(): void {
    // 1. Resolve store id from query params or localStorage
    const urlParams = new URLSearchParams(window.location.search);
    const lanBaseUrl = urlParams.get('lan_base_url')?.trim().replace(/\/$/, '');
    if (lanBaseUrl && /^https?:\/\//i.test(lanBaseUrl)) {
      localStorage.setItem('kitchen_hub_url', lanBaseUrl);
    }
    this.stationId = sessionStorage.getItem('kitchen_display_station_id') || urlParams.get('station_id');
    this.displaySession = !!sessionStorage.getItem('kitchen_display_token');
    if (this.displaySession) this.stationId = sessionStorage.getItem('kitchen_display_station_id');
    const paramStoreId = urlParams.get("store_id");
    const storedStoreId = localStorage.getItem("store_id");

    const pairedStoreId = sessionStorage.getItem('kitchen_display_store_id');
    if (pairedStoreId) {
      this.storeId = parseInt(pairedStoreId, 10);
    } else if (paramStoreId) {
      this.storeId = parseInt(paramStoreId, 10);
    } else if (storedStoreId) {
      this.storeId = parseInt(storedStoreId, 10);
    }

    if (!Number.isInteger(this.storeId) || this.storeId <= 0) {
      this.isLoading = false;
      console.error('❌ Kitchen Display requires a real store ID (use ?store_id=... or sign in first).');
      return;
    }
    this.selectedStationId = this.stationId || '';

    try {
      const storeDataStr = localStorage.getItem("store_data");
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        this.storeName = storeData?.name || "Kitchen Display";
      }
    } catch (e) {
      console.warn("Could not parse store_data from localStorage", e);
    }

    // 2. Display sessions are already station-scoped. POS tracker loads the
    // store's stations so a cashier can track printer-only stations as well.
    if (this.displaySession) this.loadOrders(true);
    else this.kitchenApi.listStations(this.storeId).subscribe({
      next: response => {
        this.stations = response?.data || [];
        if (!this.selectedStationId) this.selectedStationId = this.stations[0]?.id || '';
        this.stationId = this.selectedStationId || null;
        this.loadOrders(true);
      },
      error: () => this.loadOrders(true)
    });

    // 3. Setup BroadcastChannel listener for real-time events from POS
    this.channel = new BroadcastChannel("npos_kitchen_display");
    this.channel.onmessage = (event) => {
      if (!event.data) return;
      this.ngZone.run(() => {
        if (event.data.type === "NEW_ORDER") {
          const payload = event.data.payload;
          console.log("🔔 KDS received NEW_ORDER broadcast:", payload);
          if (payload?.id && payload?.items) {
            this.orderItemsCache.set(payload.id, payload.items);
          }
          if (payload?.id && payload?.notes) {
            this.orderNotesCache.set(payload.id, payload.notes);
          }
          this.playChime();
          this.loadOrders(false);
        } else if (event.data.type === "REFRESH_ORDERS" || event.data.type === "ORDER_STATUS_CHANGED") {
          console.log("🔄 KDS received status or refresh broadcast");
          this.loadOrders(false);
        }
      });
    };

    // 4. Background polling every 10 seconds
    this.pollIntervalId = setInterval(() => {
      this.loadOrders(false);
    }, 10000);

    // 5. Clock ticker every 1 second
    this.clockIntervalId = setInterval(() => {
      this.currentTime = new Date();
    }, 1000);

    // 6. Elapsed time update every 30 seconds
    this.elapsedIntervalId = setInterval(() => {
      this.updateElapsedTimes();
    }, 30000);

    // Request initial state from POS if needed
    try {
      this.channel.postMessage({ type: "REQUEST_INITIAL_STATE" });
    } catch (e) {}
  }

  ngOnDestroy(): void {
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
    if (this.pollIntervalId) clearInterval(this.pollIntervalId);
    if (this.clockIntervalId) clearInterval(this.clockIntervalId);
    if (this.elapsedIntervalId) clearInterval(this.elapsedIntervalId);
  }

  loadOrders(isInitial: boolean = false): void {
    if (this.stationId || this.displaySession) {
      const stationId = this.stationId;
      if (!this.displaySession && !stationId) return;
      this.isLoading = true;
      this.kitchenApi.listTasks(this.storeId, stationId, this.displaySession).subscribe({
        next: (response: any) => {
          const tasks: KitchenTask[] = response?.data || [];
          this.orders = tasks.map(task => {
            const snapshot: any = task.item_snapshot || {};
            const rawStatus = task.status.toLowerCase();
            const status = rawStatus === 'preparing' ? 'PREPARING' : rawStatus === 'ready' ? 'READY' : rawStatus === 'served' ? 'SERVED' : 'PENDING';
            const modifiers = [...(snapshot.modifiers || []), ...(snapshot.combo_components || [])]
              .map((x: any) => x?.name || x?.modifier_name || x?.component_name || '').filter(Boolean);
            const created = task.queued_at;
            return {
              id: `${snapshot.order_number || task.order_id}-${task.id.slice(0, 8)}`,
              rawId: task.order_id,
              orderNumber: snapshot.order_number || task.order_id,
              kitchenTaskId: task.id,
              kitchenTaskVersion: task.version,
              table: task.table_name || snapshot.order_number || 'Order',
              isTakeaway: !task.table_name,
              items: `${task.quantity}x ${snapshot.name || 'Item'}`,
              parsedItems: [{ name: snapshot.name || 'Item', quantity: task.quantity, modifiers, notes: snapshot.notes || '' }],
              orderNote: snapshot.order_note || '', elapsedTime: Math.max(1, Math.round((Date.now() - new Date(created).getTime()) / 60000)),
              waiter: snapshot.order_number || 'POS', status: status as RestaurantOrderUI['status'], createdAt: created
            };
          });
          this.isLoading = false;
          if (tasks.length && !isInitial && tasks.some(t => !this.knownOrderIds.has(t.id))) this.playChime();
          tasks.forEach(t => this.knownOrderIds.add(t.id));
        },
        error: err => { this.isLoading = false; console.warn('Could not load station tasks', err); }
      });
      return;
    }
    if (!this.storeId) {
      this.isLoading = false;
      return;
    }

    this.isLoading = true;
    forkJoin({
      tables: this.restaurantApi.getStoreTables(this.storeId).pipe(catchError(() => of([]))),
      orders: this.restaurantApi
        .getKdsOrders(this.storeId, 'pending,confirmed,preparing,ready,served')
        .pipe(catchError(() => of([]))),
      menuItems: this.restaurantApi.getStoreMenu(this.storeId).pipe(catchError(() => of([])))
    }).subscribe({
      next: ({ tables, orders, menuItems }) => {
        this.isLoading = false;
        this.tables = tables;
        this.menuItems = menuItems;

        if (orders && orders.length > 0) {
          const activeOrders = orders.filter(
            o => o.status !== "cancelled" && o.status !== "completed"
          );

          // Check for newly arrived orders to chime
          let hasNewOrders = false;
          activeOrders.forEach(o => {
            const orderKey = String(o.id || o.order_number);
            if (!this.knownOrderIds.has(orderKey)) {
              this.knownOrderIds.add(orderKey);
              if (!isInitial) hasNewOrders = true;
            }
          });

          if (hasNewOrders && !isInitial) {
            this.playChime();
          }

          // Initial render with current data or cache
          this.orders = activeOrders.map(o => this.mapToUIOrder(o, tables, menuItems));

          // Fetch full item details for any active orders that don't have items loaded
          const missingItemsOrders = activeOrders.filter(
            o => {
              const key = this.orderCacheKey(o.id);
              return key && (!o.items || o.items.length === 0) && !this.orderItemsCache.has(key);
            }
          );

          if (missingItemsOrders.length > 0) {
            missingItemsOrders.forEach(o => {
              const cacheKey = this.orderCacheKey(o.id);
              if (cacheKey) {
                this.restaurantApi.getOrder(o.id!).subscribe(details => {
                  if (details && details.items && details.items.length > 0) {
                    this.orderItemsCache.set(cacheKey, details.items);
                    if (details.order?.notes) {
                      this.orderNotesCache.set(cacheKey, details.order.notes);
                    }
                    // Refresh order card in the list
                    const idx = this.orders.findIndex(ord => String(ord.rawId) === cacheKey);
                    if (idx !== -1) {
                      const updatedOrder = {
                        ...o,
                        items: details.items,
                        notes: details.order?.notes || o.notes
                      };
                      this.orders[idx] = this.mapToUIOrder(updatedOrder, this.tables, this.menuItems);
                    }
                  }
                });
              }
            });
          }

        } else {
          this.orders = [];
        }
      },
      error: (err: any) => {
        console.error('❌ Could not load kitchen orders:', err);
        this.isLoading = false;
        this.orders = [];
      }
    });
  }

  selectStation(stationId: string): void {
    this.selectedStationId = stationId;
    this.stationId = stationId || null;
    this.loadOrders(true);
  }

  createStationPairing(): void {
    if (!this.selectedStationId) return;
    const displayParams = new URLSearchParams(window.location.search);
    this.pairingError = null;
    this.pairingUrl = null;
    this.pairingQrDataUrl = null;
    this.kitchenApi.createPairCode(this.selectedStationId).subscribe({
      next: async response => {
        const code = response?.data?.code;
        if (!code) return;
        // A saved hub is an explicit cashier-LAN address and must take
        // precedence over Wails auto-detection. A localhost QR only points
        // back to the phone when scanned on another device.
        let base = displayParams.get('lan_base_url')?.trim().replace(/\/$/, '') ||
          localStorage.getItem('kitchen_hub_url')?.trim().replace(/\/$/, '') || '';
        const bridge = (window as any)?.go?.main?.App;
        if (!base && bridge?.GetDisplayLANBaseURL) {
          try { base = await bridge.GetDisplayLANBaseURL(); } catch { /* use current origin */ }
        }
        if (!base && !bridge?.GetDisplayLANBaseURL) base = window.location.origin;

        try {
          const parsed = new URL(base);
          const host = parsed.hostname.toLowerCase();
          if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127\./.test(host)) {
            this.pairingError = 'The pairing address is localhost, which the phone cannot use to reach the cashier PC. Enter the cashier PC’s LAN address (for example http://192.168.18.144:8080) under Store LAN kitchen hub, save it, then generate a new QR.';
            return;
          }
        } catch {
          this.pairingError = 'Could not determine a valid cashier LAN address. Enter it under Store LAN kitchen hub, save it, then generate a new QR.';
          return;
        }

        this.pairingUrl = `${String(base).replace(/\/$/, '')}/index.html?route=kitchen-display&pair_code=${encodeURIComponent(code)}`;
        this.pairingQrDataUrl = await this.orderQr.renderQrDataUrl(this.pairingUrl, 360);
        if (!this.pairingQrDataUrl) this.pairingError = 'Could not create the pairing QR. Please generate a new code and try again.';
      },
      error: error => {
        this.pairingError = error?.error?.message || 'Could not create a station pairing code. Check the connection and try again.';
        console.warn('Could not create station pairing code', error);
      }
    });
  }

  async showOrderQr(order: RestaurantOrderUI): Promise<void> {
    const items = order.parsedItems.map((item, index) => ({
      id: index,
      name: item.name,
      price: 0,
      quantity: Number(item.quantity) || 1
    }));
    const cart: any = {
      items,
      subTotal: 0,
      taxAmount: 0,
      totalAmount: 0,
      totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
      orderId: String(order.rawId)
    };
    const extra = {
      storeId: this.storeId,
      storeName: this.storeName,
      orderNumber: order.orderNumber || order.id,
      currency: localStorage.getItem('currency_code') || 'PKR'
    };
    const result: OrderQrResult = await this.orderQr.generateOrderTrackingQr(cart, extra);
    this.orderQrDataUrl = result.dataUrl;
    this.orderQrMode = result.mode;
    this.orderQrUrl = result.url || null;
    this.orderQrTitle = extra.orderNumber;
  }

  closeQr(): void {
    this.orderQrDataUrl = null;
    this.orderQrUrl = null;
    this.orderQrMode = null;
  }

  openKitchenSettings(): void {
    const currentPath = this.router.url.split('?')[0];
    const target = currentPath.startsWith('/dashboard/')
      ? '/dashboard/kitchen-settings'
      : currentPath.startsWith('/backoffice/')
        ? '/backoffice/restaurant/kitchen-settings'
        : '/restaurant/kitchen-settings';
    void this.router.navigateByUrl(target).then(navigated => {
      if (!navigated) console.error(`Angular router did not activate ${target}`);
    });
  }

  private mapToUIOrder(order: RestaurantOrder, tables: RestaurantTable[], menuItems: MenuItem[]): RestaurantOrderUI {
    let tableName = "Takeaway";
    let isTakeaway = true;

    if (order.table_id) {
      const match = tables.find(t => t.id === order.table_id);
      tableName = match ? match.table_name || `Table ${match.table_number}` : `Table ${order.table_id}`;
      isTakeaway = false;
    } else if ((order as any).table_name) {
      tableName = (order as any).table_name;
      isTakeaway = false;
    }

    const cacheKey = this.orderCacheKey(order.id);
    const cachedItems = cacheKey ? this.orderItemsCache.get(cacheKey) : null;
    const orderItems = order.items || (order as any).order_items || cachedItems || [];
    const orderNote = order.notes || (cacheKey ? this.orderNotesCache.get(cacheKey) : '') || '';

    const parsedItems: RestaurantOrderItemUI[] = [];
    let itemsDesc = "";

    if (orderItems.length > 0) {
      itemsDesc = orderItems
        .map((i: any) => {
          const itemName = i.menu_item_name || i.item_name || i.name || menuItems.find(m => m.id === i.menu_item_id)?.name || `Item #${i.menu_item_id}`;
          return `${i.quantity}x ${itemName}`;
        })
        .join(", ");

      orderItems.forEach((i: any) => {
        const itemName = i.menu_item_name || i.item_name || i.name || menuItems.find(m => m.id === i.menu_item_id)?.name || `Item #${i.menu_item_id}`;
        const mods = this.extractModifierNames(
          i.modifiers_snapshot || i.modifiers || i.selected_modifiers
        );
        parsedItems.push({
          name: itemName,
          quantity: i.quantity || 1,
          modifiers: mods,
          notes: i.notes || i.comment || i.special_instructions || ""
        });
      });
    } else {
      itemsDesc = `Order #${order.order_number || order.id}`;
      parsedItems.push({
        name: `Order #${order.order_number || order.id}`,
        quantity: 1,
        notes: orderNote
      });
    }

    const orderedAt = (order as any).ordered_at || order.created_at;
    const serverMinutes = Number((order as any).minutes_since_ordered);
    let elapsed = 1;
    if (Number.isFinite(serverMinutes) && serverMinutes >= 0) {
      elapsed = Math.max(1, Math.round(serverMinutes));
    } else if (orderedAt) {
      const diffMs = Date.now() - new Date(orderedAt).getTime();
      if (Number.isFinite(diffMs)) {
        elapsed = Math.max(1, Math.round(diffMs / 60000));
      }
    }

    // Map backend status to 4 kanban stages
    const rawStatus = (order.status || "").toLowerCase();
    let uiStatus: "PENDING" | "PREPARING" | "READY" | "SERVED" = "PENDING";
    if (rawStatus === "preparing" || rawStatus === "in_prep") {
      uiStatus = "PREPARING";
    } else if (rawStatus === "ready") {
      uiStatus = "READY";
    } else if (rawStatus === "served") {
      uiStatus = "SERVED";
    } else {
      uiStatus = "PENDING";
    }

    return {
      id: order.order_number || `ORD-${order.id}`,
      rawId: order.id ?? 0,
      orderNumber: order.order_number || String(order.id ?? ''),
      table: tableName,
      isTakeaway,
      items: itemsDesc,
      parsedItems,
      orderNote: orderNote,
      elapsedTime: elapsed,
      waiter: (order as any).waiter_name
        || (order.cashier_id ? `Cashier #${order.cashier_id}` : "POS Server"),
      status: uiStatus,
      createdAt: orderedAt
    };
  }

  private parseJsonValue(raw: any): any {
    if (typeof raw !== 'string') return raw;
    try {
      return JSON.parse(raw);
    } catch {
      try {
        const bytes = Uint8Array.from(atob(raw), char => char.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        return null;
      }
    }
  }

  private extractModifierNames(raw: any): string[] {
    const parsed = this.parseJsonValue(raw);
    if (!parsed) return [];

    const modifiers = Array.isArray(parsed)
      ? parsed
      : (Array.isArray(parsed.modifiers) ? parsed.modifiers : []);
    const comboComponents = !Array.isArray(parsed) && Array.isArray(parsed.combo_components)
      ? parsed.combo_components
      : [];

    return [...modifiers, ...comboComponents]
      .map((modifier: any) =>
        modifier?.name || modifier?.modifier_name || modifier?.component_name || ''
      )
      .filter((name: string) => !!name);
  }

  private updateElapsedTimes(): void {
    this.orders.forEach(order => {
      if (order.createdAt) {
        const diffMs = Date.now() - new Date(order.createdAt).getTime();
        order.elapsedTime = Math.max(1, Math.round(diffMs / 60000));
      } else {
        order.elapsedTime += 1;
      }
    });
  }

  formatElapsedTime(order: RestaurantOrderUI): string {
    const elapsedMinutes = order.elapsedTime || 1;
    if (elapsedMinutes < 60) {
      return `${elapsedMinutes}m`;
    } else if (elapsedMinutes < 1440) {
      const hours = Math.floor(elapsedMinutes / 60);
      const mins = elapsedMinutes % 60;
      return `${hours}h ${mins}m`;
    } else {
      const days = Math.floor(elapsedMinutes / 1440);
      return `>${days}d`;
    }
  }

  getElapsedBadgeClass(elapsedMinutes: number): string {
    if (elapsedMinutes < 10) {
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    } else if (elapsedMinutes < 20) {
      return "bg-amber-50 text-amber-700 border-amber-200";
    } else {
      return "bg-rose-50 text-rose-700 border-rose-200 animate-pulse";
    }
  }

  private playChime(): void {
    if (this.isMuted) return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const audioCtx = new AudioCtx();

      const osc1 = audioCtx.createOscillator();
      const osc2 = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc1.type = "sine";
      osc1.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
      osc1.frequency.setValueAtTime(880, audioCtx.currentTime + 0.15); // A5

      osc2.type = "triangle";
      osc2.frequency.setValueAtTime(1174.66, audioCtx.currentTime + 0.15); // D6

      gain.gain.setValueAtTime(0.25, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.8);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(audioCtx.destination);

      osc1.start();
      osc2.start(audioCtx.currentTime + 0.15);
      osc1.stop(audioCtx.currentTime + 0.8);
      osc2.stop(audioCtx.currentTime + 0.8);
    } catch (e) {
      console.warn("Kitchen chime audio playback failed:", e);
    }
  }

  getOrdersByStatus(status: "PENDING" | "PREPARING" | "READY" | "SERVED"): RestaurantOrderUI[] {
    return this.orders.filter(order => order.status === status);
  }

  advanceStage(order: RestaurantOrderUI): void {
    let nextStatus: "PENDING" | "PREPARING" | "READY" | "SERVED" = order.status;
    let apiStatus = "";

    if (order.status === "PENDING") {
      nextStatus = "PREPARING";
      apiStatus = "preparing";
    } else if (order.status === "PREPARING") {
      nextStatus = "READY";
      apiStatus = "ready";
    } else if (order.status === "READY") {
      nextStatus = "SERVED";
      apiStatus = "served";
    }

    if (order.kitchenTaskId && order.kitchenTaskVersion) {
      const target: any = { PENDING: 'preparing', PREPARING: 'ready', READY: 'served' };
      const taskStatus = target[order.status];
      if (!taskStatus) return;
      this.kitchenApi.updateTaskStatus(order.kitchenTaskId, taskStatus, order.kitchenTaskVersion, this.displaySession).subscribe({
        next: () => this.loadOrders(false),
        error: err => { console.warn('Kitchen task changed on another device; refreshing server state', err); this.loadOrders(false); }
      });
      return;
    }
    if (!order.rawId || !apiStatus) {
      return;
    }

    // The server owns the order lifecycle; only move the card after it succeeds.
    this.restaurantApi.updateOrderStatus(order.rawId, apiStatus).subscribe({
      next: () => {
        order.status = nextStatus;
      },
      error: (err) => {
        console.warn(`Could not update order status on server:`, err);
      }
    });
  }

  cancelOrder(order: RestaurantOrderUI): void {
    if (order.kitchenTaskId && order.kitchenTaskVersion) {
      this.kitchenApi.updateTaskStatus(order.kitchenTaskId, 'cancelled', order.kitchenTaskVersion, this.displaySession).subscribe({
        next: () => this.loadOrders(false), error: () => this.loadOrders(false)
      });
      return;
    }
    if (!order.rawId) {
      return;
    }

    this.restaurantApi.updateOrderStatus(order.rawId, "cancelled").subscribe({
      next: () => {
        this.orders = this.orders.filter(o => o.id !== order.id);
      },
      error: (err) => {
        console.warn(`Could not cancel order on server:`, err);
      }
    });
  }

  dismissOrder(order: RestaurantOrderUI): void {
    this.orders = this.orders.filter(o => o.id !== order.id);
  }

  clearAllServed(): void {
    this.orders = this.orders.filter(o => o.status !== "SERVED");
  }

  toggleMute(): void {
    this.isMuted = !this.isMuted;
  }

  toggleFullscreen(): void {
    const doc = document as any;
    const docEl = document.documentElement as any;

    const requestFullscreen =
      docEl.requestFullscreen ||
      docEl.mozRequestFullScreen ||
      docEl.webkitRequestFullscreen ||
      docEl.msRequestFullscreen;

    const exitFullscreen =
      doc.exitFullscreen ||
      doc.mozCancelFullScreen ||
      doc.webkitExitFullscreen ||
      doc.msExitFullscreen;

    if (!doc.fullscreenElement && !doc.mozFullScreenElement && !doc.webkitFullscreenElement && !doc.msFullscreenElement) {
      requestFullscreen.call(docEl).catch((err: any) => {
        console.warn(`Error attempting to enable fullscreen: ${err.message}`);
      });
      this.isFullscreen = true;
    } else {
      exitFullscreen.call(doc);
      this.isFullscreen = false;
    }
  }

  printKOT(order: RestaurantOrderUI): void {
    const printWindow = window.open("", "_blank", "width=380,height=600");
    if (!printWindow) return;

    const itemsHtml = order.parsedItems
      .map(
        i => `
        <div style="display:flex; justify-content:space-between; margin-bottom: 4px; font-weight: bold;">
          <span>${i.quantity}x ${i.name}</span>
        </div>
        ${i.modifiers && i.modifiers.length > 0 ? `<div style="font-size: 11px; color: #555; margin-left: 12px;">+ ${i.modifiers.join(", ")}</div>` : ""}
        ${i.notes ? `<div style="font-size: 11px; font-style: italic; color: #c00; margin-left: 12px;">* ${i.notes}</div>` : ""}
      `
      )
      .join("");

    const orderNoteHtml = order.orderNote
      ? `<div style="margin-top: 8px; padding: 6px; border: 1px solid #333; font-weight: bold; font-size: 11px;">
           SPECIAL INSTRUCTIONS: ${order.orderNote}
         </div>`
      : "";

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>KOT - ${order.id}</title>
          <style>
            body { font-family: monospace; padding: 12px; font-size: 13px; color: #000; }
            .header { text-align: center; border-bottom: 2px dashed #000; padding-bottom: 8px; margin-bottom: 8px; }
            .ticket-title { font-size: 18px; font-weight: bold; }
            .meta { font-size: 12px; margin-bottom: 4px; }
            .items { border-bottom: 2px dashed #000; padding-bottom: 8px; margin-bottom: 8px; }
            .footer { text-align: center; font-size: 11px; margin-top: 8px; }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="ticket-title">KITCHEN ORDER TICKET</div>
            <div>${this.storeName}</div>
          </div>
          <div class="meta"><strong>Order:</strong> ${order.id}</div>
          <div class="meta"><strong>Table:</strong> ${order.table}</div>
          <div class="meta"><strong>Server:</strong> ${order.waiter}</div>
          <div class="meta"><strong>Time:</strong> ${new Date().toLocaleTimeString()}</div>
          <div class="items">${itemsHtml}</div>
          ${orderNoteHtml}
          <div class="footer">-- End of Kitchen Ticket --</div>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
      printWindow.close();
    }, 250);
  }
}
