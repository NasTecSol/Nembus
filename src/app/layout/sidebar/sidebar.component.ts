import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { Router, RouterLink, RouterLinkActive } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { AuthService } from "../../core/services/auth.service";

@Component({
  selector: "app-sidebar",
  imports: [CommonModule, RouterLinkActive, RouterLink, TranslateModule],
  templateUrl: "./sidebar.component.html",
})
export class SidebarComponent {
  public menuItems = [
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
      path: "/inventory",
      icon: "fas fa-boxes",
    },
    {
      name: "Wholesale Products",
      path: "/wholesale",
      icon: "fas fa-cogs",
    },
    {
      name: "Stores & Locations",
      path: "/stores",
      icon: "fas fa-store",
    },
    {
      name: "Cash Collection",
      path: "/cash-collection",
      icon: "fas fa-money-bill-wave",
    },
    {
      name: "Purchasing",
      path: "/purchasing",
      icon: "fas fa-cart-plus",
    },
    {
      name: "Promotions & Discounts",
      path: "/promotions",
      icon: "fas fa-percent",
    },
    {
      name: "Reports",
      path: "/reports",
      icon: "fas fa-chart-line",
    },
    {
      name: "Suppliers",
      path: "/suppliers",
      icon: "fas fa-archive",
    },
    {
      name: "Settings",
      path: "/settings",
      icon: "fas fa-cogs",
    },
  ];

  constructor(private authService: AuthService, private router: Router) {}
  logout() {
    this.authService.logout();
    this.router.navigate(["/login"]);
  }
}
