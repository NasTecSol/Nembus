import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'app-erp-drawer',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div *ngIf="open" class="fixed inset-0 z-50 flex justify-end bg-slate-900/40" role="dialog" aria-modal="true">
      <div [ngClass]="widthClass" class="flex h-full w-full flex-col bg-white shadow-xl">
        <div class="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h3 class="text-lg font-semibold text-slate-900">{{ title }}</h3>
            <p *ngIf="subtitle" class="text-xs text-slate-500">{{ subtitle }}</p>
          </div>
          <button type="button" (click)="closed.emit()" class="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-800">
            Close
          </button>
        </div>
        <div class="flex-1 overflow-y-auto p-6">
          <ng-content></ng-content>
        </div>
      </div>
    </div>
  `,
})
export class ErpDrawerComponent {
  @Input() open = false;
  @Input() title = '';
  @Input() subtitle = '';
  @Input() widthClass = 'max-w-lg';
  @Output() closed = new EventEmitter<void>();
}
