import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnInit, Output, OnChanges, SimpleChanges, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { CashierSession, CashierSessionService } from '../../../../core/services/cashier-session.service';
import { PosTransactionService } from '../../../../core/services/pos-transaction.service';
import { StoreService } from '../../../../core/services/store.service';
import { ToastrService } from 'ngx-toastr';
import { formatLocalDateTime, calculateDuration } from '../../../../core/utils/date-time.utils';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { NavPermissionService } from '../../../../core/services/nav-permission.service';
import { ReceiptPrinterService } from '../../../../core/services/receipt-printer.service';
import { SupervisorAuthModalComponent } from '../../../../shared/supervisor-auth-modal/supervisor-auth-modal.component';
import { CurrencyService } from '../../../../core/services/currency.service';

interface SessionSummary {
  session_id?: string;
  id?: string;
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

export interface DenominationItem {
  value: number;
  type: 'note' | 'coin';
  label: string;
  count: number | null;
  total: number;
}

interface CardPaymentMethodSummary {
  method: string;
  paymentCount: number;
  received: number;
}

interface CardPaymentSummary {
  paymentCount: number;
  totalReceived: number;
  methods: CardPaymentMethodSummary[];
  otherPaymentCount: number;
  otherReceived: number;
}

@Component({
  selector: 'app-close-session-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, SupervisorAuthModalComponent],
  template: `
    <div 
      *ngIf="isVisible" 
      class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/40 backdrop-blur-xs"
      (click)="onBackdropClick($event)"
    >
      <div 
        class="bg-white rounded-xl shadow-2xl max-w-5xl lg:max-w-6xl w-full mx-auto max-h-[92vh] flex flex-col overflow-hidden border border-gray-100"
        (click)="$event.stopPropagation()"
      >
        <!-- Step 1: Close Session Form -->
        <ng-container *ngIf="!showSummary">
          <!-- Header (Fixed Top) -->
          <div class="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between shrink-0 bg-white">
            <h2 class="text-lg font-bold text-gray-800 flex items-center gap-2">
              <i class="fas fa-sign-out-alt text-red-600"></i>
              <span>{{ 'POS.CLOSE_SESSION.TITLE' | translate }}</span>
            </h2>
            <button 
              (click)="onCancel()"
              [disabled]="isLoading"
              class="text-gray-400 hover:text-gray-600 p-1 rounded-lg transition-colors"
            >
              <i class="fas fa-times text-lg"></i>
            </button>
          </div>

          <!-- Body (Scrollable Horizontal Layout) -->
          <div class="p-4 sm:p-5 overflow-y-auto flex-1">
            <div class="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
              
              <!-- Left Column: Session Info & Financial Summary Inputs (5 cols) -->
              <div class="md:col-span-5 space-y-3">
                <!-- Warning Alert -->
                <div class="p-2.5 bg-amber-50 border border-amber-200/80 rounded-lg text-xs text-amber-800 flex items-center gap-2">
                  <i class="fas fa-exclamation-triangle text-amber-600 shrink-0"></i>
                  <span>{{ 'POS.CLOSE_SESSION.WARNING' | translate }}</span>
                </div>

                <!-- Session Info Grid -->
                <div class="bg-gray-50 p-3 rounded-lg border border-gray-100 text-xs space-y-1.5">
                  <div class="grid grid-cols-2 gap-x-4 gap-y-1.5">
                    <div class="flex justify-between">
                      <span class="text-gray-500">{{ 'POS.CLOSE_SESSION.SESSION_NUMBER' | translate }}</span>
                      <span class="font-semibold text-gray-800 truncate max-w-[110px]">{{ sessionNumber || ('POS.SESSION_MODAL.NA' | translate) }}</span>
                    </div>
                    <div class="flex justify-between">
                      <span class="text-gray-500">{{ 'POS.CLOSE_SESSION.CASHIER' | translate }}</span>
                      <span class="font-semibold text-gray-800 truncate max-w-[100px]">{{ cashierName || ('POS.SESSION_MODAL.NA' | translate) }}</span>
                    </div>
                    <div class="flex justify-between">
                      <span class="text-gray-500">{{ 'POS.CLOSE_SESSION.TERMINAL' | translate }}</span>
                      <span class="font-semibold text-gray-800">{{ terminalName || ('POS.SESSION_MODAL.NA' | translate) }}</span>
                    </div>
                    <div class="flex justify-between">
                      <span class="text-gray-500">{{ 'POS.CLOSE_SESSION.DURATION' | translate }}</span>
                      <span class="font-semibold text-gray-800">{{ sessionDuration || ('POS.SESSION_MODAL.NA' | translate) }}</span>
                    </div>
                  </div>
                  <div class="flex justify-between pt-1 border-t border-gray-200/60 font-medium">
                    <span class="text-gray-500">{{ 'POS.CLOSE_SESSION.OPENING_BALANCE' | translate }}</span>
                    <span class="font-bold text-emerald-600">{{ currencyService.currency() }} {{ openingBalance }}</span>
                  </div>
                </div>

                <!-- Closing Balance Input -->
                <div>
                  <label for="closingBalance" class="block text-xs font-semibold text-gray-700 mb-1">
                    {{ 'POS.CLOSE_SESSION.CLOSING_BALANCE_LABEL' | translate }} ({{ currencyService.currency() }}) <span class="text-red-500">*</span>
                  </label>
                  <div class="relative">
                    <span class="absolute inset-y-0 left-0 pl-3 flex items-center text-xs font-bold text-gray-400 pointer-events-none">{{ currencyService.currency() }}</span>
                    <input
                      id="closingBalance"
                      type="number"
                      step="0.01"
                      min="0"
                      [(ngModel)]="closeData.closing_balance"
                      [disabled]="isLoading"
                      class="w-full pl-11 pr-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary text-sm font-semibold text-gray-800 placeholder:font-normal placeholder:text-gray-400"
                      [placeholder]="'POS.CLOSE_SESSION.CLOSING_BALANCE_PLACEHOLDER' | translate"
                      (keyup.enter)="onCloseSession()"
                    />
                  </div>
                </div>

                <!-- Expected Balance & Variance in 2 columns -->
                <div class="grid grid-cols-2 gap-2.5">
                  <div>
                    <label for="expectedBalance" class="block text-xs font-semibold text-gray-700 mb-1">
                      {{ 'POS.CLOSE_SESSION.EXPECTED_BALANCE_LABEL' | translate }} ({{ currencyService.currency() }})
                    </label>
                    <input
                      id="expectedBalance"
                      type="number"
                      step="0.01"
                      [value]="closeData.expected_balance || '0.00'"
                      readonly
                      class="w-full px-3 py-2 border border-gray-200 rounded-lg bg-gray-50 text-xs font-semibold text-gray-700 cursor-not-allowed"
                    />
                  </div>

                  <div *ngIf="closeData.closing_balance && closeData.expected_balance">
                    <label class="block text-xs font-semibold text-gray-700 mb-1">
                      {{ 'POS.CLOSE_SESSION.VARIANCE' | translate }}
                    </label>
                    <div 
                      class="px-2.5 py-2 rounded-lg border text-xs font-bold flex items-center justify-between gap-1.5 overflow-hidden"
                      [ngClass]="{
                        'bg-emerald-50 border-emerald-200 text-emerald-700': getVariance() === 0,
                        'bg-amber-50 border-amber-200 text-amber-700': getVariance() > 0,
                        'bg-rose-50 border-rose-200 text-rose-700': getVariance() < 0
                      }"
                    >
                      <span class="whitespace-nowrap font-extrabold">{{ getVariance() >= 0 ? '+' : '' }}{{ currencyService.currency() }} {{ getVariance().toFixed(2) }}</span>
                      <span class="text-[10px] font-semibold uppercase text-end shrink-0 whitespace-nowrap">{{ getVariance() === 0 ? ('POS.CLOSE_SESSION.PERFECT_MATCH' | translate) : getVariance() > 0 ? ('POS.CLOSE_SESSION.OVERAGE' | translate) : ('POS.CLOSE_SESSION.SHORTAGE' | translate) }}</span>
                    </div>
                  </div>
                </div>

                <!-- Read-only card tender breakdown. This never contributes to drawer cash. -->
                <div *ngIf="cardPaymentSummary" class="rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs space-y-1.5">
                  <div class="flex items-center justify-between gap-2 font-semibold text-blue-900">
                    <span><i class="fas fa-credit-card me-1.5"></i>{{ 'POS.CLOSE_SESSION.CARD_PAYMENTS' | translate }}</span>
                    <span>{{ cardPaymentSummary.paymentCount }} {{ 'POS.CLOSE_SESSION.PAYMENTS_COUNT' | translate }}</span>
                  </div>
                  <div class="flex justify-between border-t border-blue-100 pt-1.5 font-bold text-blue-900">
                    <span>{{ 'POS.CLOSE_SESSION.TOTAL_CARD_RECEIVED' | translate }}</span>
                    <span>{{ currencyService.currency() }} {{ formatCardAmount(cardPaymentSummary.totalReceived) }}</span>
                  </div>
                  <div *ngFor="let method of cardPaymentSummary.methods" class="flex justify-between gap-2 text-blue-800">
                    <span class="truncate">{{ method.method }} ({{ method.paymentCount }})</span>
                    <span class="shrink-0">{{ currencyService.currency() }} {{ formatCardAmount(method.received) }}</span>
                  </div>
                  <div *ngIf="cardPaymentSummary.otherPaymentCount > 0" class="flex justify-between gap-2 text-blue-800">
                    <span>{{ 'POS.CLOSE_SESSION.OTHER_CARD_METHODS' | translate }} ({{ cardPaymentSummary.otherPaymentCount }})</span>
                    <span class="shrink-0">{{ currencyService.currency() }} {{ formatCardAmount(cardPaymentSummary.otherReceived) }}</span>
                  </div>
                </div>

                <!-- Closing Note -->
                <div>
                  <label for="closingNote" class="block text-xs font-semibold text-gray-700 mb-1">
                    {{ 'POS.CLOSE_SESSION.CLOSING_NOTES_LABEL' | translate }}
                  </label>
                  <textarea
                    id="closingNote"
                    rows="2"
                    [(ngModel)]="closeData.closing_note"
                    [disabled]="isLoading"
                    class="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary"
                    [placeholder]="'POS.CLOSE_SESSION.CLOSING_NOTES_PLACEHOLDER' | translate"
                  ></textarea>
                </div>

                <!-- Supervisor Biometric / PIN Shift Close & Variance Approval -->
                <div>
                  <div *ngIf="!supervisorAuthorizedBy" class="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                    <div class="text-xs text-slate-600">
                      <i class="fas fa-fingerprint text-emerald-600 me-1.5"></i>
                      <span class="font-medium">Supervisor Shift / Variance Approval</span>
                    </div>
                    <button
                      type="button"
                      (click)="showSupervisorModal = true"
                      class="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
                    >
                      Verify Supervisor
                    </button>
                  </div>
                  <div *ngIf="supervisorAuthorizedBy" class="flex items-center justify-between p-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800">
                    <div class="flex items-center gap-1.5 font-semibold">
                      <i class="fas fa-check-circle text-emerald-600"></i>
                      <span>Approved by Supervisor: {{ supervisorAuthorizedBy }}</span>
                    </div>
                    <button type="button" (click)="clearSupervisorApproval()" class="text-emerald-700 hover:underline text-[11px]">Change</button>
                  </div>
                </div>

                <!-- Error Message -->
                <div *ngIf="errorMessage" class="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
                  <i class="fas fa-exclamation-triangle me-1"></i>
                  <span>{{ errorMessage }}</span>
                </div>
              </div>

              <!-- Right Column: Currency Count Panel (7 cols) -->
              <div class="md:col-span-7">
                <div class="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col h-full shadow-sm">
                  
                  <!-- Panel Header -->
                  <div class="px-3 py-3" style="background: linear-gradient(135deg, #0F172B 0%, #0d3a36 60%, #009689 100%);">
                    <div class="flex items-center justify-between">
                      <div class="flex items-center gap-2">
                        <div class="w-7 h-7 rounded-lg bg-white/15 text-white flex items-center justify-center text-xs">
                          <i class="fas fa-coins"></i>
                        </div>
                        <span class="text-sm font-bold text-white">{{ 'POS.CLOSE_SESSION.CURRENCY_COUNT_TITLE' | translate }} ({{ currencyService.currency() }})</span>
                      </div>
                      <div class="flex items-center gap-3">
                        <button
                          type="button"
                          (click)="resetDenominations()"
                          [disabled]="isLoading || calculateDenominationsTotal() === 0"
                          class="text-[10px] font-bold px-3 py-1.5 rounded-md transition-all flex items-center gap-1.5 disabled:opacity-30"
                          style="background-color: #ffffff; color: #334155;"
                        >
                          <i class="fas fa-undo text-[9px]"></i>
                          <span>{{ 'POS.CLOSE_SESSION.RESET_COUNTS' | translate }}</span>
                        </button>
                        <div class="text-end">
                          <span class="text-[10px] text-white/70 uppercase tracking-wide font-semibold block leading-none mb-0.5">Counted Cash</span>
                          <span class="text-base font-black text-white">{{ currencyService.currency() }} {{ calculateDenominationsTotal().toFixed(2) }}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <!-- Main Body: denominations + keypad side-by-side -->
                  <div class="flex flex-1 min-h-0">

                    <!-- LEFT: Denomination chips (label on top, input below) -->
                    <div class="flex-1 p-2 border-r border-slate-100 overflow-auto">

                      <!-- Banknotes Section -->
                      <div class="mb-2">
                        <div class="flex items-center gap-1 mb-1">
                          <i class="fas fa-money-bill text-[8px] text-selectedobj"></i>
                          <span class="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Banknotes</span>
                        </div>
                        <div class="grid grid-cols-3 gap-1">
                          <div
                            *ngFor="let denom of denominations | slice:0:8"
                            class="flex flex-col items-center rounded-lg border pt-1 pb-1 px-1 transition-all cursor-pointer"
                            [ngClass]="activeDenom === denom
                              ? 'bg-teal-50 border-selectedobj ring-1 ring-selectedobj/30'
                              : 'bg-slate-50 border-slate-200 hover:border-selectedobj/50'"
                            (click)="selectDenom(denom)"
                          >
                            <span class="text-[9px] font-bold leading-tight mb-1" [ngClass]="activeDenom === denom ? 'text-selectedobj' : 'text-slate-500'">{{ denom.value }} {{ currencyService.currency() }}</span>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              [(ngModel)]="denom.count"
                              (ngModelChange)="onDenomChange(denom)"
                              (focus)="selectDenom(denom)"
                              (click)="$event.stopPropagation()"
                              placeholder="0"
                              class="w-full text-center text-xs font-black rounded border py-0.5 focus:outline-none transition-colors bg-white"
                              [ngClass]="activeDenom === denom ? 'border-selectedobj text-selectedobj focus:border-teal-600' : 'border-slate-200 text-slate-600 focus:border-selectedobj'"
                            />
                          </div>
                        </div>
                      </div>

                      <!-- Coins Section -->
                      <div>
                        <div class="flex items-center gap-1 mb-1">
                          <i class="fas fa-coins text-[8px] text-selectedobj"></i>
                          <span class="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Coins</span>
                        </div>
                        <div class="grid grid-cols-3 gap-1">
                          <div
                            *ngFor="let denom of denominations | slice:8"
                            class="flex flex-col items-center rounded-lg border pt-1 pb-1 px-1 transition-all cursor-pointer"
                            [ngClass]="activeDenom === denom
                              ? 'bg-teal-50 border-selectedobj ring-1 ring-selectedobj/30'
                              : 'bg-slate-50 border-slate-200 hover:border-selectedobj/50'"
                            (click)="selectDenom(denom)"
                          >
                            <span class="text-[9px] font-bold leading-tight mb-1" [ngClass]="activeDenom === denom ? 'text-selectedobj' : 'text-slate-500'">{{ denom.value }} {{ currencyService.currency() }}</span>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              [(ngModel)]="denom.count"
                              (ngModelChange)="onDenomChange(denom)"
                              (focus)="selectDenom(denom)"
                              (click)="$event.stopPropagation()"
                              placeholder="0"
                              class="w-full text-center text-xs font-black rounded border py-0.5 focus:outline-none transition-colors bg-white"
                              [ngClass]="activeDenom === denom ? 'border-selectedobj text-selectedobj focus:border-teal-600' : 'border-slate-200 text-slate-600 focus:border-selectedobj'"
                            />
                          </div>
                        </div>
                      </div>

                    </div>

                    <!-- RIGHT: Numpad -->
                    <div class="w-[200px] shrink-0 p-2 bg-slate-50 flex flex-col gap-1.5">

                      <!-- Active denom display -->
                      <div class="rounded-lg px-2 py-2 text-center" style="background: linear-gradient(135deg, #0F172B 0%, #0d3a36 100%);">
                        <div class="text-[9px] text-white/60 uppercase tracking-wide leading-none font-semibold">Editing</div>
                        <div class="text-xs font-black text-selectedobj truncate mt-0.5">{{ activeDenom ? (activeDenom.value + ' ' + currencyService.currency()) : 'Select a row' }}</div>
                        <div class="text-2xl font-black text-white leading-tight mt-0.5">{{ activeDenom?.count || 0 }}</div>
                        <div class="text-[10px] text-white/70 font-bold mt-0.5" *ngIf="activeDenom && (activeDenom.count || 0) > 0">
                          = {{ currencyService.currency() }} {{ activeDenom.total.toFixed(2) }}
                        </div>
                      </div>

                      <!-- Number keys 1–9 -->
                      <div class="grid grid-cols-3 gap-1 flex-1">
                        <button type="button" (click)="keypadPress('1')"
                          class="py-2.5 bg-white hover:bg-slate-100 active:scale-95 border border-slate-200 rounded-lg text-sm font-bold text-slate-800 transition-all shadow-sm">1</button>
                        <button type="button" (click)="keypadPress('2')"
                          class="py-2.5 bg-white hover:bg-slate-100 active:scale-95 border border-slate-200 rounded-lg text-sm font-bold text-slate-800 transition-all shadow-sm">2</button>
                        <button type="button" (click)="keypadPress('3')"
                          class="py-2.5 bg-white hover:bg-slate-100 active:scale-95 border border-slate-200 rounded-lg text-sm font-bold text-slate-800 transition-all shadow-sm">3</button>
                        <button type="button" (click)="keypadPress('4')"
                          class="py-2.5 bg-white hover:bg-slate-100 active:scale-95 border border-slate-200 rounded-lg text-sm font-bold text-slate-800 transition-all shadow-sm">4</button>
                        <button type="button" (click)="keypadPress('5')"
                          class="py-2.5 bg-white hover:bg-slate-100 active:scale-95 border border-slate-200 rounded-lg text-sm font-bold text-slate-800 transition-all shadow-sm">5</button>
                        <button type="button" (click)="keypadPress('6')"
                          class="py-2.5 bg-white hover:bg-slate-100 active:scale-95 border border-slate-200 rounded-lg text-sm font-bold text-slate-800 transition-all shadow-sm">6</button>
                        <button type="button" (click)="keypadPress('7')"
                          class="py-2.5 bg-white hover:bg-slate-100 active:scale-95 border border-slate-200 rounded-lg text-sm font-bold text-slate-800 transition-all shadow-sm">7</button>
                        <button type="button" (click)="keypadPress('8')"
                          class="py-2.5 bg-white hover:bg-slate-100 active:scale-95 border border-slate-200 rounded-lg text-sm font-bold text-slate-800 transition-all shadow-sm">8</button>
                        <button type="button" (click)="keypadPress('9')"
                          class="py-2.5 bg-white hover:bg-slate-100 active:scale-95 border border-slate-200 rounded-lg text-sm font-bold text-slate-800 transition-all shadow-sm">9</button>

                        <!-- CLR | 0 | ⌫ -->
                        <button type="button" (click)="keypadClear()"
                          class="py-2.5 bg-rose-500 hover:bg-rose-600 active:scale-95 text-white rounded-lg text-[10px] font-black transition-all shadow-sm">CLR</button>
                        <button type="button" (click)="keypadPress('0')"
                          class="py-2.5 bg-white hover:bg-slate-100 active:scale-95 border border-slate-200 rounded-lg text-sm font-bold text-slate-800 transition-all shadow-sm">0</button>
                        <button type="button" (click)="keypadBackspace()"
                          class="py-2.5 bg-slate-700 hover:bg-slate-800 active:scale-95 text-white rounded-lg text-xs font-bold transition-all shadow-sm"><i class="fas fa-backspace"></i></button>
                      </div>

                        <!-- Prev / Next -->
                        <div class="grid grid-cols-2 gap-1">
                          <button type="button" (click)="prevDenom()"
                            class="py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition-all">
                            <i class="fas fa-chevron-up text-[8px]"></i> Prev
                          </button>
                          <button type="button" (click)="nextDenom()"
                            class="py-1.5 bg-selectedobj hover:bg-teal-700 text-white rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition-all">
                            Next <i class="fas fa-chevron-down text-[8px]"></i>
                          </button>
                        </div>
                    </div>

                  </div>

                </div>
              </div>

            </div>
          </div>

          <!-- Footer Actions (Fixed Bottom) -->
          <div class="px-5 py-3 border-t border-gray-100 bg-gray-50/80 shrink-0 flex gap-2 sm:gap-3">
            <button
              (click)="onCancel()"
              [disabled]="isLoading"
              class="flex-1 px-4 py-2.5 border border-gray-300 rounded-lg text-xs sm:text-sm font-semibold text-gray-700 hover:bg-gray-100 transition-colors"
            >
              {{ 'POS.CLOSE_SESSION.CANCEL' | translate }}
            </button>
            <button
              (click)="onCloseSession()"
              [disabled]="isLoading || !isFormValid()"
              [class.opacity-50]="isLoading || !isFormValid()"
              [class.cursor-not-allowed]="isLoading || !isFormValid()"
              class="flex-1 bg-red-600 text-white px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold hover:bg-red-700 transition-colors flex items-center justify-center gap-1.5"
            >
              <span *ngIf="!isLoading" class="flex items-center gap-1.5">
                <i class="fas fa-sign-out-alt"></i>
                <span>{{ 'POS.CLOSE_SESSION.CLOSE_SESSION_BTN' | translate }}</span>
              </span>
              <span *ngIf="isLoading" class="flex items-center gap-1.5">
                <i class="fas fa-spinner fa-spin"></i>
                <span>{{ 'POS.CLOSE_SESSION.CLOSING' | translate }}</span>
              </span>
            </button>
          </div>
        </ng-container>

        <!-- Step 2: Session Summary -->
        <ng-container *ngIf="showSummary && summary">
          <!-- Header (Fixed Top) -->
          <div class="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between shrink-0 bg-white">
            <h2 class="text-lg font-bold text-gray-800 flex items-center gap-2">
              <i class="fas fa-check-circle text-emerald-600"></i>
              <span>{{ 'POS.CLOSE_SESSION.SUMMARY_TITLE' | translate }}</span>
            </h2>
            <button 
              (click)="onClose()"
              class="text-gray-400 hover:text-gray-600 p-1 rounded-lg transition-colors"
            >
              <i class="fas fa-times text-lg"></i>
            </button>
          </div>

          <!-- Body (Scrollable) -->
          <div class="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3.5">
            <!-- Success Message -->
            <div class="p-2.5 bg-emerald-50 border border-emerald-200/80 rounded-lg text-xs text-emerald-800 flex items-center gap-2 font-medium">
              <i class="fas fa-check-circle text-emerald-600"></i>
              <span>{{ 'POS.CLOSE_SESSION.SUCCESS_MSG' | translate }}</span>
            </div>

            <!-- Session Summary details (Gated by canAccessSessionHistory) -->
            <div *ngIf="canAccessSessionHistory" class="space-y-3.5">
              <!-- Session Info -->
              <div class="bg-gray-50 p-3.5 rounded-lg border border-gray-100 space-y-2">
                <h3 class="font-semibold text-gray-700 text-xs flex items-center gap-1.5">
                  <i class="fas fa-info-circle text-primary"></i>
                  <span>{{ 'POS.CLOSE_SESSION.SESSION_INFO' | translate }}</span>
                </h3>
                <div class="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div class="flex justify-between items-center py-0.5">
                    <span class="text-gray-500">{{ 'POS.CLOSE_SESSION.SESSION_NUMBER' | translate }}</span>
                    <span class="font-semibold text-gray-800 truncate max-w-[110px]">{{ summary.session_number }}</span>
                  </div>
                  <div class="flex justify-between items-center py-0.5">
                    <span class="text-gray-500">{{ 'POS.CLOSE_SESSION.CASHIER' | translate }}</span>
                    <span class="font-semibold text-gray-800 truncate max-w-[100px]">{{ summary.cashier_name || summary.user_name || cashierName || ('POS.SESSION_MODAL.NA' | translate) }}</span>
                  </div>
                  <div class="flex justify-between items-center py-0.5">
                    <span class="text-gray-500">{{ 'POS.CLOSE_SESSION.OPENED' | translate }}</span>
                    <span class="font-medium text-gray-800">{{ formatDateTime(summary.opening_time) || formatDateTime(summary.opened_at) || ('POS.SESSION_MODAL.NA' | translate) }}</span>
                  </div>
                  <div class="flex justify-between items-center py-0.5">
                    <span class="text-gray-500">{{ 'POS.CLOSE_SESSION.CLOSED' | translate }}</span>
                    <span class="font-medium text-gray-800">{{ formatDateTime(summary.closing_time) || formatDateTime(summary.closed_at) || ('POS.SESSION_MODAL.NA' | translate) }}</span>
                  </div>
                </div>
              </div>

              <!-- Financial Summary & Sales Breakdown in 2 Columns -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <!-- Financial Summary -->
                <div class="bg-gray-50 p-3.5 rounded-lg border border-gray-100 space-y-2">
                  <h3 class="font-semibold text-gray-700 text-xs flex items-center gap-1.5">
                    <i class="fas fa-dollar-sign text-emerald-600"></i>
                    <span>{{ 'POS.CLOSE_SESSION.FINANCIAL_SUMMARY' | translate }}</span>
                  </h3>
                  <div class="space-y-2 text-xs">
                    <div class="flex justify-between items-center py-0.5"><span class="text-gray-500">{{ 'POS.CLOSE_SESSION.OPENING_BALANCE' | translate }}</span><span class="font-semibold text-emerald-600">{{ currencyService.currency() }} {{ summary.opening_balance }}</span></div>
                    <div class="flex justify-between items-center py-0.5"><span class="text-gray-500">{{ 'POS.CLOSE_SESSION.TOTAL_SALES' | translate }}</span><span class="font-semibold text-blue-600">{{ currencyService.currency() }} {{ summary.total_sales || '0.00' }}</span></div>
                    <div class="flex justify-between items-center py-0.5"><span class="text-gray-500">{{ 'POS.CLOSE_SESSION.EXPECTED_BALANCE' | translate }}</span><span class="font-semibold text-gray-800">{{ currencyService.currency() }} {{ summary.expected_balance }}</span></div>
                    <div class="flex justify-between items-center py-0.5"><span class="text-gray-500">{{ 'POS.CLOSE_SESSION.ACTUAL_CLOSING' | translate }}</span><span class="font-semibold text-emerald-600">{{ currencyService.currency() }} {{ summary.closing_balance }}</span></div>
                    <div class="flex justify-between items-center font-bold pt-1.5 border-t border-gray-200" [ngClass]="getVarianceClass(summary.variance)">
                      <span>{{ 'POS.CLOSE_SESSION.VARIANCE' | translate }}</span>
                      <span>{{ getVarianceSign(summary.variance) }}{{ currencyService.currency() }} {{ formatValue(summary.variance) }}</span>
                    </div>
                  </div>
                </div>

                <!-- Sales Breakdown -->
                <div class="bg-gray-50 p-3.5 rounded-lg border border-gray-100 space-y-2">
                  <h3 class="font-semibold text-gray-700 text-xs flex items-center gap-1.5">
                    <i class="fas fa-chart-bar text-blue-600"></i>
                    <span>{{ 'POS.CLOSE_SESSION.SALES_BREAKDOWN' | translate }}</span>
                  </h3>
                  <div class="space-y-2 text-xs">
                    <div class="flex justify-between items-center py-0.5"><span class="text-gray-500">{{ 'POS.CLOSE_SESSION.TOTAL_TRANSACTIONS' | translate }}</span><span class="font-semibold text-gray-800">{{ summary.total_transactions || summary.transaction_count || 0 }}</span></div>
                    <div class="flex justify-between items-center py-0.5"><span class="text-gray-500">{{ 'POS.CLOSE_SESSION.CASH_SALES' | translate }}</span><span class="font-semibold text-gray-800">{{ currencyService.currency() }} {{ summary.cash_sales || '0.00' }}</span></div>
                    <div class="flex justify-between items-center py-0.5"><span class="text-gray-500">{{ 'POS.CLOSE_SESSION.CARD_SALES' | translate }}</span><span class="font-semibold text-gray-800">{{ currencyService.currency() }} {{ summary.card_sales || '0.00' }}</span></div>
                    <div *ngIf="cardPaymentSummary" class="mt-1 rounded-md border border-blue-100 bg-blue-50/70 p-2 space-y-1">
                      <div class="flex justify-between gap-2 font-semibold text-blue-900">
                        <span>{{ 'POS.CLOSE_SESSION.TOTAL_CARD_RECEIVED' | translate }} ({{ cardPaymentSummary.paymentCount }})</span>
                        <span>{{ currencyService.currency() }} {{ formatCardAmount(cardPaymentSummary.totalReceived) }}</span>
                      </div>
                      <div *ngFor="let method of cardPaymentSummary.methods" class="flex justify-between gap-2 text-blue-800">
                        <span class="truncate">{{ method.method }} ({{ method.paymentCount }})</span>
                        <span class="shrink-0">{{ currencyService.currency() }} {{ formatCardAmount(method.received) }}</span>
                      </div>
                      <div *ngIf="cardPaymentSummary.otherPaymentCount > 0" class="flex justify-between gap-2 text-blue-800">
                        <span>{{ 'POS.CLOSE_SESSION.OTHER_CARD_METHODS' | translate }} ({{ cardPaymentSummary.otherPaymentCount }})</span>
                        <span class="shrink-0">{{ currencyService.currency() }} {{ formatCardAmount(cardPaymentSummary.otherReceived) }}</span>
                      </div>
                    </div>
                    <div class="flex justify-between items-center py-0.5"><span class="text-gray-500">{{ 'POS.CLOSE_SESSION.OTHER_SALES' | translate }}</span><span class="font-semibold text-gray-800">{{ currencyService.currency() }} {{ summary.other_sales || '0.00' }}</span></div>
                  </div>
                </div>
              </div>

              <!-- Closing Note -->
              <div *ngIf="summary.closing_note" class="bg-amber-50/80 p-2.5 rounded-lg border border-amber-200 text-xs">
                <h3 class="font-semibold text-gray-700 mb-1 flex items-center gap-1.5">
                  <i class="fas fa-sticky-note text-amber-600"></i>
                  <span>{{ 'POS.CLOSE_SESSION.CLOSING_NOTE' | translate }}</span>
                </h3>
                <p class="text-gray-700">{{ summary.closing_note }}</p>
              </div>
            </div>

            <!-- Fallback when session history (summary) is restricted -->
            <div *ngIf="!canAccessSessionHistory" class="p-5 bg-gray-50 border border-gray-200 rounded-lg text-center">
              <i class="fas fa-lock text-2xl text-gray-400 mb-2"></i>
              <p class="text-xs text-gray-600 font-semibold">{{ 'POS.DASHBOARD_HOME.SUMMARY_RESTRICTED' | translate }}</p>
            </div>
          </div>

          <!-- Footer Actions (Fixed Bottom) -->
          <div class="px-5 py-3 border-t border-gray-100 bg-gray-50/80 shrink-0 flex gap-2 sm:gap-2.5">
            <button
              (click)="onClose()"
              class="flex-1 bg-gray-100 text-gray-700 px-3 py-2.5 rounded-lg text-xs sm:text-sm font-semibold hover:bg-gray-200 transition-colors border border-gray-300/70"
            >
              <i class="fas fa-times me-1"></i>
              <span>{{ 'POS.CLOSE_SESSION.CLOSE_BTN' | translate }}</span>
            </button>
            <button
              (click)="onPrintSummary()"
              [disabled]="isPrintingSummary"
              class="flex-1 text-white px-3 py-2.5 rounded-lg text-xs sm:text-sm font-semibold disabled:opacity-50 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap btn-pos-gradient"
            >
              <i class="fas" [class.fa-print]="!isPrintingSummary" [class.fa-spinner]="isPrintingSummary" [class.animate-spin]="isPrintingSummary"></i>
              <span>{{ isPrintingSummary ? 'Printing...' : ('POS.CLOSE_SESSION.PRINT_SUMMARY' | translate) }}</span>
            </button>
            <button
              (click)="onLogout()"
              class="flex-1 bg-red-600 text-white px-3 py-2.5 rounded-lg text-xs sm:text-sm font-semibold hover:bg-red-700 transition-colors flex items-center justify-center gap-1.5"
            >
              <i class="fas fa-sign-out-alt"></i>
              <span>{{ 'POS.CLOSE_SESSION.LOGOUT' | translate }}</span>
            </button>
          </div>
        </ng-container>
      </div>
    </div>

    <app-supervisor-auth-modal
      [isOpen]="showSupervisorModal"
      title="Supervisor Shift Close & Variance Approval"
      message="Scan supervisor fingerprint or enter PIN to approve closing reconciliation"
      permissionCode="pos:close_session"
      (authorized)="onSupervisorAuthorized($event)"
      (close)="showSupervisorModal = false"
    ></app-supervisor-auth-modal>
  `,
  styles: [`
    :host {
      display: contents;
    }
  `]
})
export class CloseSessionModalComponent implements OnInit, OnChanges {
  public readonly currencyService = inject(CurrencyService);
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
  public cardPaymentSummary: CardPaymentSummary | null = null;

