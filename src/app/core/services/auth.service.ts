import { Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly mockEmail = 'test@gmail.com';
  private readonly mockPassword = '123456';

  setLoggedIn(status: boolean): void {
    if (!status) this.logout();
  }

  /**
   * Backwards compatible overloads:
   * - BOFC legacy mock login: login(email, password) -> boolean
   * - Real login used by POS/BOFC API flows: login(token, decodedToken) -> void
   */
  login(token: string, decodedToken: any): void;
  login(email: string, password: string): boolean;
  login(a: string, b: any): void | boolean {
    // legacy mock login path
    if (typeof b === 'string') {
      const email = a;
      const password = b;
      if (email === this.mockEmail && password === this.mockPassword) {
        localStorage.setItem('token', 'mock-jwt-token');
        localStorage.setItem('decoded', JSON.stringify({ user_id: 'mock' }));
        return true;
      }
      return false;
    }

    // token-based login path
    const token = a;
    const decodedToken = b;
    localStorage.setItem('token', token);
    localStorage.setItem('decoded', JSON.stringify(decodedToken));
  }

  /**
   * Logout and clear session data (POS + BOFC safe)
   */
  logout(): void {
    // Auth & JWT
    localStorage.removeItem('token');
    localStorage.removeItem('decoded');

    // Cashier session & drawer info
    localStorage.removeItem('cashier_mode');
    localStorage.removeItem('cashier_id');
    localStorage.removeItem('tenantLogo');
    localStorage.removeItem('tenantName');
    localStorage.removeItem('userInfo');
    localStorage.removeItem('NRBA_SESSION');
    localStorage.removeItem('employeeId');
    localStorage.removeItem('lang');
    localStorage.removeItem('sessionExpiration');

    localStorage.removeItem('cashier_name');
    localStorage.removeItem('cashier_session');
    localStorage.removeItem('cashier_drawer_amount');

    // Store & terminal metadata
    if (!environment.pos) {
      localStorage.removeItem('store_id');
      localStorage.removeItem('store_data');
      localStorage.removeItem('terminal_id');
      localStorage.removeItem('terminal_name');
    }
    localStorage.removeItem('currency_code');

    // Permissions & navigation
    localStorage.removeItem('UI-navigations');

    // NGXS persisted state (cart, restaurant_order, cart_visible)
    sessionStorage.removeItem('cart');
    sessionStorage.removeItem('restaurant_order');
    sessionStorage.removeItem('cart_visible');
    localStorage.removeItem('cart');
    localStorage.removeItem('restaurant_order');

    // Redirect URL
    localStorage.removeItem('redirect_url');
  }

  isLoggedIn(): boolean {
    const hasToken = !!localStorage.getItem('token');
    const hasPermissions = !!localStorage.getItem('UI-navigations'); // localStorage survives refresh

    if (hasToken && !hasPermissions) {
      this.logout();
      return false;
    }

    return hasToken && hasPermissions;
  }

  getToken(): string | null {
    return localStorage.getItem('token');
  }

  getDecodedToken(): any {
    const decoded = localStorage.getItem('decoded');
    return decoded ? JSON.parse(decoded) : null;
  }

  getUserPermissions(): any {
    const permissions = localStorage.getItem('UI-navigations');
    return permissions ? JSON.parse(permissions) : null;
  }

  isCashierMode(): boolean {
    return localStorage.getItem('cashier_mode') === 'true';
  }

  getCashierId(): string | null {
    return localStorage.getItem('cashier_id');
  }

  getStoreId(): string | null {
    return localStorage.getItem('store_id');
  }

  getTerminalId(): string | null {
    return localStorage.getItem('terminal_id');
  }

  getCurrentUser(): any {
    return this.getDecodedToken();
  }

  isAuthenticated(): boolean {
    const token = localStorage.getItem('token');
    const decoded = localStorage.getItem('decoded');
    return !!(token && decoded);
  }
}