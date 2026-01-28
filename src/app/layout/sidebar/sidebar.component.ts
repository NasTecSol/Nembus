import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { Router, RouterLink, RouterLinkActive } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { AuthService } from "../../core/services/auth.service";

@Component({
  selector: "app-sidebar",
  standalone: true,
  imports: [CommonModule, RouterLinkActive, RouterLink, TranslateModule],
  templateUrl: "./sidebar.component.html",
})
export class SidebarComponent {
    public menuItems = [
    { name: "SIDEBAR.DASHBOARD", path: "/dashboard", icon: "fas fa-tachometer-alt" },
    { name: "SIDEBAR.USER_ROLES_PERMISSIONS", path: "/users", icon: "fas fa-users-cog" },
    { name: "SIDEBAR.INVENTORY", path: "/inventory", icon: "fas fa-boxes" },
    { name: "SIDEBAR.WHOLESALE_PRODUCTS", path: "/wholesale", icon: "fas fa-cogs" },
    { name: "SIDEBAR.STORES_LOCATIONS", path: "/stores", icon: "fas fa-store" },
    { name: "SIDEBAR.CASH_COLLECTION", path: "/cash-collection", icon: "fas fa-money-bill-wave" },
    { name: "SIDEBAR.PURCHASING", path: "/purchasing", icon: "fas fa-cart-plus" },
    { name: "SIDEBAR.PROMOTIONS_DISCOUNTS", path: "/promotions", icon: "fas fa-percent" },
    { name: "SIDEBAR.REPORTS", path: "/reports", icon: "fas fa-chart-line" },
    { name: "SIDEBAR.SUPPLIERS", path: "/suppliers", icon: "fas fa-archive" },
    { name: "Ui_Modules", path: "/Ui-Modules", icon: "fas fa-archive" },
    { name: "SIDEBAR.SETTINGS", path: "/settings", icon: "fas fa-cogs" }
  ];
  constructor(private authService: AuthService, private router: Router) {}

  logout() {
    this.authService.logout();
    this.router.navigate(["/login"]);
  }
}