  public showSupervisorModal: boolean = false;
  public supervisorId?: number;
  public supervisorAuthorizedBy: string = '';
  public supervisorAuthToken: string = '';

  // Session info
  public sessionNumber: string = '';
  public openingBalance: string = '0.00';
  public sessionDuration: string = '';
  public cashierName: string = '';
  public terminalName: string = '';
  private expectedBalanceSource: 'session' | 'summary' | 'drawer' = 'session';

  // Saudi Banknotes & Coins Denominations
  public denominations: DenominationItem[] = [
    { value: 1000, type: 'note', label: '1000 SAR', count: null, total: 0 },
    { value: 500,  type: 'note', label: '500 SAR',  count: null, total: 0 },
    { value: 200,  type: 'note', label: '200 SAR',  count: null, total: 0 },
    { value: 100,  type: 'note', label: '100 SAR',  count: null, total: 0 },
    { value: 50,   type: 'note', label: '50 SAR',   count: null, total: 0 },
    { value: 20,   type: 'note', label: '20 SAR',   count: null, total: 0 },
    { value: 10,   type: 'note', label: '10 SAR',   count: null, total: 0 },
    { value: 5,    type: 'note', label: '5 SAR',    count: null, total: 0 },
    { value: 2,    type: 'coin', label: '2 SAR',    count: null, total: 0 },
    { value: 1,    type: 'coin', label: '1 SAR',    count: null, total: 0 },
    { value: 0.5,  type: 'coin', label: '0.50 SAR', count: null, total: 0 },
    { value: 0.25, type: 'coin', label: '0.25 SAR', count: null, total: 0 }
  ];

