import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AppCapabilitiesService } from '../config/app-capabilities';
import { isMasterOnlyRoute, isMasterTenant } from '../utils/tenant-context';
import { UiProfileService } from './ui-profile.service';

export interface NavSubmenuItem {
  id: string;
  name: string;
  path: string;
  icon: string;
  description?: string;
  parentMenu?: string;
}

export interface NavMenuItem {
  id: string;
  name: string;
  icon: string;
  path?: string;
  children: NavSubmenuItem[];
}

export interface NavModuleItem {
  id: string;
  name: string;
  description: string;
  icon: string;
  menus: NavMenuItem[];
  /** Flat list of all navigable routes under this module */
  routes: NavSubmenuItem[];
}

interface NavigationSubmenu {
  has_access: boolean;
  submenu_code: string;
  submenu_icon: string;
  submenu_name: string;
  submenu_order: number;
  submenu_route: string;
  submenu_is_active: boolean;
}

interface NavigationMenu {
  menu_code: string;
  menu_icon: string;
  menu_name: string;
  menu_order: number;
  menu_route: string;
  menu_is_active: boolean;
  submenus: NavigationSubmenu[];
}

interface NavigationModule {
  module_code: string;
  module_name: string;
  module_description: string;
  module_icon: string;
  module_order: number;
  module_is_active: boolean;
  menus: NavigationMenu[];
}

@Injectable({ providedIn: 'root' })
export class NavDataService {
  private readonly capabilities = inject(AppCapabilitiesService);
  private readonly uiProfile = inject(UiProfileService);
  private modulesCache: NavModuleItem[] | null = null;
  private readonly iconMap: Record<string, string> = {
    dashboard: 'fas fa-tachometer-alt',
    building: 'fas fa-building',
    briefcase: 'fas fa-briefcase',
    users: 'fas fa-users',
    store: 'fas fa-store',
    'shopping-cart': 'fas fa-shopping-cart',
    'user-check': 'fas fa-user-check',
    package: 'fas fa-box',
    box: 'fas fa-cube',
    'user-circle': 'fas fa-user-circle',
    truck: 'fas fa-truck',
    'file-text': 'fas fa-file-alt',
    'shopping-bag': 'fas fa-shopping-bag',
    'bar-chart': 'fas fa-chart-bar',
    settings: 'fas fa-cog',
    home: 'fas fa-home',
    'trending-up': 'fas fa-chart-line',
    layout: 'fas fa-th-large',
    list: 'fas fa-list',
    plus: 'fas fa-plus',
    shield: 'fas fa-shield-alt',
    grid: 'fas fa-th',
    'user-plus': 'fas fa-user-plus',
    activity: 'fas fa-chart-area',
    'map-pin': 'fas fa-map-marker-alt',
    'credit-card': 'fas fa-credit-card',
    monitor: 'fas fa-desktop',
    calendar: 'fas fa-calendar-alt',
    award: 'fas fa-trophy',
    clock: 'fas fa-clock',
    history: 'fas fa-history',
    unlock: 'fas fa-unlock',
    lock: 'fas fa-lock',
    'alert-triangle': 'fas fa-exclamation-triangle',
    'arrow-right': 'fas fa-arrow-right',
    clipboard: 'fas fa-clipboard',
    upload: 'fas fa-upload',
    tag: 'fas fa-tag',
    'dollar-sign': 'fas fa-dollar-sign',
    'check-circle': 'fas fa-check-circle',
    'refresh-cw': 'fas fa-sync-alt',
    percent: 'fas fa-percent',
    eye: 'fas fa-eye',
    menu: 'fas fa-bars',
    'x-circle': 'fas fa-times-circle',
    people: 'fas fa-users',
    inventory: 'fas fa-boxes',
    shipping: 'fas fa-shipping-fast',
    warehouse: 'fas fa-warehouse',
    receipt: 'fas fa-receipt',
    money: 'fas fa-money-bill-wave',
    chart: 'fas fa-chart-bar',
    analytics: 'fas fa-chart-pie',
    document: 'fas fa-file-alt',
    folder: 'fas fa-folder',
    build: 'fas fa-tools',
    security: 'fas fa-shield-alt',
    key: 'fas fa-key',
    admin: 'fas fa-user-shield',
    group: 'fas fa-users-cog',
    business: 'fas fa-briefcase',
    location: 'fas fa-map-marker-alt',
    map: 'fas fa-map',
    schedule: 'fas fa-calendar-alt',
    notifications: 'fas fa-bell',
    email: 'fas fa-envelope',
    cloud: 'fas fa-cloud',
    code: 'fas fa-code',
    cart: 'fas fa-shopping-cart',
    payments: 'fas fa-credit-card',
    bank: 'fas fa-university',
    trending: 'fas fa-chart-line',
    restaurant: 'fas fa-utensils',
    pos: 'fas fa-cash-register',
    category: 'fas fa-tags',
    layers: 'fas fa-layer-group',
    support: 'fas fa-life-ring',
    report: 'fas fa-file-invoice-dollar',
    pie: 'fas fa-chart-pie',
    link: 'fas fa-link',
    user: 'fas fa-user',
    bell: 'fas fa-bell',
    search: 'fas fa-search',
    trash: 'fas fa-trash',
    edit: 'fas fa-edit',
    phone: 'fas fa-phone',
    globe: 'fas fa-globe',
    refresh: 'fas fa-sync-alt',
    database: 'fas fa-database',
    gift: 'fas fa-gift',
    calculator: 'fas fa-calculator',
    adjustments: 'fas fa-sliders-h',
    barcode: 'fas fa-barcode',
    'cash-register': 'fas fa-cash-register',
    printer: 'fas fa-print',
    ticket: 'fas fa-ticket-alt',
    wallet: 'fas fa-wallet',
    vault: 'fas fa-shield-alt',
    archive: 'fas fa-archive',
    badge: 'fas fa-award',
    'clipboard-list': 'fas fa-clipboard-list',
    terminal: 'fas fa-terminal',
    'user-group': 'fas fa-users',
    wifi: 'fas fa-wifi',
    scale: 'fas fa-balance-scale',
    'building-office': 'fas fa-building',
    cube: 'fas fa-cube',
    'lock-open': 'fas fa-lock-open',
    identification: 'fas fa-id-card',
    utensils: 'fas fa-utensils',
    kitchen: 'fas fa-fire',
    beverage: 'fas fa-glass-martini-alt',
    cake: 'fas fa-birthday-cake',
    table: 'fas fa-table',
    meals: 'fas fa-hamburger',
    'dining-menu': 'fas fa-book-open',
    items: 'fas fa-list',
    template: 'fas fa-layer-group',
    approval: 'fas fa-check-double',
    policy: 'fas fa-gavel',
    tenant: 'fas fa-city',
  };

