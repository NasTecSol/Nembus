import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { Router, RouterLink, RouterLinkActive } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { AuthService } from "../../core/services/auth.service";

interface MenuItem {
  id: string;
  name: string;
  path?: string;
  icon: string;
  expanded?: boolean;
  children?: MenuItem[];
}

@Component({
  selector: "app-sidebar",
  standalone: true,
  imports: [CommonModule, RouterLinkActive, RouterLink, TranslateModule],
  templateUrl: "./sidebar.component.html",
})
export class SidebarComponent {
  public menuItems: MenuItem[] = [
    {
      id: "dashboard",
      name: "SIDEBAR.DASHBOARD",
      path: "/dashboard",
      icon: "fas fa-tachometer-alt"
    },
    {
      id: "users",
      name: "SIDEBAR.USER_ROLES_PERMISSIONS",
      icon: "fas fa-users-cog",
      expanded: false,
      children: [
        { id: "users-list", name: "SIDEBAR.USER_LIST", path: "/users", icon: "fas fa-list" },
        { id: "users-roles", name: "SIDEBAR.ROLES", path: "/users/roles", icon: "fas fa-user-tag" },
        { id: "users-permissions", name: "SIDEBAR.PERMISSIONS", path: "/users/permissions", icon: "fas fa-key" }
      ]
    },
    {
      id: "inventory",
      name: "SIDEBAR.INVENTORY",
      icon: "fas fa-boxes",
      expanded: false,
      children: [
        { id: "inventory-items", name: "SIDEBAR.ITEMS", path: "/inventory", icon: "fas fa-box" },
        { id: "inventory-categories", name: "SIDEBAR.CATEGORIES", path: "/inventory/categories", icon: "fas fa-layer-group" },
        { id: "inventory-stock", name: "SIDEBAR.STOCK_MANAGEMENT", path: "/inventory/stock", icon: "fas fa-warehouse" }
      ]
    },
    {
      id: "wholesale",
      name: "SIDEBAR.WHOLESALE_PRODUCTS",
      icon: "fas fa-cogs",
      expanded: false,
      children: [
        { id: "wholesale-products", name: "SIDEBAR.PRODUCTS", path: "/wholesale", icon: "fas fa-shopping-bag" },
        { id: "wholesale-pricing", name: "SIDEBAR.PRICING", path: "/wholesale/pricing", icon: "fas fa-dollar-sign" },
        { id: "wholesale-orders", name: "SIDEBAR.ORDERS", path: "/wholesale/orders", icon: "fas fa-clipboard-list" }
      ]
    },
    {
      id: "stores",
      name: "SIDEBAR.STORES_LOCATIONS",
      path: "/stores",
      icon: "fas fa-store"
    },
    {
      id: "cash-collection",
      name: "SIDEBAR.CASH_COLLECTION",
      icon: "fas fa-money-bill-wave",
      expanded: false,
      children: [
        { id: "cash-transactions", name: "SIDEBAR.TRANSACTIONS", path: "/cash-collection", icon: "fas fa-exchange-alt" },
        { id: "cash-reports", name: "SIDEBAR.REPORTS", path: "/cash-collection/reports", icon: "fas fa-file-invoice-dollar" }
      ]
    },
    {
      id: "purchasing",
      name: "SIDEBAR.PURCHASING",
      icon: "fas fa-cart-plus",
      expanded: false,
      children: [
        { id: "purchase-orders", name: "SIDEBAR.PURCHASE_ORDERS", path: "/purchasing", icon: "fas fa-file-alt" },
        { id: "purchase-requests", name: "SIDEBAR.REQUESTS", path: "/purchasing/requests", icon: "fas fa-clipboard-check" },
        { id: "purchase-history", name: "SIDEBAR.HISTORY", path: "/purchasing/history", icon: "fas fa-history" }
      ]
    },
    {
      id: "promotions",
      name: "SIDEBAR.PROMOTIONS_DISCOUNTS",
      icon: "fas fa-percent",
      expanded: false,
      children: [
        { id: "promo-active", name: "SIDEBAR.ACTIVE_PROMOTIONS", path: "/promotions", icon: "fas fa-tag" },
        { id: "promo-coupons", name: "SIDEBAR.COUPONS", path: "/promotions/coupons", icon: "fas fa-ticket-alt" },
        { id: "promo-scheduled", name: "SIDEBAR.SCHEDULED", path: "/promotions/scheduled", icon: "fas fa-calendar-alt" }
      ]
    },
    {
      id: "reports",
      name: "SIDEBAR.REPORTS",
      icon: "fas fa-chart-line",
      expanded: false,
      children: [
        { id: "reports-sales", name: "SIDEBAR.SALES_REPORTS", path: "/reports", icon: "fas fa-chart-bar" },
        { id: "reports-inventory", name: "SIDEBAR.INVENTORY_REPORTS", path: "/reports/inventory", icon: "fas fa-cubes" },
        { id: "reports-financial", name: "SIDEBAR.FINANCIAL_REPORTS", path: "/reports/financial", icon: "fas fa-coins" }
      ]
    },
    {
      id: "suppliers",
      name: "SIDEBAR.SUPPLIERS",
      path: "/suppliers",
      icon: "fas fa-archive"
    },
    {
      id: "ui-modules",
      name: "UI_MODULES",
      path: "/Ui-Modules",
      icon: "fas fa-th-large"
    },
    {
      id: "settings",
      name: "SIDEBAR.SETTINGS",
      icon: "fas fa-cogs",
      expanded: false,
      children: [
        { id: "settings-general", name: "SIDEBAR.GENERAL", path: "/settings/general", icon: "fas fa-sliders-h" },
        { id: "settings-preferences", name: "SIDEBAR.PREFERENCES", path: "/settings/preferences", icon: "fas fa-user-cog" },
        { id: "settings-security", name: "SIDEBAR.SECURITY", path: "/settings/security", icon: "fas fa-lock" }
      ]
    }
  ];

  constructor(private authService: AuthService, private router: Router) {}

  toggleMenu(itemId: string): void {
    const item = this.findMenuItem(itemId);
    if (item) {
      item.expanded = !item.expanded;
      // Close other expanded menus when opening one
      if (item.expanded) {
        this.closeOtherMenus(itemId);
      }
    }
  }

  private findMenuItem(id: string): MenuItem | undefined {
    return this.menuItems.find(item => item.id === id);
  }

  private closeOtherMenus(exceptId: string): void {
    this.menuItems.forEach(item => {
      if (item.id !== exceptId && item.children) {
        item.expanded = false;
      }
    });
  }

  logout(): void {
    this.authService.logout();
    this.router.navigate(["/login"]);
  }
}