  public autoSyncClosingBalance: boolean = true;
  public activeDenom: DenominationItem | null = null;

  public selectDenom(denom: DenominationItem): void {
    this.activeDenom = denom;
  }

  public keypadPress(digit: string): void {
    if (!this.activeDenom) {
      this.activeDenom = this.denominations[0];
    }
    const currentStr = (this.activeDenom.count !== null && this.activeDenom.count !== 0) ? String(this.activeDenom.count) : '';
    const newStr = currentStr + digit;
    if (newStr.length > 5) return;
    this.activeDenom.count = parseInt(newStr, 10) || 0;
    this.onDenomChange(this.activeDenom);
  }

  public keypadClear(): void {
    if (!this.activeDenom) return;
    this.activeDenom.count = null;
    this.onDenomChange(this.activeDenom);
  }

  public keypadBackspace(): void {
    if (!this.activeDenom) return;
    const str = this.activeDenom.count !== null ? String(this.activeDenom.count) : '';
    if (str.length <= 1) {
      this.activeDenom.count = null;
    } else {
      this.activeDenom.count = parseInt(str.slice(0, -1), 10) || null;
    }
    this.onDenomChange(this.activeDenom);
  }

  public prevDenom(): void {
    if (!this.activeDenom) {
      this.activeDenom = this.denominations[0];
      return;
    }
    const idx = this.denominations.indexOf(this.activeDenom);
    if (idx > 0) {
      this.activeDenom = this.denominations[idx - 1];
    }
  }

