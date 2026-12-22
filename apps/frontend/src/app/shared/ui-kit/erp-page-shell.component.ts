import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-erp-page-shell',
  standalone: true,
  imports: [CommonModule],
  template: `
    <section class="min-h-screen bg-slate-50/70 p-4 sm:p-6">
      <div class="mx-auto space-y-5" [ngClass]="widthClass">
        <header class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <h1 class="text-2xl font-bold tracking-tight text-slate-900">{{ title }}</h1>
            <p *ngIf="subtitle" class="mt-0.5 text-sm text-slate-500">{{ subtitle }}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <ng-content select="[actions]"></ng-content>
          </div>
        </header>
        <div class="empty:hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <ng-content select="[filters]"></ng-content>
        </div>
        <ng-content></ng-content>
      </div>
    </section>
  `,
})
export class ErpPageShellComponent {
  @Input() title = '';
  @Input() subtitle = '';
  /** Max-width utility for the content column; defaults to the classic 7xl page width. */
  @Input() widthClass = 'max-w-7xl';
}
