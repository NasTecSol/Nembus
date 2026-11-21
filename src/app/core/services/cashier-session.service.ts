import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface CashierSession {
  id: string;
  cashier_id: number;
  pos_terminal_id: number;
  session_number: string;
  opening_balance: number | string; // API returns number
  closing_balance?: number | string;
  status: 'open' | 'closed' | 'active';
  opening_time?: string; // API uses this
  opened_at?: string; // Fallback
  closing_time?: string; // API uses this
  closed_at?: string; // Fallback
  cashier_name?: string;
  cashier_code?: string;
  terminal_name?: string;
  terminal_code?: string;
  expected_balance?: number | string;
  variance?: number | string;
  metadata?: any;
}

@Injectable({
  providedIn: 'root'
})
export class CashierSessionService {
  private apiUrl = environment.baseUrl;
  private readonly drawerAmountStorageKey = 'cashier_drawer_amount';
  
  // Track active session
  private activeSessionSubject = new BehaviorSubject<CashierSession | null>(null);
  public activeSession$ = this.activeSessionSubject.asObservable();

  // Track if session is being opened (loading state)
  private isOpeningSessionSubject = new BehaviorSubject<boolean>(false);
  public isOpeningSession$ = this.isOpeningSessionSubject.asObservable();

  // Running drawer amount for the active cashier session
  private drawerAmountSubject = new BehaviorSubject<number>(0);
  public drawerAmount$ = this.drawerAmountSubject.asObservable();

  constructor(private http: HttpClient) {
    this.loadSessionFromStorage();
  }

  /**
   * Load session from localStorage on init
   */
  private loadSessionFromStorage(): void {
    const sessionStr = localStorage.getItem('cashier_session');
    if (sessionStr) {
      try {
        const session = JSON.parse(sessionStr) as CashierSession;
        this.activeSessionSubject.next(session);
        this.initializeDrawerAmount(session);
        console.log('✅ Loaded active session from storage:', session);
        return;
      } catch (error) {
        console.error('❌ Failed to parse stored session:', error);
        localStorage.removeItem('cashier_session');
        this.clearDrawerAmount();
      }
    }

    const cashierId = this.getCashierId();
    if (this.isCashierMode() && cashierId) {
      this.fetchActiveSession(cashierId).catch(() => {
        this.clearDrawerAmount();
      });
      return;
    }

    this.clearDrawerAmount();
  }

  /**
   * Check if cashier mode is enabled
   */
  isCashierMode(): boolean {
    return localStorage.getItem('cashier_mode') === 'true';
  }

  /**
   * Get cashier ID from localStorage
   */
  getCashierId(): number | null {
    const cashierId = localStorage.getItem('cashier_id');
    return cashierId ? parseInt(cashierId, 10) : null;
  }

  /**
   * Get terminal ID from localStorage
   */
  getTerminalId(): number | null {
    const terminalId = localStorage.getItem('terminal_id');
    return terminalId ? parseInt(terminalId, 10) : null;
  }

  /**
   * Get sanitized terminal code from localStorage for offline document numbers
   */
  getTerminalCode(): string {
    const raw =
      localStorage.getItem('terminal_code') ||
      localStorage.getItem('terminal_name') ||
      (localStorage.getItem('terminal_id') ? `T${localStorage.getItem('terminal_id')}` : 'POS');
    return (raw || 'POS').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'POS';
  }