  public nextDenom(): void {
    if (!this.activeDenom) {
      this.activeDenom = this.denominations[0];
      return;
    }
    const idx = this.denominations.indexOf(this.activeDenom);
    if (idx < this.denominations.length - 1) {
      this.activeDenom = this.denominations[idx + 1];
    }
  }

  public onDenomChange(denom: DenominationItem): void {
    if (denom.count !== null && denom.count < 0) {
      denom.count = 0;
    }
    denom.total = (denom.count || 0) * denom.value;
    if (this.autoSyncClosingBalance) {
      this.syncClosingBalanceFromDenominations();
    }
  }

  public adjustDenomCount(denom: DenominationItem, delta: number): void {
    const current = denom.count || 0;
    const next = Math.max(0, current + delta);
    denom.count = next === 0 ? null : next;
    denom.total = (denom.count || 0) * denom.value;
    if (this.autoSyncClosingBalance) {
      this.syncClosingBalanceFromDenominations();
    }
  }

  public calculateDenominationsTotal(): number {
    return this.denominations.reduce((sum, d) => sum + ((d.count || 0) * d.value), 0);
  }

  public syncClosingBalanceFromDenominations(): void {
    const total = this.calculateDenominationsTotal();
    if (total > 0) {
      this.closeData.closing_balance = total.toFixed(2);
    }
  }

