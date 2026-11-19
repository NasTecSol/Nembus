import { Injectable } from '@angular/core';

export interface NavMenuItem {
  label: string;
  icon: string;
  route: string;
  submenuCode: string;
}

/** Reads UI-navigations from sessionStorage. NEVER caches — always reads fresh. */
@Injectable({ providedIn: 'root' })
export class NavPermissionService {

  constructor() {
    if (typeof window !== 'undefined') {
      (window as any).debugPermissions = () => {
        const modules = this.parse();
        console.group('%c🔑 POS Permissions Debugger', 'color: #009689; font-weight: bold; font-size: 14px;');
        
        const summary: any[] = [];
        modules.forEach(mod => {
          (mod.menus ?? []).forEach((menu: any) => {
            (menu.submenus ?? []).forEach((sub: any) => {
              const matchedPerms = menu.menu_permissions?.filter((p: string) => 
                sub.required_permissions?.some((rp: string) => rp.toLowerCase() === p.toLowerCase())
              ) || [];
              summary.push({
                'Menu': menu.menu_name,
                'Submenu Name': sub.submenu_name,
                'Submenu Code': sub.submenu_code,
                'Has Access': sub.has_access ? '🟢 YES' : '🔴 NO',
                'Required Permissions': sub.required_permissions?.join(', ') || 'None',
                'Granted Permissions': matchedPerms.join(', ') || 'None'
              });
            });
          });
        });
        
        console.table(summary);
        console.groupEnd();
        return 'Permissions debug complete.';
      };
    }
  }

  /** Parse sessionStorage every call — cheap and always fresh */
  private parse(): any[] {
    try {
      const raw = sessionStorage.getItem('UI-navigations');
      if (!raw) return [];
      const json = JSON.parse(raw);
      return Array.isArray(json) ? json : (Array.isArray(json?.data) ? json.data : []);
    } catch {
      return [];
    }
  }

  /** Returns true ONLY if the submenu code exists AND has_access === true */
  hasAccess(submenuCode: string): boolean {
    if (!submenuCode) return false;
    const modules = this.parse();
    const target = submenuCode.toLowerCase().replace(/_/g, '-');
    const findExactAccess = (codeToFind: string): boolean | undefined => {
      for (const mod of modules) {
        for (const menu of mod.menus ?? []) {
          for (const sub of menu.submenus ?? []) {
            const code = (sub.submenu_code ?? '').toLowerCase().replace(/_/g, '-');
            if (code === codeToFind) return sub.has_access === true;
          }
        }
      }
      return undefined;
    };

    const exactAccess = findExactAccess(target);
    if (exactAccess !== undefined) return exactAccess;

    // The plural route may use the singular permission code, but opening a
    // session must never grant permission to view an already active session.
    if (target === 'active-sessions') {
      return findExactAccess('active-session') === true;
    }
    return false;
  }

  /** Checks for a specific granular permission string in the menu_permissions arrays */
  hasPermission(permission: string): boolean {
    if (!permission) return false;
    const modules = this.parse();
    const target = permission.toLowerCase();
    for (const mod of modules) {
      for (const menu of mod.menus ?? []) {
        for (const perm of menu.menu_permissions ?? []) {
          if (perm.toLowerCase() === target) {
            return true;
          }
        }
      }
    }
    return false;
  }

  /** Returns true if ANY of the given submenu codes has access */
  hasAnyAccess(codes: string[]): boolean {
    return codes.some(code => this.hasAccess(code));
  }

  /**
   * Items tab = process_sale OR any Product Management submenu.
   * Grid and List views are both allowed if items access is true.
   */
  canAccessItems(): boolean {
    return this.canAccessRetail() || this.canAccessWholesale() || this.canAccessRestaurant() || this.hasPermission('sale:view_products');
  }

  canAccessRestaurant(): boolean {
    return this.hasPermission('sale:view_restaurant_mode');
  }

  canAccessRetail(): boolean {
    return this.hasPermission('sale:view_retail_pricelist');
  }

  canAccessWholesale(): boolean {
    return this.hasPermission('sale:view_wholesale_pricelist');
  }

  /** Cash Collection / Cash Register hamburger item */
  canAccessCashRegister(): boolean {
    return this.hasPermission('sale:view_collection') || this.hasPermission('sale:submit_collection');
  }

  /** Close Shift in hamburger */
  canAccessCloseSession(): boolean {
    return this.hasPermission('sale:close_session')
      || this.hasPermission('pos:close_session')
      || this.hasPermission('cashiers:manage_sessions');
  }

  /** Start / Open session */
  canOpenSession(): boolean {
    return this.hasPermission('sale:open_session')
      || this.hasPermission('pos:open_session')
      || this.hasPermission('cashiers:manage_sessions');
  }

  /** View the current cashier session and its drawer details. */
  canViewActiveSession(): boolean {
    return this.hasAccess('active-sessions') || this.hasPermission('cashiers:view_sessions');
  }

  /** Complete a retail or restaurant sale. */
  canProcessSales(): boolean {
    return this.hasAccess('process_sale')
      || this.hasPermission('sale:process_sale')
      || this.hasPermission('pos:process_sales')
      || this.hasPermission('sale:process_sales');
  }

  /** View session summary / history */
  canViewSessionHistory(): boolean {
    return this.hasPermission('sale:view_summary');
  }

  /** Add Customer — show "Create Guest Customer" button in POS sidebar */
  canCreateCustomer(): boolean {
    return this.hasPermission('sale:add_customer') || this.hasPermission('sale:add_guest');
  }

  /** View customer list search */
  canViewCustomerList(): boolean {
    return this.hasPermission('sale:view_list');
  }

  /** View Bills list */
  canAccessBills(): boolean {
    return this.hasPermission('sale:view_bills') || this.hasPermission('sale:edit_bills');
  }

  /** Cart actions */
  canAccessCart(): boolean {
    return this.hasPermission('sale:open_cart') || this.canAddItemsToCart() || this.canDeleteItemsFromCart();
  }

  canAddItemsToCart(): boolean {
    return this.hasPermission('sale:add_items') || this.hasPermission('sale:add_to_cart');
  }

  canDeleteItemsFromCart(): boolean {
    return this.hasPermission('sale:delete_items');
  }

  canDraftOrders(): boolean {
    return this.hasPermission('sale:draft_order') || this.hasPermission('sale:biometric_draft_order');
  }

  /** Apply discounts permission check */
  canApplyDiscounts(): boolean {
    return this.hasPermission('sale:apply_discounts_and_coupons') ||
           this.hasPermission('pos:apply_discounts') ||
           this.hasPermission('promotions_&_discounts:add') ||
           this.hasPermission('promotions_&_discounts:list');
  }


  /**
   * Returns ONLY submenus that exist in sessionStorage AND have has_access.
   * Only includes codes that map to hamburger items (not tabs/buttons).
   */
  getHamburgerItems(): NavMenuItem[] {
    const HAMBURGER_MAP: Record<string, { label: string; icon: string; route: string }> = {};

    const modules = this.parse();
    const items: NavMenuItem[] = [];
    const seen = new Set<string>();

    for (const mod of modules) {
      for (const menu of mod.menus ?? []) {
        for (const sub of menu.submenus ?? []) {
          const code: string = sub.submenu_code;
          if (sub.has_access && HAMBURGER_MAP[code] && !seen.has(code)) {
            seen.add(code);
            items.push({ submenuCode: code, ...HAMBURGER_MAP[code] });
          }
        }
      }
    }
    return items;
  }
}