  constructor(private router: Router) {}

  getModules(): NavModuleItem[] {
    if (this.modulesCache) {
      return this.modulesCache;
    }
    try {
      const raw = sessionStorage.getItem('UI-navigations');
      if (!raw) {
        this.modulesCache = [];
        return [];
      }
      const parsed = JSON.parse(raw);
      const modules: NavigationModule[] = parsed?.data ?? [];
      this.modulesCache = this.transformModules(modules);
      return this.modulesCache;
    } catch {
      this.modulesCache = [];
      return [];
    }
  }

  invalidateCache(): void {
    this.modulesCache = null;
  }

  getActiveModule(): NavModuleItem | null {
    const url = this.router.url;
    return this.getModules().find(m => m.routes.some(r => url.startsWith(r.path))) ?? null;
  }

  getActiveMenu(url: string = this.router.url): NavMenuItem | null {
    const cleanUrl = this.cleanRoutePath(url).toLowerCase();
    let bestMenu: NavMenuItem | null = null;
    let bestLength = -1;

    for (const mod of this.getModules()) {
      for (const menu of mod.menus) {
        for (const child of menu.children) {
          const childPath = this.cleanRoutePath(child.path).toLowerCase();
          if (!childPath) continue;
          const matches =
            cleanUrl === childPath || cleanUrl.startsWith(`${childPath}/`);
          if (matches && childPath.length > bestLength) {
            bestLength = childPath.length;
            bestMenu = menu;
          }
        }
      }
    }

    if (bestMenu) {
      return bestMenu;
    }

    // Fallback for redirected routes (e.g. /a/b/list sharing parent /a/b with sibling /a/b/new)
    const urlParent = this.parentRoutePrefix(cleanUrl);
    if (!urlParent) {
      return null;
    }

    for (const mod of this.getModules()) {
      for (const menu of mod.menus) {
        if (menu.children.length <= 1) continue;
        const hasSiblingInSamePrefix = menu.children.some((child) => {
          const childParent = this.parentRoutePrefix(
            this.cleanRoutePath(child.path).toLowerCase(),
          );
          return childParent === urlParent;
        });
        if (hasSiblingInSamePrefix) {
          return menu;
        }
      }
    }

    return null;
  }