  public applyCountToClosingBalance(): void {
    const total = this.calculateDenominationsTotal();
    this.closeData.closing_balance = total.toFixed(2);
  }

  public resetDenominations(): void {
    this.denominations.forEach(d => {
      d.count = null;
      d.total = 0;
    });
    this.activeDenom = this.denominations[0];
  }

  public getDenominationMetadata(): any {
    const activeDenoms = this.denominations.filter(d => (d.count || 0) > 0);
    if (activeDenoms.length === 0) {
      return null;
    }
    
    return {
      currency: this.currencyService.code,
      counted_cash_total: parseFloat(this.calculateDenominationsTotal().toFixed(2)),
      cash_denominations: activeDenoms.reduce((acc, d) => {
        acc[String(d.value)] = d.count || 0;
        return acc;
      }, {} as Record<string, number>),
      denominations_breakdown: activeDenoms.map(d => ({
        denomination: d.value,
        type: d.type,
        label: d.label,
        count: d.count || 0,
        subtotal: parseFloat(((d.count || 0) * d.value).toFixed(2))
      }))
    };
  }

  constructor(
    private sessionService: CashierSessionService,
    private posTransactionService: PosTransactionService,
    private toasty: ToastrService,
    private navPermission: NavPermissionService,
    private http: HttpClient,
    private storeService: StoreService,
    private translate: TranslateService,
    private printerService: ReceiptPrinterService
  ) {}

