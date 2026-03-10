import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { ToastrService } from 'ngx-toastr';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-cashier-session-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  template: `
    <div 
      *ngIf="isVisible" 
      class="fixed inset-0 z-50 flex items-center justify-center"
      (click)="onBackdropClick($event)"
    >
      <div 
        class="bg-white rounded-lg shadow-xl max-w-md w-full mx-4 p-6"
        (click)="$event.stopPropagation()"
      >
        <!-- Header -->
        <div class="flex items-center justify-between mb-4">
          <h2 class="text-2xl font-bold text-gray-800">
            <i class="fas fa-cash-register text-primary me-2"></i>
            {{ 'POS.SESSION_MODAL.TITLE' | translate }}
          </h2>
        </div>

        <!-- Info Alert -->
        <div class="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
          <p class="text-sm text-blue-700">
            <i class="fas fa-info-circle me-2"></i>
            {{ 'POS.SESSION_MODAL.INFO_ALERT' | translate }}
          </p>
        </div>

        <!-- Session Info -->
        <div class="mb-4 space-y-2">
          <div class="flex justify-between text-sm">
            <span class="text-gray-600">{{ 'POS.SESSION_MODAL.CASHIER' | translate }}</span>
            <span class="font-semibold text-gray-800">{{ cashierName || ('POS.SESSION_MODAL.UNKNOWN' | translate) }}</span>
          </div>
          <div class="flex justify-between text-sm">
            <span class="text-gray-600">{{ 'POS.SESSION_MODAL.TERMINAL' | translate }}</span>
            <span class="font-semibold text-gray-800">{{ 'POS.SESSION_MODAL.TERMINAL' | translate }} {{ terminalId || ('POS.SESSION_MODAL.NA' | translate) }}</span>
          </div>
          <div class="flex justify-between text-sm">
            <span class="text-gray-600">{{ 'POS.SESSION_MODAL.DATE' | translate }}</span>
            <span class="font-semibold text-gray-800">{{ currentDate }}</span>
          </div>
        </div>

        <!-- Opening Balance Input -->
        <div class="mb-6">
          <label for="openingBalance" class="block text-sm font-medium text-gray-700 mb-2">
            {{ 'POS.SESSION_MODAL.OPENING_BALANCE_LABEL' | translate }} <span class="text-red-500">*</span>
          </label>
          <input
            id="openingBalance"
            type="number"
            step="0.01"
            min="0"
            [(ngModel)]="openingBalance"
            [disabled]="isLoading"
            class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-lg"
            [placeholder]="'POS.SESSION_MODAL.OPENING_BALANCE_PLACEHOLDER' | translate"
            (keyup.enter)="onStartSession()"
          />
          <p class="mt-1 text-xs text-gray-500">
            {{ 'POS.SESSION_MODAL.OPENING_BALANCE_HINT' | translate }}
          </p>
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
            (click)="onStartSession()"
            [disabled]="isLoading || !isBalanceValid()"
            [class.opacity-50]="isLoading || !isBalanceValid()"
            [class.cursor-not-allowed]="isLoading || !isBalanceValid()"
            class="flex-1 bg-primary text-white px-6 py-3 rounded-lg font-semibold hover:bg-primary-dark transition-colors"
          >
            <span *ngIf="!isLoading">
              <i class="fas fa-play-circle me-2"></i>
              {{ 'POS.SESSION_MODAL.START_SESSION' | translate }}
            </span>
            <span *ngIf="isLoading">
              <i class="fas fa-spinner fa-spin me-2"></i>
              {{ 'POS.SESSION_MODAL.STARTING' | translate }}
            </span>
          </button>

          <button
            *ngIf="allowCancel"
            (click)="onCancel()"
            [disabled]="isLoading"
            [class.opacity-50]="isLoading"
            [class.cursor-not-allowed]="isLoading"
            class="px-6 py-3 border border-gray-300 rounded-lg font-semibold hover:bg-gray-50 transition-colors"
          >
            {{ 'POS.SESSION_MODAL.CANCEL' | translate }}
          </button>
        </div>

        <!-- Note -->
        <p class="mt-4 text-xs text-gray-500 text-center">
          <i class="fas fa-lock me-1"></i>
          {{ 'POS.SESSION_MODAL.SESSION_TRACKED' | translate }}
        </p>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: contents;
    }
  `]
})
export class CashierSessionModalComponent implements OnInit {
  @Input() isVisible: boolean = false;
  @Input() allowCancel: boolean = false; // Set to false to make it required
  @Output() sessionStarted = new EventEmitter<any>();
  @Output() cancelled = new EventEmitter<void>();

  public openingBalance: string = '';
  public isLoading: boolean = false;
  public errorMessage: string = '';
  
  public cashierName: string = '';
  public terminalId: number | null = null;
  public currentDate: string = '';

  constructor(
    private sessionService: CashierSessionService,
    private toasty: ToastrService
  ) {}

  ngOnInit(): void {
    this.loadSessionInfo();
    this.currentDate = new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  }

  private loadSessionInfo(): void {
    // Get cashier name from decoded token or localStorage
    const decoded = localStorage.getItem('decoded');
    if (decoded) {
      try {
        const parsedDecoded = JSON.parse(decoded);
        this.cashierName = parsedDecoded.user_login || 'Cashier';
      } catch (e) {
        console.error('Failed to parse decoded token:', e);
      }
    }

    // Get terminal ID
    this.terminalId = this.sessionService.getTerminalId();
  }

  /**
   * Helper method to check if opening balance is valid
   */
  isBalanceValid(): boolean {
    if (!this.openingBalance) return false;
    const balance = parseFloat(this.openingBalance);
    return !isNaN(balance) && balance >= 0;
  }

  async onStartSession(): Promise<void> {
    if (!this.openingBalance || parseFloat(this.openingBalance) < 0) {
      this.errorMessage = 'Please enter a valid opening balance';
      return;
    }

    this.isLoading = true;
    this.errorMessage = '';

    try {
      const session = await this.sessionService.openSession(this.openingBalance);
      
      console.log('✅ Session started:', session);
      this.toasty.success('Cashier session started successfully');
      
      this.sessionStarted.emit(session);
      
      // Reset form
      this.openingBalance = '';
      this.isVisible = false;
    } catch (error: any) {
      console.error('❌ Error starting session:', error);
      this.errorMessage = error.error?.message || error.message || 'Failed to start session';
      this.toasty.error('Failed to start cashier session');
    } finally {
      this.isLoading = false;
    }
  }

  onCancel(): void {
    if (!this.allowCancel) {
      this.toasty.warning('You must start a session to continue');
      return;
    }
    this.cancelled.emit();
  }

  onBackdropClick(event: MouseEvent): void {
    // Prevent closing on backdrop click if session is required
    if (!this.allowCancel) {
      this.toasty.warning('You must start a session to continue');
      return;
    }
    this.cancelled.emit();
  }
}