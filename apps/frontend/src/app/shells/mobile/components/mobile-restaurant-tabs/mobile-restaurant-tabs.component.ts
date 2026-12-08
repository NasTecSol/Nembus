import { CommonModule } from '@angular/common';
import { Component, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

export type MobileRestaurantTabId = 'tables' | 'menu' | 'checkout' | 'kds' | 'bills';

export interface MobileRestaurantTabItem {
  id: MobileRestaurantTabId;
  label: string;
  route: string;
}

@Component({
  selector: 'app-mobile-restaurant-tabs',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive],
  templateUrl: './mobile-restaurant-tabs.component.html',
  styleUrls: ['./mobile-restaurant-tabs.component.scss'],
})
export class MobileRestaurantTabsComponent {
  readonly tabs: readonly MobileRestaurantTabItem[] = [
    { id: 'tables', label: 'Tables', route: '/dashboard/restaurant-tables' },
    { id: 'menu', label: 'Menu', route: '/dashboard/restaurant-menu' },
    { id: 'checkout', label: 'Checkout', route: '/dashboard/restaurant-checkout' },
    { id: 'kds', label: 'KDS', route: '/dashboard/kitchen-orders' },
    { id: 'bills', label: 'Bills', route: '/dashboard/bills' },
  ];

  readonly activeTab = input<MobileRestaurantTabId | null>(null);
  readonly useRouterLinks = input<boolean>(true);
  readonly badges = input<Partial<Record<MobileRestaurantTabId, number>>>({});

  readonly tabSelected = output<MobileRestaurantTabId>();

  getBadgeCount(tabId: MobileRestaurantTabId): number {
    const count = this.badges()[tabId] ?? 0;
    return Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0;
  }

  formatBadge(count: number): string {
    return count > 99 ? '99+' : String(count);
  }

  onSelectTab(tabId: MobileRestaurantTabId): void {
    this.tabSelected.emit(tabId);
  }
}