  ngOnInit(): void {
    this.canAccessSessionHistory = this.navPermission.hasAccess('session_history');
    void this.loadSessionInfo();
  }

  ngOnChanges(changes: SimpleChanges): void {
    // Reload session info when modal becomes visible
    if (changes['isVisible'] && changes['isVisible'].currentValue === true) {
      console.log('🔵 Modal opened, reloading session info...');
      this.resetDenominations();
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
      this.cardPaymentSummary = null;
      await Promise.all([
        this.refreshExpectedBalanceFromSummary(session.id),
        this.refreshCardPaymentSummary(session.id)
      ]);
    } else {
      console.warn('⚠️ No active session found');
      this.cashierName = 'Unknown';
      this.terminalName = 'N/A';
      this.sessionDuration = 'N/A';
      this.openingBalance = '0.00';
      this.closeData.expected_balance = '0.00';
      this.cardPaymentSummary = null;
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
      
      // Preserve denomination metadata and attach a snapshot of the orders
      // belonging to this session before the session is closed.
      const metadata = await this.getCloseMetadata(session);
      
      // Close session with all data
      await this.sessionService.closeSession(
        session.id,
        this.closeData.closing_balance,
        expectedBalance,
        variance.toFixed(2),
        this.closeData.closing_note,
        metadata,
        this.supervisorId,
        this.supervisorAuthToken || undefined
      );

      console.log('✅ Session closed successfully');
      this.toasty.success(this.translate.instant('POS.TOAST.SESSION_CLOSED'));

      // Fetch session summary
      await this.fetchSessionSummary(session.id);

    } catch (error: any) {
      console.error('❌ Error closing session:', error);
      this.errorMessage = error.error?.message || error.message || this.translate.instant('POS.TOAST.FAIL_CLOSE_SESSION');
      this.toasty.error(this.translate.instant('POS.TOAST.FAIL_CLOSE_SESSION'));
    } finally {
      this.isLoading = false;
    }
  }

