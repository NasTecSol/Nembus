import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';

@Component({
  selector: 'app-geidea-recovery-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-60 backdrop-blur-sm p-4">
      <div class="bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-w-lg w-full overflow-hidden border border-amber-500">
        <!-- Header -->
        <div class="bg-amber-500 text-white px-6 py-4 flex items-center justify-between">
          <div class="flex items-center space-x-2">
            <i class="fas fa-exclamation-triangle text-2xl mr-2"></i>
            <div>
              <h3 class="text-lg font-bold">Uncertain Card Payment / عملية دفع غير مؤكدة</h3>
              <p class="text-xs text-amber-100">ECR Ref: {{ ecrRef }} | Amount: {{ amount | currency:'SAR' }}</p>
            </div>
          </div>
        </div>

        <!-- Body -->
        <div class="p-6 space-y-4 text-gray-800 dark:text-gray-200">
          <p class="text-sm">
            Terminal communication dropped before confirmation was received. Please select an action to resolve this transaction:
          </p>

          <div *ngIf="initialError" class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert" aria-live="assertive">
            {{ initialError }}
          </div>

          <!-- Action 1: Query Terminal -->
          <div class="border border-gray-200 dark:border-gray-700 rounded-lg p-3 hover:bg-gray-50 dark:hover:bg-gray-700 transition">
            <h4 class="font-semibold text-sm flex items-center text-blue-600">
              <i class="fas fa-sync-alt mr-2"></i> 1. Query Terminal Status / استعلام حالة الجهاز
            </h4>
            <p class="text-xs text-gray-500 mt-1">Polls the terminal for the final state of this transaction.</p>
            <button
              (click)="resolveQuery()"
              [disabled]="loading"
              class="mt-2 w-full px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-medium">
              Query Terminal Now
            </button>
          </div>

          <!-- Action 2: Issue Reversal -->
          <div class="border border-gray-200 dark:border-gray-700 rounded-lg p-3 hover:bg-gray-50 dark:hover:bg-gray-700 transition">
            <h4 class="font-semibold text-sm flex items-center text-red-600">
              <i class="fas fa-undo mr-2"></i> 2. Issue Reversal / إلغاء العملية
            </h4>
            <p class="text-xs text-gray-500 mt-1">Sends a reversal void command to ensure customer was not charged.</p>
            <button
              (click)="resolveReversal()"
              [disabled]="loading"
              class="mt-2 w-full px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded text-xs font-medium">
              Reverse Transaction
            </button>
          </div>

          <!-- Action 3: Manual Slip Entry -->
          <div class="border border-gray-200 dark:border-gray-700 rounded-lg p-3 hover:bg-gray-50 dark:hover:bg-gray-700 transition">
            <h4 class="font-semibold text-sm flex items-center text-green-600">
              <i class="fas fa-receipt mr-2"></i> 3. Manual Slip Verification / التحقق من الإيصال الورقي
            </h4>
            <p class="text-xs text-gray-500 mt-1">Enter RRN and Auth Code from physical POS paper slip if printed.</p>
            <div class="grid grid-cols-2 gap-2 mt-2">
              <input
                type="text"
                [(ngModel)]="manualRrn"
                placeholder="RRN (12 digits)"
                class="px-2 py-1 text-xs border rounded dark:bg-gray-900" />
              <input
                type="text"
                [(ngModel)]="manualAuthCode"
                placeholder="Auth Code"
                class="px-2 py-1 text-xs border rounded dark:bg-gray-900" />
            </div>
            <button
              (click)="resolveManualSlip()"
              [disabled]="loading || !manualRrn"
              class="mt-2 w-full px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded text-xs font-medium">
              Confirm Slip Payment
            </button>
          </div>

          <div *ngIf="errorMessage" class="text-xs text-red-500 mt-2">
            {{ errorMessage }}
          </div>
        </div>

        <!-- Footer -->
        <div class="bg-gray-100 dark:bg-gray-900 px-6 py-3 flex justify-end">
          <button
            (click)="cancel.emit()"
            [disabled]="loading"
            class="px-4 py-1.5 bg-gray-300 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded text-xs">
            Dismiss
          </button>
        </div>
      </div>
    </div>
  `
})
export class GeideaRecoveryModalComponent {
  @Input() paymentId!: number;
  @Input() ecrRef: string = '';
  @Input() amount: number = 0;
  @Input() initialError: string = '';

  @Output() resolved = new EventEmitter<any>();
  @Output() cancel = new EventEmitter<void>();

  public loading: boolean = false;
  public errorMessage: string = '';
  public manualRrn: string = '';
  public manualAuthCode: string = '';

  private readonly baseUrl = environment.baseUrl;

  constructor(private http: HttpClient) {}

  resolveQuery() {
    this.executeResolution({
      payment_id: this.paymentId,
      resolution_type: 'query'
    });
  }

  resolveReversal() {
    this.executeResolution({
      payment_id: this.paymentId,
      resolution_type: 'reversal'
    });
  }

  resolveManualSlip() {
    if (!this.manualRrn || this.manualRrn.trim().length === 0) {
      this.errorMessage = 'Please enter a valid RRN from the paper slip.';
      return;
    }
    if ((window as any).go?.main?.App) {
      this.resolved.emit({
        status: 'approved',
        success: true,
        resolution_type: 'manual_slip',
        rrn: this.manualRrn.trim(),
        auth_code: this.manualAuthCode ? this.manualAuthCode.trim() : ''
      });
      return;
    }
    this.executeResolution({
      payment_id: this.paymentId,
      resolution_type: 'manual_slip',
      rrn: this.manualRrn,
      auth_code: this.manualAuthCode
    });
  }

  private executeResolution(payload: any) {
    this.loading = true;
    this.errorMessage = '';
    this.http.post(`${this.baseUrl}/api/v1/pos/payments/geidea/resolve-uncertain`, payload)
      .subscribe({
        next: (res) => {
          this.loading = false;
          this.resolved.emit(res);
        },
        error: (err) => {
          this.loading = false;
          this.errorMessage = err.error?.error || 'Resolution failed. Please retry.';
        }
      });
  }
}
