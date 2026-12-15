import { Injectable, inject } from '@angular/core';
import { AppCapabilitiesService } from '../config/app-capabilities';
import { CurrencyService } from './currency.service';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly capabilities = inject(AppCapabilitiesService);
  private readonly currencyService = inject(CurrencyService);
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
        localStorage.setItem('decoded', JSON.stringify({ user_id: 'mock', organization_id: 1 }));
        localStorage.setItem('organization_id', '1');
        return true;
      }
      return false;
    }

    // token-based login path
    const token = a;
    const decodedToken = b;
    localStorage.setItem('token', token);
    localStorage.setItem('decoded', JSON.stringify(decodedToken));
    const orgId = decodedToken?.organization_id ?? decodedToken?.organizationId ?? decodedToken?.org_id ?? decodedToken?.orgId;
    if (orgId !== undefined && orgId !== null) {
      localStorage.setItem('organization_id', String(orgId));
    }
    this.syncCurrencyAfterLogin(token, decodedToken, orgId);
  }

  syncCurrencyAfterLogin(token: string, decodedToken: any, orgId?: unknown): void {
    const resolvedOrgId = orgId ?? decodedToken?.organization_id ?? decodedToken?.organizationId ?? decodedToken?.org_id ?? decodedToken?.orgId;
    const tokenCurrency = decodedToken?.currency_code ?? decodedToken?.currencyCode;
    if (typeof tokenCurrency === 'string' && tokenCurrency.trim() !== '') {
      this.currencyService.setCurrency(tokenCurrency);
    }

    const numericOrgId = Number(resolvedOrgId);
    if (!Number.isInteger(numericOrgId) || numericOrgId <= 0 || typeof fetch !== 'function') {
      return;
    }

    const tenantId = localStorage.getItem('tenantId') || localStorage.getItem('last_cloned_tenant') || '';
    const headers: Record<string, string> = {
      'Authorization': `Bearer ${token}`,
    };
    if (tenantId) {
      headers['x-tenant-id'] = tenantId;
    }

    const applyOrgCurrency = (org: any): boolean => {
      const code = org?.currency_code;
      if (typeof code === 'string' && code.trim() !== '') {
        this.currencyService.setCurrency(code);
        return true;
      }
      return false;
    };

    void fetch(`${environment.baseUrl}/api/organizations/${numericOrgId}`, { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        const org = body?.data ?? body;
        if (applyOrgCurrency(org)) {
          return;
        }
        return fetch(`${environment.baseUrl}/api/organizations`, { headers })
          .then((res) => (res.ok ? res.json() : null))
          .then((listBody) => {
            const list = Array.isArray(listBody?.data)
              ? listBody.data
              : Array.isArray(listBody?.data?.organizations)
                ? listBody.data.organizations
                : Array.isArray(listBody)
                  ? listBody
                  : [];
            const match = list.find((o: any) => Number(o?.id) === numericOrgId) ?? (list.length === 1 ? list[0] : null);
            applyOrgCurrency(match);
          });
      })
      .catch(() => {
        // Non-blocking: keep existing persisted/default currency if offline or request fails.
      });
  }

  /**
   * Logout and clear session data (POS + BOFC safe)
   */
  logout(): void {
    // Auth & JWT
    localStorage.removeItem('token');
    localStorage.removeItem('decoded');
    localStorage.removeItem('organization_id');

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
    if (!this.capabilities.isPos) {
      localStorage.removeItem('store_id');
      localStorage.removeItem('store_data');
      localStorage.removeItem('terminal_id');
      localStorage.removeItem('terminal_name');
      this.currencyService.clearCurrency();
    }

    // Permissions & navigation
    sessionStorage.removeItem('UI-navigations');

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
    const hasPermissions = !!sessionStorage.getItem('UI-navigations');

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
    if (decoded) {
      try {
        return JSON.parse(decoded);
      } catch (e) {}
    }

    const token = localStorage.getItem('token');
    if (token && token.includes('.')) {
      try {
        const base64Url = token.split('.')[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const jsonPayload = decodeURIComponent(
          atob(base64)
            .split('')
            .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
            .join('')
        );
        const decodedObj = JSON.parse(jsonPayload);
        localStorage.setItem('decoded', JSON.stringify(decodedObj));
        const orgId = decodedObj?.organization_id ?? decodedObj?.organizationId ?? decodedObj?.org_id ?? decodedObj?.orgId;
        if (orgId !== undefined && orgId !== null) {
          localStorage.setItem('organization_id', String(orgId));
        }
        return decodedObj;
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  getOrganizationId(): number {
    // 1. Try decoded token
    const decoded = this.getDecodedToken();
    const orgFromDecoded = decoded?.organization_id ?? decoded?.organizationId ?? decoded?.org_id ?? decoded?.orgId;
    if (orgFromDecoded !== undefined && orgFromDecoded !== null && !isNaN(Number(orgFromDecoded)) && Number(orgFromDecoded) > 0) {
      return Number(orgFromDecoded);
    }

    // 2. Try directly stored organization_id in localStorage
    const directOrg = localStorage.getItem('organization_id');
    if (directOrg && !isNaN(Number(directOrg)) && Number(directOrg) > 0) {
      return Number(directOrg);
    }

    // 3. Try store_data from localStorage
    const storeDataStr = localStorage.getItem('store_data');
    if (storeDataStr) {
      try {
        const storeData = JSON.parse(storeDataStr);
        if (storeData?.organization_id && Number(storeData.organization_id) > 0) {
          return Number(storeData.organization_id);
        }
      } catch (e) {}
    }

    // Default fallback
    return 1;
  }

  setOrganizationId(orgId: number | string): void {
    if (orgId !== undefined && orgId !== null) {
      localStorage.setItem('organization_id', String(orgId));
    }
  }

  getUserPermissions(): any {
    const permissions = sessionStorage.getItem('UI-navigations');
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