import { Component, OnInit, OnDestroy, NgZone } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { forkJoin, of } from "rxjs";
import { catchError } from "rxjs/operators";
import {
  RestaurantApiService,
  RestaurantOrder,
  RestaurantOrderItem,
  RestaurantTable,
  MenuItem
} from "../../../../core/services/restaurant-api.service";

export interface RestaurantOrderItemUI {
  name: string;
  quantity: number | string;
  modifiers?: string[];
  notes?: string;
}

export interface RestaurantOrderUI {
  id: string;
  rawId: number;
  table: string;
  isTakeaway: boolean;
  items: string;
  parsedItems: RestaurantOrderItemUI[];
  orderNote?: string;
  elapsedTime: number; // in minutes
  waiter: string;
  status: "PENDING" | "PREPARING" | "READY" | "SERVED";
  createdAt?: string;
}

@Component({
  selector: "app-active-orders",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./active-orders.component.html",
})
export class ActiveOrdersComponent implements OnInit, OnDestroy {
  public storeId: number = 8;
  public storeName: string = "Kitchen Display";
  public orders: RestaurantOrderUI[] = [];
  public tables: RestaurantTable[] = [];
  public menuItems: MenuItem[] = [];
  public currentTime: Date = new Date();
  public isMuted: boolean = false;
  public isFullscreen: boolean = false;
  public isLoading: boolean = false;

  private channel: BroadcastChannel | null = null;
  private pollIntervalId: any = null;
  private clockIntervalId: any = null;
  private elapsedIntervalId: any = null;
  private knownOrderIds: Set<string> = new Set();

  // Persistent cache of order items & order-level notes
  private orderItemsCache = new Map<number, RestaurantOrderItem[]>();
  private orderNotesCache = new Map<number, string>();

  constructor(
    private restaurantApi: RestaurantApiService,
    private ngZone: NgZone
  ) {}

  ngOnInit(): void {
    // 1. Resolve store id from query params or localStorage
    const urlParams = new URLSearchParams(window.location.search);
    const paramStoreId = urlParams.get("store_id");
    const storedStoreId = localStorage.getItem("store_id");

    if (paramStoreId) {
      this.storeId = parseInt(paramStoreId, 10);
    } else if (storedStoreId) {
      this.storeId = parseInt(storedStoreId, 10);
    } else {
      this.storeId = 8;
    }

    try {
      const storeDataStr = localStorage.getItem("store_data");
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        this.storeName = storeData?.name || "Kitchen Display";
      }
    } catch (e) {
      console.warn("Could not parse store_data from localStorage", e);
    }

