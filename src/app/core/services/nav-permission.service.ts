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
    const modules = this.parse();
    for (const mod of modules) {
      for (const menu of mod.menus ?? []) {
        for (const sub of menu.submenus ?? []) {
          if (sub.submenu_code === submenuCode) {
            return sub.has_access === true;
          }
        }
      }
    }
    // NOT found → no access (strict mode)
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
    return this.hasAnyAccess(['process_sale', 'WHOLESALE', 'RETAILS', 'RESTURANT']);
  }

  /** Cash Collection / Cash Register hamburger item */
  canAccessCashRegister(): boolean {
    return this.hasAccess('CASH_REGISTER');
  }

  /** Close Shift in hamburger */
  canAccessCloseSession(): boolean {
    return this.hasAccess('close_session');
  }

  /** Add Customer — show "Create Guest Customer" button in POS sidebar */
  canCreateCustomer(): boolean {
    return this.hasAccess('add_customer');
  }


  /**
   * Returns ONLY submenus that exist in sessionStorage AND have has_access.
   * Only includes codes that map to hamburger items (not tabs/buttons).
   */
  getHamburgerItems(): NavMenuItem[] {
    const HAMBURGER_MAP: Record<string, { label: string; icon: string; route: string }> = {
      active_sessions:     { label: 'Active Sessions',       icon: 'fa-clock',         route: '/dashboard/sessions/active' },
      session_history:     { label: 'Session History',       icon: 'fa-history',       route: '/dashboard/sessions/history' },
      customer_list:       { label: 'Customer List',         icon: 'fa-users',         route: '/dashboard/customers' },
      add_customer:        { label: 'Add Customer',          icon: 'fa-user-plus',     route: '/dashboard/customers/new' },
      customer_history:    { label: 'Customer History',      icon: 'fa-history',       route: '/dashboard/customers/history' },
    };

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