  private async getCloseMetadata(session: CashierSession): Promise<Record<string, any>> {
    const metadata: Record<string, any> = { ...(this.getDenominationMetadata() || {}) };
    try {
      const cashierId = Number(session.cashier_id) || this.sessionService.getCashierId() || 0;
      const pageSize = 50;
      const transactions: any[] = [];
      let page = 1;
      while (page <= 1000) {
        const result = await this.posTransactionService.getTransactionsByCashierSessionPage(
          cashierId,
          page,
          pageSize,
          session.id
        );
        transactions.push(...result.transactions);
        if (!result.hasNext && result.transactions.length < pageSize) break;
        if (result.total !== undefined && transactions.length >= result.total) break;
        if (result.transactions.length === 0) break;
        page++;
      }

      const orders = await Promise.all(transactions.map(async transaction => {
        const payments = Array.isArray(transaction.payments) && transaction.payments.length
          ? transaction.payments
          : await this.posTransactionService.getTransactionPayments(transaction.id);
        const paymentMethods = [...new Set((payments || [])
          .map((payment: any) => String(payment.payment_method || '').trim())
          .filter(Boolean))];
        if (paymentMethods.length === 0 && transaction.payment_method) {
          paymentMethods.push(String(transaction.payment_method));
        }
        return {
          order_id: transaction.id,
          order_number: transaction.transaction_number,
          status: transaction.status,
          total_amount: Number(transaction.total_amount || 0),
          payment_methods: paymentMethods,
          items: (transaction.lines || []).map((line: any) => ({
            product_id: line.product_id,
            product_name: line.product_name,
            quantity: Number(line.quantity || 0),
            unit_id: line.uom_id ?? null,
            unit_price: Number(line.unit_price || 0),
            line_total: Number(line.line_total ?? line.subtotal ?? 0)
          }))
        };
      }));

      metadata['total_orders'] = orders.length;
      metadata['orders'] = orders;
    } catch (error) {
      // Order details are supplemental; a lookup issue must not block session close.
      console.warn('Could not add order details to cashier session metadata:', error);
      metadata['total_orders'] = 0;
      metadata['orders'] = [];
    }
    return metadata;
  }

  async fetchSessionSummary(sessionId: string): Promise<void> {
    try {
      this.summary = await this.sessionService.fetchSessionSummary(sessionId);
      console.log('✅ Session summary loaded:', this.summary);

    } catch (error: any) {
      console.error('❌ Error fetching session summary:', error);
      this.toasty.warning(this.translate.instant('POS.TOAST.SESSION_CLOSED_NO_SUMMARY'));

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
      void this.refreshCardPaymentSummary(sessionId);
      this.showSummary = true;
      this.sessionClosed.emit(this.summary);
    }
  }

