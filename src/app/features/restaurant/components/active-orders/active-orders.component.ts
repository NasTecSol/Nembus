import { Component, OnInit } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";

interface RestaurantOrder {
  id: string;
  table: string;
  items: string;
  elapsedTime: number; // in minutes
  waiter: string;
  status: "PENDING" | "PREPARING" | "READY" | "SERVED";
}

@Component({
  selector: "app-active-orders",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./active-orders.component.html",
})
export class ActiveOrdersComponent implements OnInit {
  public orders: RestaurantOrder[] = [
    { id: "KOT-1042", table: "Table 1", items: "1x Margherita Flatbread, 2x Soda", elapsedTime: 14, waiter: "Sarah K.", status: "PREPARING" },
    { id: "KOT-1043", table: "Table 6", items: "2x Truffle Cheese Fries, 1x Mocktail", elapsedTime: 4, waiter: "Alex M.", status: "PENDING" },
    { id: "KOT-1041", table: "Table 5", items: "1x Double Crispy Burger, 1x Lava Cake", elapsedTime: 22, waiter: "Sarah K.", status: "READY" },
    { id: "KOT-1040", table: "Table 3", items: "1x Garlic Shrimp Pasta, 1x White Wine", elapsedTime: 35, waiter: "Alex M.", status: "SERVED" },
    { id: "KOT-1044", table: "Table 2", items: "2x Crispy Mozzarella Sticks, 2x Soda", elapsedTime: 1, waiter: "Sarah K.", status: "PENDING" },
  ];

  ngOnInit(): void {
  }

  getOrdersByStatus(status: "PENDING" | "PREPARING" | "READY" | "SERVED"): RestaurantOrder[] {
    return this.orders.filter(order => order.status === status);
  }

  advanceStage(order: RestaurantOrder): void {
    if (order.status === "PENDING") {
      order.status = "PREPARING";
    } else if (order.status === "PREPARING") {
      order.status = "READY";
    } else if (order.status === "READY") {
      order.status = "SERVED";
    }
  }

  cancelOrder(order: RestaurantOrder): void {
    this.orders = this.orders.filter(o => o.id !== order.id);
  }

  printKOT(order: RestaurantOrder): void {
    console.log(`Printing Kitchen Order Ticket for ${order.id} (${order.table})`);
  }
}
