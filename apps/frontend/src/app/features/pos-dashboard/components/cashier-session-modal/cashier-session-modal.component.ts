import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnInit, Output, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { ToastrService } from 'ngx-toastr';
import { TranslateService, TranslateModule } from '@ngx-translate/core';
import { SupervisorAuthModalComponent } from '../../../../shared/supervisor-auth-modal/supervisor-auth-modal.component';
import { CurrencyService } from '../../../../core/services/currency.service';

@Component({
  selector: 'app-cashier-session-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, SupervisorAuthModalComponent],
  template: `
    <div 
      *ngIf="isVisible" 
      class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/40 backdrop-blur-xs"
      (click)="onBackdropClick($event)"
    >
      <div 
        class="bg-white rounded-xl shadow-2xl max-w-md w-full mx-auto max-h-[92vh] flex flex-col overflow-hidden border border-gray-100"
        (click)="$event.stopPropagation()"
      >
        <!-- Header (Fixed Top) -->
        <div class="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between shrink-0 bg-white">
          <h2 class="text-lg font-bold text-gray-800 flex items-center gap-2">
            <i class="fas fa-cash-register text-primary"></i>
            <span>{{ 'POS.SESSION_MODAL.TITLE' | translate }}</span>
          </h2>
          <button 
            *ngIf="allowCancel"
            (click)="onCancel()"
            class="text-gray-400 hover:text-gray-600 p-1 rounded-lg transition-colors"
          >
            <i class="fas fa-times text-lg"></i>
          </button>
        </div>

        <!-- Body (Scrollable) -->
        <div class="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3.5">
          <!-- Info Alert -->
          <div class="p-2.5 bg-blue-50 border border-blue-200/80 rounded-lg text-xs text-blue-800 flex items-center gap-2">
            <i class="fas fa-info-circle text-blue-600 shrink-0"></i>
            <span>{{ 'POS.SESSION_MODAL.INFO_ALERT' | translate }}</span>
          </div>

          <!-- Session Info Grid -->
          <div class="bg-gray-50 p-3 rounded-lg border border-gray-100 text-xs space-y-1.5">
            <div class="flex justify-between">
              <span class="text-gray-500">{{ 'POS.SESSION_MODAL.CASHIER' | translate }}</span>
              <span class="font-semibold text-gray-800 truncate max-w-[150px]">{{ cashierName || ('POS.SESSION_MODAL.UNKNOWN' | translate) }}</span>
            </div>
            <div class="flex justify-between">
              <span class="text-gray-500">{{ 'POS.SESSION_MODAL.TERMINAL' | translate }}</span>
              <span class="font-semibold text-gray-800">{{ 'POS.SESSION_MODAL.TERMINAL' | translate }} {{ terminalId || ('POS.SESSION_MODAL.NA' | translate) }}</span>
            </div>
            <div class="flex justify-between pt-1 border-t border-gray-200/60">
              <span class="text-gray-500">{{ 'POS.SESSION_MODAL.DATE' | translate }}</span>
              <span class="font-semibold text-gray-800">{{ currentDate }}</span>
            </div>
          </div>

          <!-- Opening Balance Input -->
          <div>
            <label for="openingBalance" class="block text-xs font-semibold text-gray-700 mb-1">
              {{ 'POS.SESSION_MODAL.OPENING_BALANCE_LABEL' | translate }} ({{ currencyService.currency() }}) <span class="text-red-500">*</span>
            </label>
            <div class="relative">
              <span class="absolute inset-y-0 left-0 pl-3 flex items-center text-xs font-bold text-gray-400 pointer-events-none">{{ currencyService.currency() }}</span>
              <input
                id="openingBalance"
                type="number"
                step="0.01"
                min="0"
                [(ngModel)]="openingBalance"
                [disabled]="isLoading"
                class="w-full pl-11 pr-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary text-sm font-semibold text-gray-800 placeholder:font-normal placeholder:text-gray-400"
                [placeholder]="'POS.SESSION_MODAL.OPENING_BALANCE_PLACEHOLDER' | translate"
                (keyup.enter)="onStartSession()"
              />
            </div>
            <p class="mt-1 text-[11px] text-gray-500">
              {{ 'POS.SESSION_MODAL.OPENING_BALANCE_HINT' | translate }}
            </p>
          </div>

          <!-- Supervisor Biometric / PIN Float Verification -->
          <div class="pt-1">
            <div *ngIf="!supervisorAuthorizedBy" class="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-slate-50">
              <div class="text-xs text-slate-600">
                <i class="fas fa-fingerprint text-emerald-600 me-1.5"></i>
                <span class="font-medium">Supervisor Float Verification</span>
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

        <!-- Footer Actions (Fixed Bottom) -->
        <div class="px-5 py-3 border-t border-gray-100 bg-gray-50/80 shrink-0 flex flex-col gap-2">
          <div class="flex gap-2 sm:gap-3 w-full">
            <button
              (click)="onStartSession()"
              [disabled]="isLoading || !isBalanceValid()"
              [class.opacity-50]="isLoading || !isBalanceValid()"
              [class.cursor-not-allowed]="isLoading || !isBalanceValid()"
              class="flex-1 text-white px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 btn-pos-gradient"
            >
              <span *ngIf="!isLoading" class="flex items-center gap-1.5">
                <i class="fas fa-play-circle"></i>
                <span>{{ 'POS.SESSION_MODAL.START_SESSION' | translate }}</span>
              </span>
              <span *ngIf="isLoading" class="flex items-center gap-1.5">
                <i class="fas fa-spinner fa-spin"></i>
                <span>{{ 'POS.SESSION_MODAL.STARTING' | translate }}</span>
              </span>
            </button>

            <button
              *ngIf="allowCancel"
              (click)="onCancel()"
              [disabled]="isLoading"
              [class.opacity-50]="isLoading"
              [class.cursor-not-allowed]="isLoading"
              class="px-4 py-2.5 border border-gray-300 rounded-lg text-xs sm:text-sm font-semibold hover:bg-gray-100 transition-colors text-gray-700"
            >
              {{ 'POS.SESSION_MODAL.CANCEL' | translate }}
            </button>
          </div>

          <p class="text-[11px] text-gray-400 text-center">
            <i class="fas fa-lock me-1"></i>
            {{ 'POS.SESSION_MODAL.SESSION_TRACKED' | translate }}
          </p>
        </div>
      </div>
    </div>

    <app-supervisor-auth-modal
      [isOpen]="showSupervisorModal"
      title="Supervisor Shift Open Approval"
      message="Scan supervisor fingerprint or enter PIN to verify opening float"
      permissionCode="pos:open_session"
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
export class CashierSessionModalComponent implements OnInit {
  public readonly currencyService = inject(CurrencyService);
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

  public showSupervisorModal: boolean = false;
  public supervisorId?: number;
  public supervisorAuthorizedBy: string = '';
  public supervisorAuthToken: string = '';

  constructor(
    private sessionService: CashierSessionService,
    private toasty: ToastrService,
    private translate: TranslateService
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
      const session = await this.sessionService.openSession(
        this.openingBalance,
        this.supervisorId,
        this.supervisorAuthToken || undefined
      );
      
      console.log('✅ Session started:', session);
      this.toasty.success(this.translate.instant('POS.TOAST.SESSION_STARTED'));
      
      this.sessionStarted.emit(session);
      
      // Reset form
      this.openingBalance = '';
      this.clearSupervisorApproval();
      this.isVisible = false;
    } catch (error: any) {
      console.error('❌ Error starting session:', error);
      this.errorMessage = error.error?.message || error.message || this.translate.instant('POS.TOAST.FAIL_START_SESSION');
      this.toasty.error(this.translate.instant('POS.TOAST.FAIL_START_SESSION'));
    } finally {
      this.isLoading = false;
    }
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

  onCancel(): void {
    if (!this.allowCancel) {
      this.toasty.warning(this.translate.instant('POS.TOAST.MUST_START_SESSION'));
      return;
    }
    this.cancelled.emit();
  }

  onBackdropClick(event: MouseEvent): void {
    // Prevent closing on backdrop click if session is required
    if (!this.allowCancel) {
      this.toasty.warning(this.translate.instant('POS.TOAST.MUST_START_SESSION'));
      return;
    }
    this.cancelled.emit();
  }
}