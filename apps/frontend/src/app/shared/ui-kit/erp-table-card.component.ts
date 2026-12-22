import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'app-erp-table-card',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div *ngIf="error" class="flex items-center justify-between border-b border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-700" role="alert">
        <span>{{ error }}</span>
        <button
          type="button"
          (click)="retry.emit()"
          class="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
        >
          Retry
        </button>
      </div>

      <div *ngIf="loading" class="p-10 text-center text-sm text-slate-500">
        {{ loadingText }}
      </div>

      <div *ngIf="!loading && empty" class="p-10 text-center">
        <h3 class="text-base font-semibold text-slate-900">{{ emptyTitle }}</h3>
        <p *ngIf="emptyDescription" class="mt-1 text-sm text-slate-500">{{ emptyDescription }}</p>
      </div>

      <div *ngIf="!loading && !empty" class="overflow-x-auto">
        <ng-content></ng-content>
      </div>
    </div>
  `,
})
export class ErpTableCardComponent {
  @Input() loading = false;
  @Input() empty = false;
  @Input() error = '';
  @Input() loadingText = 'Loading records...';
  @Input() emptyTitle = 'No records found';
  @Input() emptyDescription = '';
  @Output() retry = new EventEmitter<void>();
}
