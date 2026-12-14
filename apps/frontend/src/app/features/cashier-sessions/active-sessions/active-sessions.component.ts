import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { ToastrService } from 'ngx-toastr';
import { firstValueFrom, Subscription, interval } from 'rxjs';
import { CashierSessionService, CashierSession } from '../../../core/services/cashier-session.service';
import { AuthService } from '../../../core/services/auth.service';
import { CashierSessionModalComponent } from '../../pos-dashboard/components/cashier-session-modal/cashier-session-modal.component';
import { CloseSessionModalComponent } from '../../pos-dashboard/components/close-session-modal/close-session-modal.component';
import { Store } from '@ngxs/store';
import { ClearCart } from '../../../core/store/cart/cart.actions';
import { CartUIService } from '../../../core/services/cart-ui.service';
import { formatLocalTime, calculateDuration } from '../../../core/utils/date-time.utils';
import { ReceiptPrinterService } from '../../../core/services/receipt-printer.service';
import { CurrencyService } from '../../../core/services/currency.service';

@Component({
  selector: 'app-active-sessions',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TranslateModule,
    CashierSessionModalComponent,
    CloseSessionModalComponent
  ],
  template: `
    <div class="min-h-screen bg-slate-50 p-6">
      <!-- Header -->
      <div class="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 class="text-3xl font-bold text-slate-800 tracking-tight flex items-center gap-3">
            <span class="p-2.5 bg-primary/10 text-primary rounded-xl">
              <i class="fas fa-cash-register"></i>
            </span>
            {{ 'POS.ACTIVE_SESSION.TITLE' | translate }}
          </h1>
          <p class="text-slate-500 mt-1.5 text-sm">
            {{ 'POS.ACTIVE_SESSION.DESCRIPTION' | translate }}
          </p>
        </div>

        <div class="flex items-center gap-3">
          <button 
            (click)="goBack()" 
            class="px-4 py-2.5 border border-slate-200 bg-white text-slate-700 rounded-xl font-semibold text-sm hover:bg-slate-50 transition-colors flex items-center gap-2"
          >
            <i class="fas fa-arrow-left"></i>
            {{ 'POS.ACTIVE_SESSION.BACK' | translate }}
          </button>

          <button 
            *ngIf="hasActiveSession"
            (click)="onCloseSessionAction()" 
            class="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-semibold text-sm transition-colors shadow-md hover:shadow-lg flex items-center gap-2"
          >
            <i class="fas fa-times-circle"></i>
            {{ 'POS.ACTIVE_SESSION.CLOSE_SHIFT' | translate }}
          </button>
        </div>
      </div>

      <!-- Loading State -->
      <div *ngIf="isLoading" class="flex flex-col items-center justify-center py-24">
        <i class="fas fa-spinner fa-spin text-5xl text-primary mb-4"></i>
        <p class="text-slate-500 font-medium">{{ 'POS.ACTIVE_SESSION.LOADING' | translate }}</p>
      </div>

      <div *ngIf="!isLoading">
        <!-- Active Session Content -->
        <div *ngIf="hasActiveSession && session" class="grid grid-cols-1 xl:grid-cols-3 gap-6">
          
          <!-- Shift Overview Card -->
          <div class="xl:col-span-2 space-y-6">
            <!-- Main details -->
            <div class="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 p-8 text-white shadow-xl">
              <div class="absolute right-0 top-0 -mt-6 -mr-6 h-36 w-36 rounded-full bg-white/5 blur-2xl"></div>
              
              <div class="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <span class="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-full text-xs font-semibold uppercase tracking-wider mb-4">
                    <span class="h-2 w-2 rounded-full bg-emerald-400 animate-ping"></span>
                    {{ 'POS.ACTIVE_SESSION.STATUS_OPEN' | translate }}
                  </span>
                  <h2 class="text-3xl font-extrabold tracking-tight mb-1">{{ session.session_number }}</h2>
                  <p class="text-slate-300 text-sm flex items-center gap-2">
                    <i class="fas fa-user-circle"></i>
                    {{ session.cashier_name || cashierName }} &bull; {{ session.terminal_name || ('POS.ACTIVE_SESSION.TERMINAL' | translate) }} {{ session.pos_terminal_id }}
                  </p>
                </div>

                <div class="text-right sm:text-right">
                  <p class="text-slate-400 text-xs uppercase font-bold tracking-wider mb-1">{{ 'POS.ACTIVE_SESSION.DURATION' | translate }}</p>
                  <p class="text-3xl font-black text-primary-light font-mono">{{ sessionDuration }}</p>
                </div>
              </div>

              <div class="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-6 border-t border-white/10 pt-6">
                <div>
                  <p class="text-slate-400 text-xs mb-1">{{ 'POS.ACTIVE_SESSION.STARTED_AT' | translate }}</p>
                  <p class="text-base font-semibold">{{ startTimeFormatted }}</p>
                </div>
                <div>
                  <p class="text-slate-400 text-xs mb-1">{{ 'POS.ACTIVE_SESSION.DRAWER_AMOUNT' | translate }}</p>
                  <p class="text-base font-semibold text-emerald-400">{{ currencyService.currency() }} {{ drawerAmount | number:'1.2-2' }}</p>
                </div>
                <div>
                  <p class="text-slate-400 text-xs mb-1">{{ 'POS.ACTIVE_SESSION.TOTAL_ORDERS' | translate }}</p>
                  <p class="text-base font-semibold text-sky-400">{{ summary?.transaction_count || 0 }}</p>
                </div>
              </div>
            </div>

            <!-- Financial Details Card -->
            <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
              <h3 class="text-lg font-bold text-slate-800 mb-6 flex items-center gap-2">
                <i class="fas fa-wallet text-slate-400"></i>
                {{ 'POS.ACTIVE_SESSION.FINANCIAL_RECONCILIATION' | translate }}
              </h3>

              <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
                <!-- Opening Cash -->
                <div class="p-5 bg-slate-50 rounded-xl border border-slate-100 flex flex-col justify-between">
                  <div>
                    <span class="text-slate-500 text-xs font-semibold uppercase tracking-wider block mb-1">
                      {{ 'POS.ACTIVE_SESSION.OPENING_CASH' | translate }}
                    </span>
                    <span class="text-slate-400 text-xs block mb-3">
                      {{ 'POS.ACTIVE_SESSION.OPENING_CASH_DESC' | translate }}
                    </span>
                  </div>
                  <span class="text-2xl font-bold text-slate-700">
                    SAR {{ (session.opening_balance | number:'1.2-2') || '0.00' }}
                  </span>
                </div>

                <!-- Sales Revenue -->
                <div class="p-5 bg-sky-50/50 rounded-xl border border-sky-100 flex flex-col justify-between">
                  <div>
                    <span class="text-sky-700 text-xs font-semibold uppercase tracking-wider block mb-1">
                      {{ 'POS.ACTIVE_SESSION.SALES_REVENUE' | translate }}
                    </span>
                    <span class="text-sky-500/70 text-xs block mb-3">
                      {{ 'POS.ACTIVE_SESSION.SALES_REVENUE_DESC' | translate }}
                    </span>
                  </div>
                  <span class="text-2xl font-bold text-sky-700">
                    SAR {{ (summary?.total_sales | number:'1.2-2') || '0.00' }}
                  </span>
                </div>

                <!-- Expected Drawer -->
                <div class="p-5 bg-emerald-50/50 rounded-xl border border-emerald-100 flex flex-col justify-between">
                  <div>
                    <span class="text-emerald-700 text-xs font-semibold uppercase tracking-wider block mb-1">
                      {{ 'POS.ACTIVE_SESSION.EXPECTED_DRAWER' | translate }}
                    </span>
                    <span class="text-emerald-500/70 text-xs block mb-3">
                      {{ 'POS.ACTIVE_SESSION.EXPECTED_DRAWER_DESC' | translate }}
                    </span>
                  </div>
                  <span class="text-2xl font-bold text-emerald-700">
                    {{ currencyService.currency() }} {{ expectedDrawerBalance | number:'1.2-2' }}
                  </span>
                </div>
              </div>

              <!-- Discounts Given banner -->
              <div *ngIf="summary?.total_discounts_given > 0" class="mt-6 flex items-center justify-between p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-800">
                <div class="flex items-center gap-3">
                  <i class="fas fa-percentage text-xl text-amber-500"></i>
                  <div>
                    <p class="text-sm font-semibold">{{ 'POS.ACTIVE_SESSION.DISCOUNTS_GIVEN' | translate }}</p>
                    <p class="text-xs text-amber-600">{{ 'POS.ACTIVE_SESSION.DISCOUNTS_GIVEN_DESC' | translate }}</p>
                  </div>
                </div>
                <span class="text-base font-bold">- SAR {{ summary.total_discounts_given | number:'1.2-2' }}</span>
              </div>
            </div>
          </div>

          <!-- Quick Actions & Session Controls -->
          <div class="space-y-6">
            <!-- Session Controls Card -->
            <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
              <h3 class="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
                <i class="fas fa-sliders-h text-slate-400"></i>
                {{ 'POS.ACTIVE_SESSION.CONTROLS' | translate }}
              </h3>
              <p class="text-slate-500 text-xs mb-6">
                {{ 'POS.ACTIVE_SESSION.CONTROLS_DESC' | translate }}
              </p>

              <div class="space-y-3">
                <button
                  (click)="onCloseSessionAction()"
                  class="w-full bg-rose-600 hover:bg-rose-700 text-white font-semibold py-3 px-4 rounded-xl transition-colors shadow-sm flex items-center justify-center gap-2"
                >
                  <i class="fas fa-times-circle"></i>
                  {{ 'POS.ACTIVE_SESSION.CLOSE_SHIFT' | translate }}
                </button>

                <button
                  (click)="printSummaryReport()"
                  [disabled]="isPrinting"
                  class="w-full border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold py-3 px-4 rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <i class="fas" [class.fa-print]="!isPrinting" [class.fa-spinner]="isPrinting" [class.animate-spin]="isPrinting"></i>
                  <span>{{ isPrinting ? 'Printing...' : ('POS.ACTIVE_SESSION.PRINT_X_REPORT' | translate) }}</span>
                </button>

                <button
                  (click)="goBack()"
                  class="w-full border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold py-3 px-4 rounded-xl transition-colors flex items-center justify-center gap-2"
                >
                  <i class="fas fa-shopping-basket"></i>
                  {{ 'POS.ACTIVE_SESSION.CONTINUE_SELLING' | translate }}
                </button>
              </div>
            </div>

            <!-- Security Log info -->
            <div class="bg-slate-100 rounded-2xl p-5 border border-slate-200 text-slate-600">
              <div class="flex items-start gap-3">
                <i class="fas fa-shield-alt text-lg text-slate-400 mt-0.5"></i>
                <div>
                  <h4 class="text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                    {{ 'POS.ACTIVE_SESSION.AUDITING' | translate }}
                  </h4>
                  <p class="text-xs text-slate-500">
                    {{ 'POS.ACTIVE_SESSION.AUDITING_DESC' | translate }}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Closed / Empty State (No Active Session) -->
        <div *ngIf="!hasActiveSession" class="max-w-2xl mx-auto mt-12 bg-white border border-slate-200 shadow-lg rounded-2xl p-8 text-center">
          <div class="w-20 h-20 bg-slate-100 text-slate-400 rounded-full flex items-center justify-center mx-auto mb-6 text-3xl">
            <i class="fas fa-lock"></i>
          </div>
          <h2 class="text-2xl font-extrabold text-slate-800 mb-2">
            {{ 'POS.ACTIVE_SESSION.CLOSED_TITLE' | translate }}
          </h2>
          <p class="text-slate-500 text-sm max-w-md mx-auto mb-8">
            {{ 'POS.ACTIVE_SESSION.CLOSED_DESC' | translate }}
          </p>

          <div class="flex flex-col sm:flex-row gap-3 justify-center">
            <button
              (click)="onOpenSessionAction()"
              class="px-6 py-3 bg-primary hover:bg-primary-dark text-white rounded-xl font-semibold text-sm transition-colors shadow-md hover:shadow-lg flex items-center justify-center gap-2"
            >
              <i class="fas fa-play-circle"></i>
              {{ 'POS.ACTIVE_SESSION.OPEN_NEW_SHIFT' | translate }}
            </button>
            
            <button
              (click)="goBack()"
              class="px-6 py-3 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
            >
              <i class="fas fa-arrow-left"></i>
              {{ 'POS.ACTIVE_SESSION.RETURN_DASHBOARD' | translate }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Modals -->
    <app-cashier-session-modal
      *ngIf="showSessionModal"
      [isVisible]="showSessionModal"
      [allowCancel]="true"
      (sessionStarted)="onSessionStarted()"
      (cancelled)="showSessionModal = false"
    >
    </app-cashier-session-modal>

    <app-close-session-modal
      [isVisible]="showCloseSessionModal"
      (sessionClosed)="onSessionClosed()"
      (cancelled)="showCloseSessionModal = false"
      (closed)="showCloseSessionModal = false"
    >
    </app-close-session-modal>
  `,
  styles: [`
    :host {
      display: block;
    }
  `]
})
export class ActiveSessionsComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  public session: CashierSession | null = null;
  public hasActiveSession = false;
  public isLoading = true;
  
  public cashierName = 'Cashier';
  public sessionDuration = '0h 0m';
  public startTimeFormatted = '';
  public drawerAmount = 0;
  public expectedDrawerBalance = 0;
  
  // Modals Visibility
  public showSessionModal = false;
  public showCloseSessionModal = false;
  
  // Session Summary statistics
  public summary: any = null;

  private durationSub: Subscription | null = null;
  private drawerSub: Subscription | null = null;

  constructor(
    private sessionService: CashierSessionService,
    private authService: AuthService,
    private router: Router,
    private store: Store,
    private cartUIService: CartUIService,
    private http: HttpClient,
    private toasty: ToastrService,
    private printerService: ReceiptPrinterService
  ) {}

  async ngOnInit(): Promise<void> {
    this.loadCashierName();
    await this.refreshSessionState();
  }

  ngOnDestroy(): void {
    this.stopDurationTimer();
    if (this.drawerSub) {
      this.drawerSub.unsubscribe();
    }
  }

  private loadCashierName(): void {
    const decoded = localStorage.getItem('decoded');
    if (decoded) {
      try {
        const parsed = JSON.parse(decoded);
        this.cashierName = parsed.name || parsed.user_login || 'Cashier';
      } catch (e) {
        console.error('Failed to parse decoded token:', e);
      }
    }
  }

  async refreshSessionState(): Promise<void> {
    this.isLoading = true;
    this.stopDurationTimer();

    try {
      // 1. Fetch active session from API/local state
      const activeSession = await this.sessionService.fetchActiveSession();
      
      if (activeSession && (activeSession.status === 'open' || activeSession.status === 'active')) {
        this.session = activeSession;
        this.hasActiveSession = true;
        
        // 2. Fetch session statistics/summary from backend
        this.summary = await this.sessionService.fetchSessionSummary(activeSession.id);
        
        // 3. Format start time
        const start = activeSession.opened_at || activeSession.opening_time;
        if (start) {
          this.startTimeFormatted = formatLocalTime(start);
          this.startDurationTimer(start);
        }

        // 4. Calculate expected balances
        const opening = this.parseNumeric(activeSession.opening_balance) || 0;
        const sales = this.parseNumeric(this.summary?.total_sales) || 0;
        this.expectedDrawerBalance = opening + sales;

        // 5. Track dynamic drawer amount
        if (this.drawerSub) this.drawerSub.unsubscribe();
        this.drawerSub = this.sessionService.drawerAmount$.subscribe(amt => {
          this.drawerAmount = amt;
        });

      } else {
        this.session = null;
        this.hasActiveSession = false;
        this.summary = null;
      }
    } catch (err) {
      console.error('Failed to refresh active session:', err);
    } finally {
      this.isLoading = false;
    }
  }

  // Timer helper to update uptime duration every 30 seconds
  private startDurationTimer(startTime: string): void {
    this.sessionDuration = calculateDuration(startTime);
    this.durationSub = interval(30000).subscribe(() => {
      this.sessionDuration = calculateDuration(startTime);
    });
  }

  private stopDurationTimer(): void {
    if (this.durationSub) {
      this.durationSub.unsubscribe();
      this.durationSub = null;
    }
  }

  private parseNumeric(value: any): number {
    if (value === null || value === undefined) return 0;
    const parsed = parseFloat(String(value).replace(/,/g, ''));
    return isNaN(parsed) ? 0 : parsed;
  }

  // Actions
  onOpenSessionAction(): void {
    this.showSessionModal = true;
  }

  onCloseSessionAction(): void {
    this.showCloseSessionModal = true;
  }

  async onSessionStarted(): Promise<void> {
    this.showSessionModal = false;
    await this.refreshSessionState();
  }

  async onSessionClosed(): Promise<void> {
    this.store.dispatch(new ClearCart());
    this.cartUIService.hideCart();
    await this.refreshSessionState();
  }

  public isPrinting: boolean = false;

  async printSummaryReport(): Promise<void> {
    if (this.isPrinting || !this.session) {
      if (!this.session) this.toasty.warning('No active session summary to print.');
      return;
    }
    this.isPrinting = true;

    try {
      const s = this.summary || this.session;
      const cashier = this.cashierName || s.cashier_name || 'Cashier';
      const terminal = s.terminal_name || localStorage.getItem('terminal_name') || 'Terminal';
      const openedAt = s.opening_time || s.opened_at || '';
      const closedAt = s.closing_time || s.closed_at || '';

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
          store_id: Number(localStorage.getItem('store_id') || 0),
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

      console.log('🖨️ Sending session summary print payload:', payload);
      await this.printerService.printReceipt(payload);
    } finally {
      this.isPrinting = false;
    }
  }

  goBack(): void {
    this.router.navigate(['/dashboard']);
  }
}
