import { Component, OnInit } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { RestaurantApiService } from "../../../../core/services/restaurant-api.service";

export type OrderStatus =
  | "pending"
  | "preparing"
  | "ready"
  | "served";

export interface ApiOrder {
  id: number;
  store_id: number;
  table_id: number | null;
  cashier_id: number;
  cashier_session_id: number;
  customer_id: number | null;
  order_number: string;
  order_source: string;
  status: string;
  subtotal: number | string;
  discount_amount: number | string | null;
  tax_amount: number | string;
  total_amount: number | string;
  amount_paid: number | string | null;
  change_given: number | string | null;
  notes: string | null;
  pos_transaction_id: number | null;
  ordered_at: string;
  confirmed_at: string | null;
  served_at: string | null;
  paid_at: string | null;
  metadata?: any;
  created_at: string;
  updated_at: string;
}

export interface RestaurantOrder {
  rawId: number;
  id: string;
  table: string;
  items: string;
  elapsedTime: number;
  waiter: string;
  status: OrderStatus;
  rawOrder?: ApiOrder;
  isUpdating?: boolean;
}

@Component({
  selector: "app-active-orders",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./active-orders.component.html",
})
export class ActiveOrdersComponent implements OnInit {
  public orders: RestaurantOrder[] = [];
  public loading = false;
  public error = "";

  public storeId = 8;
  private cashierCache = new Map<number, string>();

  constructor(
    private restaurantService: RestaurantApiService
  ) {}

  ngOnInit(): void {
    const storedStoreId = localStorage.getItem("store_id");
    this.storeId = storedStoreId ? parseInt(storedStoreId, 10) : 8;
    this.loadOrders();
  }

  loadOrders(): void {
    const storedStoreId = localStorage.getItem("store_id");
    this.storeId = storedStoreId ? parseInt(storedStoreId, 10) : 8;
    this.loading = true;
    this.error = "";

    this.restaurantService.getOrders(this.storeId).subscribe({
      next: (data: ApiOrder[]) => {
        const orderList = Array.isArray(data) ? data : [];
        this.orders = orderList.map((order) => this.mapApiOrder(order));
        this.fetchCashierCodes();
        this.loading = false;
      },
      error: (error: any) => {
        console.error("Failed to load restaurant orders:", error);
        this.error =
          error?.error?.message ||
          error?.message ||
          "Failed to load restaurant orders.";
        this.loading = false;
      },
    });
  }

  private fetchCashierCodes(): void {
    const cashierIds = Array.from(
      new Set(
        this.orders
          .map((o) => o.rawOrder?.cashier_id)
          .filter((id): id is number => typeof id === "number" && id > 0)
      )
    );

    cashierIds.forEach((cashierId) => {
      if (this.cashierCache.has(cashierId)) {
        this.updateOrderWaiters(cashierId, this.cashierCache.get(cashierId)!);
        return;
      }

      this.restaurantService.getCashier(cashierId).subscribe({
        next: (cashier) => {
          const code = cashier?.cashier_code || `Cashier #${cashierId}`;
          this.cashierCache.set(cashierId, code);
          this.updateOrderWaiters(cashierId, code);
        },
        error: (err) => {
          console.error(`Failed to fetch cashier ${cashierId}:`, err);
        },
      });
    });
  }

  private updateOrderWaiters(cashierId: number, code: string): void {
    this.orders.forEach((order) => {
      if (order.rawOrder?.cashier_id === cashierId) {
        order.waiter = code;
      }
    });
  }

  private mapApiOrder(order: ApiOrder): RestaurantOrder {
    const rawStatus = (order.status || "pending").toLowerCase();
    let status: OrderStatus = "pending";

    if (rawStatus === "preparing" || rawStatus === "cooking" || rawStatus === "in_progress") {
      status = "preparing";
    } else if (rawStatus === "ready" || rawStatus === "done") {
      status = "ready";
    } else if (rawStatus === "served" || rawStatus === "completed" || rawStatus === "paid") {
      status = "served";
    } else {
      status = "pending";
    }

    // Elapsed time in minutes
    const diffMinutes = 0;

    // Display items or summary
    const totalAmount =
      order.total_amount != null ? Number(order.total_amount).toFixed(2) : "";
    const itemsDescription = order.notes
      ? order.notes
      : totalAmount
      ? `Total: $${totalAmount} • ${(order.order_source || "pos").toUpperCase()}`
      : `Order ${order.order_number}`;

    const cashierId = order.cashier_id;
    const waiter = cashierId
      ? this.cashierCache.get(cashierId) || `Cashier #${cashierId}`
      : "Staff";

    return {
      rawId: order.id,
      id: order.order_number || `#${order.id}`,
      table: order.table_id ? `Table ${order.table_id}` : "Takeaway",
      items: itemsDescription,
      elapsedTime: diffMinutes,
      waiter,
      status,
      rawOrder: order,
    };
  }

  getOrdersByStatus(
    status: OrderStatus
  ): RestaurantOrder[] {
    return this.orders.filter((order) => order.status === status);
  }

  advanceStage(order: RestaurantOrder): void {
    let nextStatus: OrderStatus | null = null;

    if (order.status === "pending") {
      nextStatus = "preparing";
    } else if (order.status === "preparing") {
      nextStatus = "ready";
    } else if (order.status === "ready") {
      nextStatus = "served";
    }

    if (!nextStatus) return;

    const prevStatus = order.status;
    order.isUpdating = true;
    order.status = nextStatus;

    this.restaurantService
      .updateOrderStatus(order.rawId, nextStatus)
      .subscribe({
        next: () => {
          order.isUpdating = false;
        },
        error: (err) => {
          console.error(`Failed to update status for order ${order.id}:`, err);
          order.isUpdating = false;
          order.status = prevStatus;
        },
      });
  }

  revertStage(order: RestaurantOrder): void {
    let prevStatus: OrderStatus | null = null;

    if (order.status === "served") {
      prevStatus = "ready";
    } else if (order.status === "ready") {
      prevStatus = "preparing";
    } else if (order.status === "preparing") {
      prevStatus = "pending";
    }

    if (!prevStatus) return;

    const currentStatus = order.status;
    order.isUpdating = true;
    order.status = prevStatus;

    this.restaurantService
      .updateOrderStatus(order.rawId, prevStatus)
      .subscribe({
        next: () => {
          order.isUpdating = false;
        },
        error: (err) => {
          console.error(`Failed to revert status for order ${order.id}:`, err);
          order.isUpdating = false;
          order.status = currentStatus;
        },
      });
  }

  cancelOrder(order: RestaurantOrder): void {
    const prevOrders = [...this.orders];
    order.isUpdating = true;
    this.orders = this.orders.filter((o) => o.id !== order.id);

    this.restaurantService
      .updateOrderStatus(order.rawId, "cancelled")
      .subscribe({
        next: () => {
          order.isUpdating = false;
        },
        error: (err) => {
          console.error(`Failed to cancel order ${order.id}:`, err);
          order.isUpdating = false;
          this.orders = prevOrders;
        },
      });
  }

  printKOT(order: RestaurantOrder): void {
    console.log(
      `Printing Kitchen Order Ticket for ${order.id} (${order.table})`
    );
  }
}