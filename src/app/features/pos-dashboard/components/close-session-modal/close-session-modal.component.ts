import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnInit, Output, OnChanges, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { CashierSession, CashierSessionService } from '../../../../core/services/cashier-session.service';
import { ToastrService } from 'ngx-toastr';
import { formatLocalDateTime, calculateDuration } from '../../../../core/utils/date-time.utils';
import { TranslateModule } from '@ngx-translate/core';
import { NavPermissionService } from '../../../../core/services/nav-permission.service';

interface SessionSummary {
  session_id?: number;
  id?: number;
  session_number: string;
  cashier_name?: string;
  user_name?: string;
  terminal_name?: string;
  pos_terminal_name?: string;
  opening_time?: string; // API uses this
  opened_at?: string; // Alternative
  closing_time?: string; // API uses this
  closed_at?: string; // Alternative
  opening_balance: number | string;
  closing_balance: number | string;
  expected_balance: number | string;
  variance: number | string;
  transaction_count?: number;
  total_sales?: number | string;
  total_transactions?: number;
  cash_sales?: number | string;
  card_sales?: number | string;
  other_sales?: number | string;
  total_cash_in?: number | string;
  total_cash_out?: number | string;
  closing_note?: string;
}

@Component({
  selector: 'app-close-session-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  template: `
    <div 
      *ngIf="isVisible" 
      class="fixed inset-0 z-50 flex items-center justify-center p-4"
      style="background-color: rgba(0, 0, 0, 0.1);"
      (click)="onBackdropClick($event)"
    >
      <div 
        class="bg-white rounded-lg shadow-xl max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto"
        (click)="$event.stopPropagation()"
      >
        <!-- Step 1: Close Session Form -->
        <div *ngIf="!showSummary" class="p-6">
          <!-- Header -->
          <div class="flex items-center justify-between mb-4">
            <h2 class="text-2xl font-bold text-gray-800">
              <i class="fas fa-sign-out-alt text-red-600 mr-2"></i>
              {{ 'POS.CLOSE_SESSION.TITLE' | translate }}
            </h2>
            <button 
              (click)="onCancel()"
              class="text-gray-400 hover:text-gray-600"
            >
              <i class="fas fa-times text-2xl"></i>
            </button>
          </div>

          <!-- Warning Alert -->
          <div class="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg">
            <p class="text-sm text-amber-700">
              <i class="fas fa-exclamation-triangle mr-2"></i>
              {{ 'POS.CLOSE_SESSION.WARNING' | translate }}
            </p>
          </div>

          <!-- Session Info -->
          <div class="mb-4 space-y-2 bg-gray-50 p-4 rounded-lg">
            <div class="flex justify-between text-sm">
              <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.SESSION_NUMBER' | translate }}</span>
              <span class="font-semibold text-gray-800">{{ sessionNumber || ('POS.SESSION_MODAL.NA' | translate) }}</span>
            </div>
            <div class="flex justify-between text-sm">
              <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.CASHIER' | translate }}</span>
              <span class="font-semibold text-gray-800">{{ cashierName || ('POS.SESSION_MODAL.NA' | translate) }}</span>
            </div>
            <div class="flex justify-between text-sm">
              <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.TERMINAL' | translate }}</span>
              <span class="font-semibold text-gray-800">{{ terminalName || ('POS.SESSION_MODAL.NA' | translate) }}</span>
            </div>
            <div class="flex justify-between text-sm">
              <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.OPENING_BALANCE' | translate }}</span>
              <span class="font-semibold text-green-600">SAR {{ formatBalance(openingBalance) }}</span>
            </div>
            <div class="flex justify-between text-sm">
              <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.DURATION' | translate }}</span>
              <span class="font-semibold text-gray-800">{{ sessionDuration || ('POS.SESSION_MODAL.NA' | translate) }}</span>
            </div>
          </div>

          <!-- Closing Balance Input -->
          <div class="mb-4">
            <label for="closingBalance" class="block text-sm font-medium text-gray-700 mb-2">
              {{ 'POS.CLOSE_SESSION.CLOSING_BALANCE_LABEL' | translate }} <span class="text-red-500">*</span>
            </label>
            <input
              id="closingBalance"
              type="number"
              step="0.01"
              min="0"
              [(ngModel)]="closeData.closing_balance"
              [disabled]="isLoading"
              class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-lg"
              [placeholder]="'POS.CLOSE_SESSION.CLOSING_BALANCE_PLACEHOLDER' | translate"
              (keyup.enter)="onCloseSession()"
            />
          </div>

          <!-- Expected Balance (Auto-calculated if available) -->
          <div class="mb-4">
            <label for="expectedBalance" class="block text-sm font-medium text-gray-700 mb-2">
              {{ 'POS.CLOSE_SESSION.EXPECTED_BALANCE_LABEL' | translate }}
            </label>
            <input
              id="expectedBalance"
              type="number"
              step="0.01"
              [value]="closeData.expected_balance || '0.00'"
              readonly
              class="w-full px-4 py-3 border border-gray-300 rounded-lg bg-gray-50 text-gray-700 cursor-not-allowed"
            />
            <p class="mt-1 text-xs text-gray-500">
              {{ getExpectedBalanceHint() }}
            </p>
          </div>

          <!-- Variance Display -->
          <div 
            *ngIf="closeData.closing_balance && closeData.expected_balance"
            class="mb-4 p-3 rounded-lg"
            [ngClass]="{
              'bg-green-50 border border-green-200': getVariance() === 0,
              'bg-amber-50 border border-amber-200': getVariance() !== 0
            }"
          >
            <div class="flex justify-between items-center">
              <span class="text-sm font-medium">{{ 'POS.CLOSE_SESSION.VARIANCE' | translate }}</span>
              <span 
                class="text-lg font-bold"
                [ngClass]="{
                  'text-green-600': getVariance() === 0,
                  'text-amber-600': getVariance() > 0,
                  'text-red-600': getVariance() < 0
                }"
              >
                {{ getVariance() >= 0 ? '+' : '' }}SAR {{ getVariance().toFixed(2) }}
              </span>
            </div>
            <p class="text-xs text-gray-600 mt-1">
              {{ getVariance() === 0 ? ('POS.CLOSE_SESSION.PERFECT_MATCH' | translate) : getVariance() > 0 ? ('POS.CLOSE_SESSION.OVERAGE' | translate) : ('POS.CLOSE_SESSION.SHORTAGE' | translate) }}
            </p>
          </div>

          <!-- Closing Note -->
          <div class="mb-6">
            <label for="closingNote" class="block text-sm font-medium text-gray-700 mb-2">
              {{ 'POS.CLOSE_SESSION.CLOSING_NOTES_LABEL' | translate }}
            </label>
            <textarea
              id="closingNote"
              rows="3"
              [(ngModel)]="closeData.closing_note"
              [disabled]="isLoading"
              class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
              [placeholder]="'POS.CLOSE_SESSION.CLOSING_NOTES_PLACEHOLDER' | translate"
            ></textarea>
          </div>

          <!-- Error Message -->
          <div *ngIf="errorMessage" class="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg">
            <p class="text-sm text-red-700">
              <i class="fas fa-exclamation-triangle me-2"></i>
              {{ errorMessage }}
            </p>
          </div>

          <!-- Actions -->
          <div class="flex gap-3">
            <button
              (click)="onCancel()"
              [disabled]="isLoading"
              class="flex-1 px-6 py-3 border border-gray-300 rounded-lg font-semibold hover:bg-gray-50 transition-colors"
            >
              {{ 'POS.CLOSE_SESSION.CANCEL' | translate }}
            </button>
            <button
              (click)="onCloseSession()"
              [disabled]="isLoading || !isFormValid()"
              [class.opacity-50]="isLoading || !isFormValid()"
              [class.cursor-not-allowed]="isLoading || !isFormValid()"
              class="flex-1 bg-red-600 text-white px-6 py-3 rounded-lg font-semibold hover:bg-red-700 transition-colors"
            >
              <span *ngIf="!isLoading">
                <i class="fas fa-sign-out-alt me-2"></i>
                {{ 'POS.CLOSE_SESSION.CLOSE_SESSION_BTN' | translate }}
              </span>
              <span *ngIf="isLoading">
                <i class="fas fa-spinner fa-spin me-2"></i>
                {{ 'POS.CLOSE_SESSION.CLOSING' | translate }}
              </span>
            </button>
          </div>
        </div>

        <!-- Step 2: Session Summary -->
        <div *ngIf="showSummary && summary" class="p-6">
          <!-- Header -->
          <div class="flex items-center justify-between mb-6">
            <h2 class="text-2xl font-bold text-gray-800">
              <i class="fas fa-check-circle text-green-600 me-2"></i>
              {{ 'POS.CLOSE_SESSION.SUMMARY_TITLE' | translate }}
            </h2>
          </div>

          <!-- Success Message -->
          <div class="mb-6 p-4 bg-green-50 border border-green-200 rounded-lg">
            <p class="text-green-700 font-semibold">
              <i class="fas fa-check-circle me-2"></i>
              {{ 'POS.CLOSE_SESSION.SUCCESS_MSG' | translate }}
            </p>
          </div>

          <!-- Session Summary details (Gated by canAccessSessionHistory) -->
          <div *ngIf="canAccessSessionHistory" class="space-y-4 mb-6">
            <!-- Session Info -->
            <div class="bg-gray-50 p-4 rounded-lg">
              <h3 class="font-semibold text-gray-700 mb-3 flex items-center">
                <i class="fas fa-info-circle me-2 text-primary"></i>
                {{ 'POS.CLOSE_SESSION.SESSION_INFO' | translate }}
              </h3>
              <div class="space-y-2 text-sm">
                <div class="flex justify-between">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.SESSION_NUMBER' | translate }}</span>
                  <span class="font-semibold">{{ summary.session_number }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.CASHIER' | translate }}</span>
                  <span class="font-semibold">{{ summary.cashier_name || summary.user_name || cashierName || ('POS.SESSION_MODAL.NA' | translate) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.TERMINAL' | translate }}</span>
                  <span class="font-semibold">{{ summary.terminal_name || summary.pos_terminal_name || terminalName || ('POS.SESSION_MODAL.NA' | translate) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.OPENED' | translate }}</span>
                  <span class="font-semibold">{{ formatDateTime(summary.opening_time) || formatDateTime(summary.opened_at) || ('POS.SESSION_MODAL.NA' | translate) }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.CLOSED' | translate }}</span>
                  <span class="font-semibold">{{ formatDateTime(summary.closing_time) || formatDateTime(summary.closed_at) || ('POS.SESSION_MODAL.NA' | translate) }}</span>
                </div>
              </div>
            </div>

            <!-- Financial Summary -->
            <div class="bg-gray-50 p-4 rounded-lg">
              <h3 class="font-semibold text-gray-700 mb-3 flex items-center">
                <i class="fas fa-dollar-sign me-2 text-green-600"></i>
                {{ 'POS.CLOSE_SESSION.FINANCIAL_SUMMARY' | translate }}
              </h3>
              <div class="space-y-2 text-sm">
                <div class="flex justify-between">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.OPENING_BALANCE' | translate }}</span>
                  <span class="font-semibold text-green-600">SAR {{ summary.opening_balance }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.TOTAL_SALES' | translate }}</span>
                  <span class="font-semibold text-blue-600">SAR {{ summary.total_sales || '0.00' }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.EXPECTED_BALANCE' | translate }}</span>
                  <span class="font-semibold">SAR {{ summary.expected_balance }}</span>
                </div>
                <div class="flex justify-between border-t pt-2">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.ACTUAL_CLOSING' | translate }}</span>
                  <span class="font-semibold text-green-600">SAR {{ summary.closing_balance }}</span>
                </div>
                <div 
                  class="flex justify-between font-bold text-lg pt-2 border-t"
                  [ngClass]="getVarianceClass(summary.variance)"
                >
                  <span>{{ 'POS.CLOSE_SESSION.VARIANCE' | translate }}</span>
                  <span>
                    {{ getVarianceSign(summary.variance) }}SAR {{ formatValue(summary.variance) }}
                  </span>
                </div>
              </div>
            </div>

            <!-- Sales Breakdown -->
            <div class="bg-gray-50 p-4 rounded-lg">
              <h3 class="font-semibold text-gray-700 mb-3 flex items-center">
                <i class="fas fa-chart-bar me-2 text-blue-600"></i>
                {{ 'POS.CLOSE_SESSION.SALES_BREAKDOWN' | translate }}
              </h3>
              <div class="space-y-2 text-sm">
                <div class="flex justify-between">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.TOTAL_TRANSACTIONS' | translate }}</span>
                  <span class="font-semibold">{{ summary.total_transactions || 0 }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.CASH_SALES' | translate }}</span>
                  <span class="font-semibold">SAR {{ summary.cash_sales || '0.00' }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.CARD_SALES' | translate }}</span>
                  <span class="font-semibold">SAR {{ summary.card_sales || '0.00' }}</span>
                </div>
                <div class="flex justify-between">
                  <span class="text-gray-600">{{ 'POS.CLOSE_SESSION.OTHER_SALES' | translate }}</span>
                  <span class="font-semibold">SAR {{ summary.other_sales || '0.00' }}</span>
                </div>
              </div>
            </div>

            <!-- Closing Note -->
            <div *ngIf="summary.closing_note" class="bg-amber-50 p-4 rounded-lg border border-amber-200">
              <h3 class="font-semibold text-gray-700 mb-2 flex items-center">
                <i class="fas fa-sticky-note me-2 text-amber-600"></i>
                {{ 'POS.CLOSE_SESSION.CLOSING_NOTE' | translate }}
              </h3>
              <p class="text-sm text-gray-700">{{ summary.closing_note }}</p>
            </div>
          </div>

          <!-- Fallback when session history (summary) is restricted -->
          <div *ngIf="!canAccessSessionHistory" class="mb-6 p-6 bg-gray-50 border border-gray-200 rounded-lg text-center">
            <i class="fas fa-lock text-3xl text-gray-400 mb-3"></i>
            <p class="text-sm text-gray-600 font-semibold">{{ 'POS.DASHBOARD_HOME.SUMMARY_RESTRICTED' | translate }}</p>
          </div>

          <!-- Actions -->
          <div class="flex gap-3">
            <button
              (click)="onClose()"
              class="flex-1 bg-gray-100 text-gray-700 px-6 py-3 rounded-lg font-semibold hover:bg-gray-200 transition-colors border border-gray-300"
            >
              <i class="fas fa-times me-2"></i>
              {{ 'POS.CLOSE_SESSION.CLOSE_BTN' | translate }}
            </button>
            <button
              (click)="onPrintSummary()"
              class="flex-1 bg-primary text-white px-6 py-3 rounded-lg font-semibold hover:bg-primary-dark transition-colors flex items-center justify-center gap-2"
              style="white-space: nowrap;"
            >
              <i class="fas fa-print me-2"></i>
              {{ 'POS.CLOSE_SESSION.PRINT_SUMMARY' | translate }}
            </button>
            <button
              (click)="onLogout()"
              class="flex-1 bg-red-600 text-white px-6 py-3 rounded-lg font-semibold hover:bg-red-700 transition-colors"
            >
              <i class="fas fa-sign-out-alt me-2"></i>
              {{ 'POS.CLOSE_SESSION.LOGOUT' | translate }}
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: contents;
    }
  `]
})
export class CloseSessionModalComponent implements OnInit, OnChanges {
  @Input() isVisible: boolean = false;
  @Output() sessionClosed = new EventEmitter<SessionSummary | undefined>();
  @Output() startNewSession = new EventEmitter<void>();
  @Output() logout = new EventEmitter<void>();
  @Output() cancelled = new EventEmitter<void>();
  @Output() closed = new EventEmitter<void>(); // New: For closing modal without logout

  public canAccessSessionHistory: boolean = false;

  public closeData = {
    closing_balance: '',
    expected_balance: '',
    closing_note: '',
    variance: '0.00'
  };

  public isLoading: boolean = false;
  public errorMessage: string = '';
  public showSummary: boolean = false;
  public summary: SessionSummary | undefined;

  // Session info
  public sessionNumber: string = '';
  public openingBalance: string = '0.00';
  public sessionDuration: string = '';
  public cashierName: string = '';
  public terminalName: string = '';
  private expectedBalanceSource: 'session' | 'summary' | 'drawer' = 'session';

  constructor(
    private sessionService: CashierSessionService,
    private toasty: ToastrService,
    private navPermission: NavPermissionService,
    private http: HttpClient
  ) {}

  ngOnInit(): void {
    this.canAccessSessionHistory = this.navPermission.hasAccess('session_history');
    void this.loadSessionInfo();
  }

  ngOnChanges(changes: SimpleChanges): void {
    // Reload session info when modal becomes visible
    if (changes['isVisible'] && changes['isVisible'].currentValue === true) {
      console.log('🔵 Modal opened, reloading session info...');
      void this.loadSessionInfo();
    }
  }

  private async loadSessionInfo(): Promise<void> {
    // Force reload from localStorage to get fresh session data
    const sessionStr = localStorage.getItem('cashier_session');
    let session: CashierSession | null = null;
    
    if (sessionStr) {
      try {
        session = JSON.parse(sessionStr) as CashierSession;
        console.log('🔵 Loading session from localStorage:', session);
      } catch (e) {
        console.error('❌ Failed to parse session from localStorage:', e);
      }
    }
    
    // Fallback to service if localStorage is empty
    if (!session) {
      session = this.sessionService.getActiveSession();
      console.log('🔵 Loading session from service:', session);
    }
    
    if (session) {
      this.sessionNumber = session.session_number || '';
      
      // Handle both number and string, ensure proper formatting
      const balance = session.opening_balance;
      console.log('🔵 Raw opening_balance:', balance, 'Type:', typeof balance);
      
      if (typeof balance === 'number') {
        this.openingBalance = balance.toFixed(2);
      } else if (typeof balance === 'string') {
        const parsed = parseFloat(balance);
        this.openingBalance = isNaN(parsed) ? '0.00' : parsed.toFixed(2);
      } else {
        this.openingBalance = '0.00';
      }
      
      console.log('✅ Opening balance set to:', this.openingBalance);
      
      // Handle both opening_time and opened_at
      const openedTime = session.opening_time || session.opened_at;
      console.log('🔵 Opening time field:', openedTime);
      
      if (openedTime) {
        this.sessionDuration = this.calculateDuration(openedTime);
        console.log('✅ Duration calculated:', this.sessionDuration);
      } else {
        this.sessionDuration = 'N/A';
        console.warn('⚠️ No opening time found in session');
      }

      // Get cashier name from session or from decoded token (fallback)
      this.cashierName = session.cashier_name || '';
      if (!this.cashierName) {
        const decoded = localStorage.getItem('decoded');
        if (decoded) {
          try {
            const parsedDecoded = JSON.parse(decoded);
            this.cashierName = parsedDecoded.user_login || 'Unknown';
          } catch (e) {
            console.error('Failed to parse decoded token:', e);
            this.cashierName = 'Unknown';
          }
        }
      }

      // Get terminal name from session or terminal ID (fallback)
      this.terminalName = session.terminal_name || '';
      if (!this.terminalName) {
        const terminalId = this.sessionService.getTerminalId();
        this.terminalName = terminalId ? `Terminal ${terminalId}` : 'N/A';
      }

      console.log('✅ Cashier:', this.cashierName, 'Terminal:', this.terminalName);
      this.setExpectedBalance({ expected_balance: this.sessionService.getDrawerAmount() }, 'drawer');
      await this.refreshExpectedBalanceFromSummary(session.id);
    } else {
      console.warn('⚠️ No active session found');
      this.cashierName = 'Unknown';
      this.terminalName = 'N/A';
      this.sessionDuration = 'N/A';
      this.openingBalance = '0.00';
      this.closeData.expected_balance = '0.00';
    }
  }

  private calculateDuration(openedAt: string): string {
    return calculateDuration(openedAt);
  }

  getVariance(): number {
    const closing = parseFloat(this.closeData.closing_balance) || 0;
    const expected = parseFloat(this.closeData.expected_balance) || 0;
    return closing - expected;
  }

  isFormValid(): boolean {
    return !!(
      this.closeData.closing_balance &&
      parseFloat(this.closeData.closing_balance) >= 0
    );
  }

  async onCloseSession(): Promise<void> {
    if (!this.isFormValid()) {
      this.errorMessage = 'Please enter a valid closing balance';
      return;
    }

    const session = this.sessionService.getActiveSession();
    if (!session) {
      this.errorMessage = 'No active session found';
      return;
    }

    this.isLoading = true;
    this.errorMessage = '';

    try {
      const expectedBalance = this.getExpectedBalanceForSubmit();
      this.closeData.expected_balance = expectedBalance;

      // Calculate variance
      const variance = this.getVariance();
      
      // Close session with all data
      await this.sessionService.closeSession(
        session.id,
        this.closeData.closing_balance,
        expectedBalance,
        variance.toFixed(2),
        this.closeData.closing_note
      );

      console.log('✅ Session closed successfully');
      this.toasty.success('Session closed successfully');

      // Fetch session summary
      await this.fetchSessionSummary(session.id);

    } catch (error: any) {
      console.error('❌ Error closing session:', error);
      this.errorMessage = error.error?.message || error.message || 'Failed to close session';
      this.toasty.error('Failed to close session');
    } finally {
      this.isLoading = false;
    }
  }

  async fetchSessionSummary(sessionId: number): Promise<void> {
    try {
      this.summary = await this.sessionService.fetchSessionSummary(sessionId);
      console.log('✅ Session summary loaded:', this.summary);

    } catch (error: any) {
      console.error('❌ Error fetching session summary:', error);
      this.toasty.warning('Session closed but failed to load full summary');

      // Build a fallback summary from locally-known data so the screen renders
      this.summary = {
        session_number: this.sessionNumber || 'N/A',
        cashier_name: this.cashierName,
        terminal_name: this.terminalName,
        opening_balance: this.openingBalance,
        closing_balance: this.closeData.closing_balance || '0.00',
        expected_balance: this.closeData.expected_balance || '0.00',
        variance: this.getVariance().toFixed(2),
        closing_note: this.closeData.closing_note,
      };
    } finally {
      // Always show the summary screen — regardless of API success/failure
      this.showSummary = true;
      this.sessionClosed.emit(this.summary);
    }
  }

  async onPrintSummary(): Promise<void> {
    if (!this.summary) return;

    const s = this.summary;
    const cashier = this.cashierName || s.cashier_name || s.user_name || 'Cashier';
    const terminal = this.terminalName || s.terminal_name || s.pos_terminal_name || 'Terminal';
    const openedAt = this.formatDateTime(s.opening_time || s.opened_at);
    const closedAt = this.formatDateTime(s.closing_time || s.closed_at);
    const varianceSign = this.getVarianceSign(s.variance);

    // ── Build thermal printer payload matching receipt structure ──
    const decoded = (() => {
      try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
    })();
    const printerSettings = (() => {
      try { return JSON.parse(localStorage.getItem('printer_settings') ?? '{}'); } catch { return {}; }
    })();

    const orgId = parseInt(decoded?.organization_id ?? '1', 10);
    const printer = {
      mode: printerSettings?.mode ?? 'usb',
      printer_name: printerSettings?.printer_name ?? 'POS-Receipt',
    };

    const payload = {
      org_id: orgId,
      printer,
      receipt: {
        type: 'Z-REPORT',
        receipt_number: s.session_number || '',
        cashier: cashier,
        terminal: terminal,
        opening_balance: parseFloat(String(s.opening_balance)) || 0,
        total_sales: parseFloat(String(s.total_sales)) || 0,
        expected_balance: parseFloat(String(s.expected_balance)) || 0,
        closing_balance: parseFloat(String(s.closing_balance)) || 0,
        variance: parseFloat(String(s.variance)) || 0,
        total_transactions: s.transaction_count || s.total_transactions || 0,
        cash_sales: parseFloat(String(s.cash_sales)) || 0,
        card_sales: parseFloat(String(s.card_sales)) || 0,
        other_sales: parseFloat(String(s.other_sales)) || 0,
        opened_at: openedAt,
        closed_at: closedAt,
        closing_note: s.closing_note || '',
        currency: localStorage.getItem('currency_code') || decoded?.currency_code || '',
      },
    };

    console.log('🖨️ Sending session summary print payload to thermal printer:', payload);
    const url = 'http://localhost:8080/api/print/receipt';

    try {
      this.toasty.info('Sending summary report to thermal printer...');
      await firstValueFrom(this.http.post<any>(url, payload));
      this.toasty.success('Summary report printed successfully');
      console.log('✅ Print summary dispatched successfully to thermal printer');
    } catch (err: any) {
      console.warn('⚠️ Thermal print request failed, falling back to browser print:', err);
      this.toasty.warning('Thermal printer unreachable. Opening browser print preview...');
      this.fallbackBrowserPrint(s, cashier, terminal, openedAt, closedAt, varianceSign);
    }
  }

  private fallbackBrowserPrint(
    s: SessionSummary,
    cashier: string,
    terminal: string,
    openedAt: string,
    closedAt: string,
    varianceSign: string
  ): void {
    const printContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Session Summary - ${s.session_number || ''}</title>
          <style>
            @page { margin: 0; }
            body { font-family: 'Courier New', Courier, monospace; width: 300px; padding: 12px; margin: 0 auto; color: #000; background: #fff; }
            .text-center { text-align: center; }
            .text-right { text-align: right; }
            .font-bold { font-weight: bold; }
            .divider { border-top: 1px dashed #000; margin: 10px 0; }
            .row { display: flex; justify-content: space-between; margin: 5px 0; font-size: 13px; }
            h2 { margin: 5px 0; font-size: 16px; text-align: center; text-transform: uppercase; }
            h3 { margin: 10px 0 5px 0; font-size: 13px; border-bottom: 1px solid #000; padding-bottom: 2px; }
          </style>
        </head>
        <body>
          <h2>Z-REPORT SUMMARY</h2>
          <p class="text-center font-bold" style="font-size: 12px; margin: 2px 0;">${s.session_number || ''}</p>
          <div class="divider"></div>
          <div class="row"><span>Cashier:</span><span class="font-bold">${cashier}</span></div>
          <div class="row"><span>Terminal:</span><span>${terminal}</span></div>
          <div class="row"><span>Opened:</span><span>${openedAt}</span></div>
          <div class="row"><span>Closed:</span><span>${closedAt}</span></div>
          
          <div class="divider"></div>
          <h3>FINANCIAL SUMMARY</h3>
          <div class="row"><span>Opening Balance:</span><span>SAR ${s.opening_balance || '0.00'}</span></div>
          <div class="row"><span>Total Sales:</span><span>SAR ${s.total_sales || '0.00'}</span></div>
          <div class="row"><span>Expected Balance:</span><span>SAR ${s.expected_balance || '0.00'}</span></div>
          <div class="row"><span>Actual Closing:</span><span>SAR ${s.closing_balance || '0.00'}</span></div>
          <div class="row font-bold"><span>Variance:</span><span>${varianceSign}SAR ${this.formatValue(s.variance)}</span></div>

          <div class="divider"></div>
          <h3>SALES BREAKDOWN</h3>
          <div class="row"><span>Total Transactions:</span><span>${s.total_transactions || 0}</span></div>
          <div class="row"><span>Cash Sales:</span><span>SAR ${s.cash_sales || '0.00'}</span></div>
          <div class="row"><span>Card Sales:</span><span>SAR ${s.card_sales || '0.00'}</span></div>
          <div class="row"><span>Other Sales:</span><span>SAR ${s.other_sales || '0.00'}</span></div>

          ${s.closing_note ? `
            <div class="divider"></div>
            <h3>CLOSING NOTE</h3>
            <p style="font-size: 12px; margin: 4px 0;">${s.closing_note}</p>
          ` : ''}

          <div class="divider"></div>
          <p class="text-center" style="font-size: 11px; margin-top: 15px;">Printed on ${new Date().toLocaleString()}</p>
        </body>
      </html>
    `;

    const printWindow = window.open('', '_blank', 'width=400,height=600');
    if (printWindow) {
      printWindow.document.write(printContent);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        printWindow.print();
        printWindow.close();
      }, 250);
    } else {
      window.print();
    }
  }

  onStartNewSession(): void {
    this.showSummary = false;
    this.summary = undefined;
    this.isVisible = false;
    this.resetForm();
    this.startNewSession.emit();
  }

  onLogout(): void {
    this.showSummary = false;
    this.summary = undefined;
    this.isVisible = false;
    this.resetForm();
    this.logout.emit();
  }

  onClose(): void {
    this.showSummary = false;
    this.summary = undefined;
    this.isVisible = false;
    this.resetForm();
    this.closed.emit();
  }

  onCancel(): void {
    if (this.showSummary) {
      return; // Can't cancel from summary screen
    }
    this.cancelled.emit();
  }

  onBackdropClick(event: MouseEvent): void {
    if (this.showSummary) {
      return; // Can't close summary by clicking backdrop
    }
    this.cancelled.emit();
  }

  private resetForm(): void {
    this.closeData = {
      closing_balance: '',
      expected_balance: '',
      closing_note: '',
      variance: '0.00'
    };
    this.expectedBalanceSource = 'session';
    this.errorMessage = '';
  }

  getExpectedBalanceHint(): string {
    if (this.expectedBalanceSource === 'summary') {
      return 'Auto-calculated from live session totals.';
    }
    if (this.expectedBalanceSource === 'drawer') {
      return 'Auto-calculated from running drawer amount (opening cash + cash sales - change/cash out).';
    }

    return 'Auto-calculated from session data (Opening + Cash Sales + Cash In - Cash Out).';
  }

  formatDateTime(dateStr: string | undefined): string {
    return formatLocalDateTime(dateStr);
  }

  /**
   * Format variance value for display
   */
  formatValue(value: number | string | undefined): string {
    if (value === undefined || value === null) return '0.00';
    return String(value);
  }

  /**
   * Format balance for display (handles both number and string)
   */
  formatBalance(balance: number | string | undefined): string {
    if (!balance) return '0.00';
    const num = typeof balance === 'number' ? balance : parseFloat(balance);
    return isNaN(num) ? '0.00' : num.toFixed(2);
  }

  /**
   * Get CSS class for variance based on value
   */
  getVarianceClass(varianceValue: number | string | undefined): string {
    const v = Number(varianceValue || 0);
    if (v === 0) return 'text-green-600';
    if (v > 0) return 'text-amber-600';
    return 'text-red-600';
  }

  /**
   * Get sign for variance display
   */
  getVarianceSign(varianceValue: number | string | undefined): string {
    const v = Number(varianceValue || 0);
    return v >= 0 ? '+' : '';
  }

  private async refreshExpectedBalanceFromSummary(sessionId: number): Promise<void> {
    try {
      const summary = await this.sessionService.fetchSessionSummary(sessionId);
      if (summary) {
        const summaryOpening = this.parseAmount(summary.opening_balance);
        if (summaryOpening !== null) {
          this.openingBalance = summaryOpening.toFixed(2);
        }

        const explicitExpected = this.parseAmount(summary.expected_balance);
        if (explicitExpected !== null) {
          this.setExpectedBalance({ expected_balance: explicitExpected }, 'summary');
        }
      }
    } catch (error) {
      console.log('Live session summary not available. Using active session values for expected balance.');
    }
  }

  private setExpectedBalance(
    data: Partial<SessionSummary> | Partial<CashierSession>,
    source: 'session' | 'summary' | 'drawer'
  ): void {
    const expected = this.computeExpectedBalance(data);
    this.closeData.expected_balance = expected.toFixed(2);
    this.expectedBalanceSource = source;
  }

  private getExpectedBalanceForSubmit(): string {
    const expected = this.parseAmount(this.closeData.expected_balance);
    if (expected !== null) {
      return expected.toFixed(2);
    }

    const fallback =
      this.parseAmount(this.sessionService.getDrawerAmount()) ??
      this.parseAmount(this.openingBalance) ??
      0;
    return fallback.toFixed(2);
  }

  private computeExpectedBalance(data: Partial<SessionSummary> | Partial<CashierSession>): number {
    const explicitExpected = this.parseAmount(data.expected_balance);
    if (explicitExpected !== null) {
      return explicitExpected;
    }

    const opening = this.parseAmount(data.opening_balance) ?? 0;
    const cashSales = this.parseAmount((data as SessionSummary).cash_sales) ?? 0;
    const totalCashIn = this.parseAmount((data as SessionSummary).total_cash_in) ?? 0;
    const totalCashOut = this.parseAmount((data as SessionSummary).total_cash_out) ?? 0;

    return opening + cashSales + totalCashIn - totalCashOut;
  }

  private parseAmount(value: unknown): number | null {
    if (value === null || value === undefined) return null;

    const raw = String(value).replace(/,/g, '').trim();
    if (!raw) return null;

    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
}