  private async refreshCardPaymentSummary(sessionId: string): Promise<void> {
    try {
      const tenantId = this.getTenantId();
      const params = new HttpParams().set('cashier_session_id', sessionId);
      const headers = new HttpHeaders({ 'x-tenant-id': tenantId });
      const response: any = await firstValueFrom(this.http.get<any>(
        `${environment.baseUrl}/api/reports/z-report`,
        { params, headers }
      ).pipe(timeout(5000)));
      const report = response?.data ?? response;
      const payments: any[] = Array.isArray(report?.payments) ? report.payments : [];
      const methods = payments
        .filter(payment => this.isCardPaymentMethod(String(payment?.method || '')))
        .map(payment => ({
          method: String(payment.method || '').trim().toUpperCase(),
          paymentCount: Number(payment.payment_count) || 0,
          received: this.parseAmount(payment.received) ?? 0
        }))
        .filter(payment => payment.method.length > 0)
        .sort((a, b) => b.received - a.received || a.method.localeCompare(b.method));

      const visibleMethods = methods.slice(0, 5);
      const hiddenMethods = methods.slice(5);
      this.cardPaymentSummary = {
        paymentCount: methods.reduce((total, method) => total + method.paymentCount, 0),
        totalReceived: methods.reduce((total, method) => total + method.received, 0),
        methods: visibleMethods,
        otherPaymentCount: hiddenMethods.reduce((total, method) => total + method.paymentCount, 0),
        otherReceived: hiddenMethods.reduce((total, method) => total + method.received, 0)
      };
    } catch (error) {
      // This is supplementary read-only information. It must never block session close.
      console.warn('Could not load card payment summary for cashier session:', error);
    }
  }

  private getTenantId(): string {
    const tenantId = localStorage.getItem('last_cloned_tenant') || localStorage.getItem('tenantId');
    if (tenantId) return tenantId;
    try {
      const decoded = JSON.parse(localStorage.getItem('decoded') || '{}');
      return String(decoded?.organization_id ?? decoded?.user_id ?? '1');
    } catch {
      return '1';
    }
  }

  private isCardPaymentMethod(methodName: string): boolean {
    const normalizedName = methodName.trim().toLowerCase();
    if (!normalizedName || normalizedName === 'cash') return false;

    const configuredOption = this.storeService.getPaymentOptions().find((option: any) =>
      String(option?.name || '').trim().toLowerCase() === normalizedName
    );
    const id = String(configuredOption?.id || '').toLowerCase();
    const label = `${id} ${normalizedName}`;
    return ['card', 'mada', 'debit', 'credit', 'eft', 'visa', 'mastercard', 'master card', 'amex', 'american express']
      .some(term => label.includes(term));
  }

  formatCardAmount(amount: number | string | undefined): string {
    const parsed = Number(amount);
    return Number.isFinite(parsed) ? parsed.toFixed(2) : '0.00';
  }

  public isPrintingSummary: boolean = false;

  async onPrintSummary(): Promise<void> {
    if (this.isPrintingSummary || !this.summary) return;
    this.isPrintingSummary = true;

    try {
      const s = this.summary;
      const cashier = this.cashierName || s.cashier_name || s.user_name || 'Cashier';
      const terminal = this.terminalName || s.terminal_name || s.pos_terminal_name || 'Terminal';
      const openedAt = this.formatDateTime(s.opening_time || s.opened_at);
      const closedAt = this.formatDateTime(s.closing_time || s.closed_at);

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
          card_payment_count: this.cardPaymentSummary?.paymentCount || 0,
          card_received: this.cardPaymentSummary?.totalReceived || 0,
          card_payment_methods: [
            ...(this.cardPaymentSummary?.methods || []).map(method => ({
              method: method.method,
              payment_count: method.paymentCount,
              received: method.received
            })),
            ...(this.cardPaymentSummary?.otherPaymentCount
              ? [{
                  method: this.translate.instant('POS.CLOSE_SESSION.OTHER_CARD_METHODS'),
                  payment_count: this.cardPaymentSummary.otherPaymentCount,
                  received: this.cardPaymentSummary.otherReceived
                }]
              : [])
          ],
          opened_at: openedAt,
          closed_at: closedAt,
          closing_note: s.closing_note || '',
          currency: localStorage.getItem('currency_code') || decoded?.currency_code || '',
        },
      };

      console.log('🖨️ Sending session summary print payload to thermal printer:', payload);
      await this.printerService.printReceipt(payload);
    } finally {
      this.isPrintingSummary = false;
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
          <div class="row"><span>Opening Balance:</span><span>${this.currencyService.code} ${s.opening_balance || '0.00'}</span></div>
          <div class="row"><span>Total Sales:</span><span>${this.currencyService.code} ${s.total_sales || '0.00'}</span></div>
          <div class="row"><span>Expected Balance:</span><span>${this.currencyService.code} ${s.expected_balance || '0.00'}</span></div>
          <div class="row"><span>Actual Closing:</span><span>${this.currencyService.code} ${s.closing_balance || '0.00'}</span></div>
          <div class="row font-bold"><span>Variance:</span><span>${varianceSign}${this.currencyService.code} ${this.formatValue(s.variance)}</span></div>

          <div class="divider"></div>
          <h3>SALES BREAKDOWN</h3>
          <div class="row"><span>Total Transactions:</span><span>${s.total_transactions || 0}</span></div>
          <div class="row"><span>Cash Sales:</span><span>${this.currencyService.code} ${s.cash_sales || '0.00'}</span></div>
          <div class="row"><span>Card Sales:</span><span>${this.currencyService.code} ${s.card_sales || '0.00'}</span></div>
          <div class="row"><span>Other Sales:</span><span>${this.currencyService.code} ${s.other_sales || '0.00'}</span></div>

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
    this.clearSupervisorApproval();
    this.expectedBalanceSource = 'session';
    this.cardPaymentSummary = null;
    this.errorMessage = '';
  }

  onSupervisorAuthorized(res: any): void {
    this.showSupervisorModal = false;
    this.supervisorId = res?.authorized_by_user_id ? Number(res.authorized_by_user_id) : undefined;
    this.supervisorAuthorizedBy = res?.authorized_by_login || 'Supervisor';
    this.supervisorAuthToken = res?.authorization_token || '';
  }

  clearSupervisorApproval(): void {
    this.supervisorId = undefined;
    this.supervisorAuthorizedBy = '';
    this.supervisorAuthToken = '';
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

  private async refreshExpectedBalanceFromSummary(sessionId: string): Promise<void> {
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
