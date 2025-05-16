import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { RouterLink, RouterLinkActive } from "@angular/router";

@Component({
  selector: "app-sidebar",
  imports: [CommonModule, RouterLinkActive, RouterLink],
  templateUrl: "./sidebar.component.html",
  styleUrl: "./sidebar.component.scss",
})
export class SidebarComponent {
  menuItems = [
    {
      name: "Dashboard",
      path: "/dashboard",
      icon: "fas fa-tachometer-alt",
    },
    {
      name: "User Roles & Permissions",
      path: "/users",
      icon: "fas fa-users-cog",
    },
    {
      name: "Items & Inventory",
      path: "/dashboard/items-inventory",
      icon: "fas fa-boxes",
    },
    {
      name: "Wholesale Products",
      path: "/dashboard/wholesale-products",
      icon: "fas fa-cogs",
    },
    {
      name: "Stores & Locations",
      path: "/dashboard/stores-locations",
      icon: "fas fa-store",
    },
    {
      name: "Cash Collection",
      path: "/dashboard/cash-collection",
      icon: "fas fa-money-bill-wave",
    },
    {
      name: "Purchasing",
      path: "/dashboard/purchasing",
      icon: "fas fa-cart-plus",
    },
    {
      name: "Promotions & Discounts",
      path: "/promotions",
      icon: "fas fa-percent",
    },
    { name: "Reports", path: "/dashboard/reports", icon: "fas fa-chart-line" },
    { name: "Supplies", path: "/dashboard/supplies", icon: "fas fa-archive" },
    { name: "Settings", path: "/dashboard/settings", icon: "fas fa-cogs" },
  ];
}