  private generateRandomHex6(): string {
    const bytes = new Uint8Array(3);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 3; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  /**
   * Check if there's an active session
   */
  hasActiveSession(): boolean {
    const session = this.activeSessionSubject.value;
    return session !== null && (session.status === 'open' || session.status === 'active');
  }

  /**
   * Get current active session
   */
  getActiveSession(): CashierSession | null {
    return this.activeSessionSubject.value;
  }

  /**
   * Get current drawer amount for active session
   */
  getDrawerAmount(): number {
    return this.drawerAmountSubject.value;
  }

  /**
   * Apply signed drawer movement (cash in as +, cash out as -)
   */
  adjustDrawerAmount(delta: number): void {
    const nextAmount = Math.max(0, this.drawerAmountSubject.value + delta);
    this.setDrawerAmount(nextAmount);
  }

  /**
   * Fetch active session from API
   * GET /api/cashier-sessions/active/{cashier_id}
   */
  async fetchActiveSession(cashierId?: number): Promise<CashierSession | null> {
    const targetCashierId = cashierId || this.getCashierId();
    
    if (!targetCashierId) {
      console.error('❌ No cashier ID available');
      return null;
    }

    try {
      // FIXED: Correct endpoint path
      const url = `${this.apiUrl}/api/cashier-sessions/active/${targetCashierId}`;
      console.log('🔵 Fetching active session for cashier:', targetCashierId);
      console.log('🔵 URL:', url);

      const response = await firstValueFrom(this.http.get<any>(url));

      let session: CashierSession | null = null;

      if (response && response.data) {
        session = response.data;
      } else if (response && response.id) {
        session = response;
      }

      if (session) {
        // Save to state and storage
        this.activeSessionSubject.next(session);
        localStorage.setItem('cashier_session', JSON.stringify(session));
        this.initializeDrawerAmount(session);
        console.log('✅ Active session found:', session);

        // Fetch server-authoritative session summary to sync drawer amount with backend
        this.fetchSessionSummary(session.id).catch(err => {
          console.warn('⚠️ Could not fetch session summary on active session fetch:', err);
        });
      } else {
        console.log('ℹ️ No active session found for cashier:', targetCashierId);
        this.clearSession();
      }

      return session;
    } catch (error: any) {
      console.error('❌ Error fetching active session:', error);
      
      // If 404, no active session exists
      if (error.status === 404) {
        console.log('ℹ️ No active session (404)');
        this.clearSession();
        return null;
      }

      throw error;
    }
  }

  /**
   * Open a new cashier session
   * POST /api/cashier-sessions
   */
  async openSession(openingBalance: string): Promise<CashierSession> {
    const cashierId = this.getCashierId();
    const terminalId = this.getTerminalId();

    if (!cashierId || !terminalId) {
      throw new Error('Cashier ID or Terminal ID not found. Please log in again.');
    }

    this.isOpeningSessionSubject.next(true);

    try {
      const url = `${this.apiUrl}/api/cashier-sessions`;
      
      // Ensure opening_balance is a string with 2 decimal places
      const formattedBalance = String(parseFloat(openingBalance).toFixed(2));
      
      const datePart = new Date().toISOString().split('T')[0].replace(/-/g, '');
      const terminalCode = this.getTerminalCode();
      const hexSuffix = this.generateRandomHex6();
      const payload = {
        cashier_id: cashierId,
        pos_terminal_id: terminalId,
        opening_balance: formattedBalance, // Explicitly string "1000.00"
        session_number: `SES-${terminalCode}-${datePart}-${hexSuffix}`
      };

      console.log('🔵 Opening new cashier session with payload:', payload);
      console.log('🔵 opening_balance type:', typeof payload.opening_balance, 'value:', payload.opening_balance);

      const response = await firstValueFrom(this.http.post<any>(url, payload));

      let session: CashierSession;

      if (response && response.data) {
        session = response.data;
      } else if (response && response.id) {
        session = response;
      } else {
        throw new Error('Invalid response format from API');
      }

      // Save to state and storage
      if (session.opening_balance === undefined || session.opening_balance === null || isNaN(parseFloat(String(session.opening_balance)))) {
        session.opening_balance = formattedBalance;
      }

      this.activeSessionSubject.next(session);
      localStorage.setItem('cashier_session', JSON.stringify(session));
      this.setDrawerAmount(parseFloat(formattedBalance) || 0);

      // Silently fetch server summary to refresh session info
      if (session.id) {
        this.fetchSessionSummary(session.id).catch(() => {});
      }

      console.log('✅ Session opened successfully:', session);

      return session;
    } catch (error: any) {
      console.error('❌ Error opening session:', error);
      throw error;
    } finally {
      this.isOpeningSessionSubject.next(false);
    }
  }

  /**
   * Close the current session
   * PUT /api/cashier-sessions/{session_id}/close
   */
  async closeSession(
    sessionId: string,
    closingBalance: string,
    expectedBalance: string,
    variance: string,
    closingNote?: string
  ): Promise<void> {
    try {
      const url = `${this.apiUrl}/api/cashier-sessions/${sessionId}/close`;
      
      const decoded = localStorage.getItem('decoded');
      let closedBy = 1; // Default
      if (decoded) {
        try {
          const parsedDecoded = JSON.parse(decoded);
          closedBy = parseInt(parsedDecoded.user_id, 10) || 1;
        } catch (e) {
          console.error('Failed to parse decoded token:', e);
        }
      }

      const payload = {
        closed_by: closedBy,
        closing_balance: String(parseFloat(closingBalance).toFixed(2)),
        expected_balance: String(parseFloat(expectedBalance).toFixed(2)),
        variance: String(parseFloat(variance).toFixed(2)),
        closing_note: closingNote || ''
      };

      console.log('🔵 Closing session:', sessionId, 'with payload:', payload);

      await firstValueFrom(this.http.put<any>(url, payload));

      console.log('✅ Session closed successfully');

      // Clear session
      this.clearSession();
    } catch (error: any) {
      console.error('❌ Error closing session:', error);
      throw error;
    }
  }

  /**
   * Fetch session summary
   * GET /api/cashier-sessions/{session_id}/summary
   */
  async fetchSessionSummary(sessionId: string): Promise<any> {
    try {
      const url = `${this.apiUrl}/api/cashier-sessions/${sessionId}/summary`;
      
      console.log('🔵 Fetching session summary for session:', sessionId);

      const response = await firstValueFrom(this.http.get<any>(url));

      let summary: any;

      if (response && response.data) {
        summary = response.data;
      } else if (response && response.session_id) {
        summary = response;
      } else {
        summary = response;
      }

      console.log('✅ Session summary fetched:', summary);

      // Sync active session opening_balance if missing/null/NaN
      const currentActive = this.activeSessionSubject.getValue();
      if (currentActive && summary && summary.opening_balance !== undefined && summary.opening_balance !== null) {
        const parsedSummaryOpening = this.parseAmount(summary.opening_balance);
        if (parsedSummaryOpening !== null && (currentActive.opening_balance === undefined || currentActive.opening_balance === null || isNaN(parseFloat(String(currentActive.opening_balance))))) {
          currentActive.opening_balance = summary.opening_balance;
          this.activeSessionSubject.next({ ...currentActive });
          localStorage.setItem('cashier_session', JSON.stringify(currentActive));
        }
      }

      // Sync drawer amount with backend session summary expected balance
      const backendExpected = this.parseAmount(summary?.expected_balance);
      if (backendExpected !== null) {
        this.setDrawerAmount(backendExpected);
      } else if (summary) {
        const opening = this.parseAmount(summary.opening_balance) ?? 0;
        const cashSales = this.parseAmount(summary.cash_sales) ?? 0;
        const totalCashIn = this.parseAmount(summary.total_cash_in) ?? 0;
        const totalCashOut = this.parseAmount(summary.total_cash_out) ?? 0;
        this.setDrawerAmount(opening + cashSales + totalCashIn - totalCashOut);
      }

      return summary;
    } catch (error: any) {
      console.error('❌ Error fetching session summary:', error);
      throw error;
    }
  }

  /**
   * Clear session from state and storage
   */
  clearSession(): void {
    this.activeSessionSubject.next(null);
    localStorage.removeItem('cashier_session');
    this.clearDrawerAmount();
  }

  private initializeDrawerAmount(session: CashierSession): void {
    const storedDrawer = this.parseAmount(localStorage.getItem(this.drawerAmountStorageKey));
    if (storedDrawer !== null) {
      this.drawerAmountSubject.next(storedDrawer);
      return;
    }

    const expectedBalance = this.parseAmount(session.expected_balance);
    if (expectedBalance !== null) {
      this.setDrawerAmount(expectedBalance);
      return;
    }

    const openingBalance = this.parseAmount(session.opening_balance) ?? 0;
    this.setDrawerAmount(openingBalance);
  }

  private setDrawerAmount(amount: number): void {
    const safeAmount = Number.isFinite(amount) ? Math.max(0, amount) : 0;
    this.drawerAmountSubject.next(safeAmount);
    localStorage.setItem(this.drawerAmountStorageKey, safeAmount.toFixed(2));
  }

  private clearDrawerAmount(): void {
    this.drawerAmountSubject.next(0);
    localStorage.removeItem(this.drawerAmountStorageKey);
  }

  private parseAmount(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;

    if (typeof value === 'object' && value !== null) {
      const obj = value as any;
      if (obj.Valid === false || obj.valid === false) return null;
      if (obj.String !== undefined && obj.String !== null) {
        const parsed = parseFloat(String(obj.String).replace(/,/g, '').trim());
        return Number.isFinite(parsed) ? parsed : null;
      }
      if (obj.string !== undefined && obj.string !== null) {
        const parsed = parseFloat(String(obj.string).replace(/,/g, '').trim());
        return Number.isFinite(parsed) ? parsed : null;
      }
      if (obj.Float64 !== undefined && obj.Float64 !== null) {
        return Number.isFinite(obj.Float64) ? obj.Float64 : null;
      }
      if (obj.Int !== undefined && obj.Int !== null) {
        const exp = obj.Exp ?? 0;
        const parsed = parseFloat(String(obj.Int)) * Math.pow(10, exp);
        return Number.isFinite(parsed) ? parsed : null;
      }
    }

    const parsed = parseFloat(String(value).replace(/,/g, '').trim());
    return Number.isFinite(parsed) ? parsed : null;
  }

  /**
   * Fetch cashier session history for a store.
   * Calls GET /api/cashier-sessions/store/{storeId}.
   */
  async getStoreSessionHistory(storeId: number): Promise<any[]> {
    const url = `${this.apiUrl}/api/cashier-sessions/store/${storeId}`;
    try {
      const res = await firstValueFrom(this.http.get<any>(url));
      if (res && res.statusCode === 200 && Array.isArray(res.data)) {
        return res.data;
      } else if (Array.isArray(res)) {
        return res;
      } else if (res && Array.isArray(res.data)) {
        return res.data;
      }
      return [];
    } catch (err) {
      console.warn('⚠️ Failed to fetch store session history:', err);
      return [];
    }
  }

  /**
   * Fetch cashier session history for a single cashier.
   * Calls GET /api/cashier-sessions/closed/{cashierId}.
   */
  async getCashierSessionHistory(
    cashierId: number,
    startDate?: string,
    endDate?: string,
    status?: string
  ): Promise<any[]> {
    let url = `${this.apiUrl}/api/cashier-sessions/list/${cashierId}`;
    const params: string[] = [];
    if (startDate) {
      params.push(`start_date=${startDate}`);
    }
    if (endDate) {
      params.push(`end_date=${endDate}`);
    }
    if (status) {
      params.push(`status=${status}`);
    }
    if (params.length > 0) {
      url += `?${params.join('&')}`;
    }
    try {
      const res = await firstValueFrom(this.http.get<any>(url));
      if (res && res.statusCode === 200 && Array.isArray(res.data)) {
        return res.data;
      } else if (Array.isArray(res)) {
        return res;
      } else if (res && Array.isArray(res.data)) {
        return res.data;
      }
      return [];
    } catch (err) {
      console.warn('⚠️ Failed to fetch cashier session history:', err);
      return [];
    }
  }
}