    // 2. Initial load
    this.loadOrders(true);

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
    this.isLoading = true;
    forkJoin({
      tables: this.restaurantApi.getStoreTables(this.storeId).pipe(catchError(() => of([]))),
      orders: this.restaurantApi.getStoreOrders(this.storeId).pipe(catchError(() => of([]))),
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
            o => o.id && (!o.items || o.items.length === 0) && !this.orderItemsCache.has(o.id)
          );

          if (missingItemsOrders.length > 0) {
            missingItemsOrders.forEach(o => {
              if (o.id) {
                this.restaurantApi.getOrder(o.id).subscribe(details => {
                  if (details && details.items && details.items.length > 0) {
                    this.orderItemsCache.set(o.id!, details.items);
                    if (details.order?.notes) {
                      this.orderNotesCache.set(o.id!, details.order.notes);
                    }
                    // Refresh order card in the list
                    const idx = this.orders.findIndex(ord => ord.rawId === o.id);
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

        } else if (isInitial && this.orders.length === 0) {
          // Fallback to sample orders if none exist on server yet
          this.orders = this.getDefaultMockOrders();
          this.orders.forEach(o => this.knownOrderIds.add(o.id));
        }
      },
      error: () => {
        this.isLoading = false;
        if (isInitial && this.orders.length === 0) {
          this.orders = this.getDefaultMockOrders();
        }
      }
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

    const cachedItems = order.id ? this.orderItemsCache.get(order.id) : null;
    const orderItems = order.items || (order as any).order_items || cachedItems || [];
    const orderNote = order.notes || (order.id ? this.orderNotesCache.get(order.id) : '') || '';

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
        let mods: string[] = [];
        const rawMods = i.modifiers_snapshot || i.modifiers || i.selected_modifiers;
        if (rawMods) {
          try {
            const parsedMods = typeof rawMods === "string" ? JSON.parse(rawMods) : rawMods;
            if (Array.isArray(parsedMods)) {
              mods = parsedMods.map((m: any) => m.name || m.modifier_name || String(m));
            } else if (typeof parsedMods === "object") {
              mods = Object.values(parsedMods).map((m: any) => m.name || String(m));
            }
          } catch (e) {}
        }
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

    let elapsed = 1;
    if (order.created_at) {
      const diffMs = Date.now() - new Date(order.created_at).getTime();
      elapsed = Math.max(1, Math.round(diffMs / 60000));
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
      rawId: order.id || 0,
      table: tableName,
      isTakeaway,
      items: itemsDesc,
      parsedItems,
      orderNote: orderNote,
      elapsedTime: elapsed,
      waiter: order.cashier_id ? `Cashier #${order.cashier_id}` : "POS Server",
      status: uiStatus,
      createdAt: order.created_at
    };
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

  private getDefaultMockOrders(): RestaurantOrderUI[] {
    return [
      {
        id: "KOT-1042",
        rawId: 1042,
        table: "Table 1",
        isTakeaway: false,
        items: "1x Margherita Flatbread, 2x Soda",
        parsedItems: [
          { name: "Margherita Flatbread", quantity: 1, modifiers: ["Extra Cheese"], notes: "Crispy crust" },
          { name: "Soda", quantity: 2 }
        ],
        orderNote: "Customer requested quick service",
        elapsedTime: 14,
        waiter: "Staff #1",
        status: "PREPARING"
      },
      {
        id: "KOT-1043",
        rawId: 1043,
        table: "Table 6",
        isTakeaway: false,
        items: "2x Truffle Cheese Fries, 1x Mocktail",
        parsedItems: [
          { name: "Truffle Cheese Fries", quantity: 2, modifiers: ["Spicy Mayo Dip"] },
          { name: "Berry Mocktail", quantity: 1, notes: "No ice" }
        ],
        elapsedTime: 4,
        waiter: "Staff #2",
        status: "PENDING"
      },
      {
        id: "KOT-1041",
        rawId: 1041,
        table: "Table 5",
        isTakeaway: false,
        items: "1x Double Crispy Burger, 1x Lava Cake",
        parsedItems: [
          { name: "Double Crispy Burger", quantity: 1, modifiers: ["No Pickles", "Extra Bacon"] },
          { name: "Lava Cake", quantity: 1 }
        ],
        orderNote: "Allergy: Nut allergy",
        elapsedTime: 22,
        waiter: "Staff #1",
        status: "READY"
      },
      {
        id: "KOT-1040",
        rawId: 1040,
        table: "Takeaway",
        isTakeaway: true,
        items: "1x Garlic Shrimp Pasta, 1x Sparkling Water",
        parsedItems: [
          { name: "Garlic Shrimp Pasta", quantity: 1 },
          { name: "Sparkling Water", quantity: 1 }
        ],
        elapsedTime: 35,
        waiter: "Staff #3",
        status: "SERVED"
      }
    ];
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

    order.status = nextStatus;

    if (order.rawId && apiStatus) {
      this.restaurantApi.updateOrderStatus(order.rawId, apiStatus).subscribe({
        next: () => console.log(`Order ${order.id} status updated to ${apiStatus}`),
        error: (err) => console.warn(`Could not update order status on server:`, err)
      });
    }
  }

  cancelOrder(order: RestaurantOrderUI): void {
    this.orders = this.orders.filter(o => o.id !== order.id);
    if (order.rawId) {
      this.restaurantApi.updateOrderStatus(order.rawId, "cancelled").subscribe({
        next: () => console.log(`Order ${order.id} cancelled`),
        error: (err) => console.warn(`Could not cancel order on server:`, err)
      });
    }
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