  private cleanRoutePath(path: string): string {
    if (!path) return '';
    const trimmed = path.split(/[?#]/)[0].trim();
    if (!trimmed) return '';
    const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : withSlash;
  }

  private parentRoutePrefix(path: string): string {
    const segments = path.split('/').filter(Boolean);
    if (segments.length < 2) return '';
    return `/${segments.slice(0, -1).join('/')}`;
  }

  getModuleForRoute(path: string): NavModuleItem | null {
    return this.getModules().find(m => m.routes.some(r => path.startsWith(r.path))) ?? null;
  }

  mapIcon(apiIcon: string): string {
    return this.iconMap[apiIcon] || `fas fa-${apiIcon}`;
  }

  private transformModules(modules: NavigationModule[]): NavModuleItem[] {
    // Strict master-only isolation: never render tenant-management entries in
    // a non-master tenant, even if the server payload drifted.
    const master = isMasterTenant();
    return modules
      .filter(m => m.module_is_active)
      .filter(m => master || m.module_code !== 'tenants')
      .filter(m => this.uiProfile.isModuleEnabled(m.module_code))
      .sort((a, b) => a.module_order - b.module_order)
      .map(module => {
        const menus: NavMenuItem[] = [];
        const routes: NavSubmenuItem[] = [];

        const activeMenus = module.menus
          .filter(menu => menu.menu_is_active)
          .sort((a, b) => a.menu_order - b.menu_order);

        for (const menu of activeMenus) {
          const menuName = this.uiProfile.labelFor(menu.menu_code, menu.menu_name);
          const accessibleSubmenus = menu.submenus
            .filter(s => s.submenu_is_active && s.has_access)
            .filter(s => master || !isMasterOnlyRoute(s.submenu_route))
            // HiddenInNav defense: parameterized routes must never render in a sidebar.
            .filter(s => !this.isHiddenInNavRoute(s.submenu_route))
            .sort((a, b) => a.submenu_order - b.submenu_order);

          const children: NavSubmenuItem[] = accessibleSubmenus.map(sub => ({
            id: sub.submenu_code,
            name: this.uiProfile.labelFor(sub.submenu_code, sub.submenu_name),
            path: this.normalizePath(sub.submenu_route),
            icon: this.mapIcon(sub.submenu_icon),
            parentMenu: menuName,
          }));

          // A menu that owns submenus must still expose its own primary listing
          // view (e.g. `/customers/list`). Previously `menu.menu_route` was
          // silently dropped whenever submenus existed, hiding listing pages.
          const primaryPath = children.length > 0 ? this.primaryMenuPath(menu.menu_route, master) : '';
          if (primaryPath) {
            const normalizedPrimary = primaryPath.toLowerCase();
            const normalizedMenuName = menuName.trim().toLowerCase();
            const existingPrimary = children.find(child => {
              const childPath = child.path.toLowerCase();
              if (childPath === normalizedPrimary) return true;
              if (child.id === `${menu.menu_code}_entry`) return true;
              if (
                child.name.trim().toLowerCase() === normalizedMenuName &&
                (normalizedPrimary.startsWith(`${childPath}/`) || childPath.startsWith(`${normalizedPrimary}/`))
              ) {
                return true;
              }
              return false;
            });
            if (existingPrimary) {
              if (existingPrimary.id === `${menu.menu_code}_entry` && existingPrimary.path.toLowerCase() !== normalizedPrimary) {
                existingPrimary.path = primaryPath;
              }
            } else {
              children.unshift({
                id: `${menu.menu_code}-primary`,
                name: menuName,
                path: primaryPath,
                icon: this.mapIcon(menu.menu_icon),
                parentMenu: menuName,
              });
            }
          }

          if (children.length > 0) {
            routes.push(...children);
            menus.push({
              id: menu.menu_code,
              name: menuName,
              icon: this.mapIcon(menu.menu_icon),
              path: primaryPath || undefined,
              children,
            });
          } else if (menu.menu_route) {
            if (!master && isMasterOnlyRoute(menu.menu_route)) {
              continue;
            }
            if (this.isHiddenInNavRoute(menu.menu_route)) {
              continue;
            }
            const direct: NavSubmenuItem = {
              id: menu.menu_code,
              name: menuName,
              path: this.normalizePath(menu.menu_route),
              icon: this.mapIcon(menu.menu_icon),
            };
            routes.push(direct);
            menus.push({
              id: menu.menu_code,
              name: menuName,
              icon: this.mapIcon(menu.menu_icon),
              path: direct.path,
              children: [],
            });
          }
        }

        return {
          id: module.module_code,
          name: this.uiProfile.labelFor(module.module_code, module.module_name),
          description: module.module_description,
          icon: this.mapIcon(module.module_icon),
          menus,
          routes,
        };
      })
      .filter(m => m.routes.length > 0);
  }

  /** True for parameterized routes (`:id`, `:token`, ...) that must stay out of navigation. */
  private isHiddenInNavRoute(path: string): boolean {
    return /(^|\/):[A-Za-z_][A-Za-z0-9_]*/.test(path ?? '');
  }

  /**
   * Normalized primary listing route owned by a menu, or `''` when the route
   * must not be rendered for the active tenant (master-only / parameterized).
   */
  private primaryMenuPath(menuRoute: string, master: boolean): string {
    if (!menuRoute) {
      return '';
    }
    if (!master && isMasterOnlyRoute(menuRoute)) {
      return '';
    }
    if (this.isHiddenInNavRoute(menuRoute)) {
      return '';
    }
    return this.normalizePath(menuRoute);
  }

  private normalizePath(path: string): string {
    const cleaned = this.cleanRoutePath(path);
    if (!cleaned) return '';
    return this.capabilities.backofficeRoute(cleaned);
  }
}