import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';

export type ErpPillTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

@Component({
  selector: 'app-erp-status-pill',
  standalone: true,
  imports: [CommonModule],
  template: `
    <span [ngClass]="pillClass" class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize">
      {{ label || status || 'Unknown' }}
    </span>
  `,
})
export class ErpStatusPillComponent {
  @Input() status = '';
  @Input() label = '';
  @Input() tone?: ErpPillTone;

  get pillClass(): string {
    const resolved = this.tone || this.inferTone(this.status);
    switch (resolved) {
      case 'success':
        return 'bg-emerald-50 text-emerald-700';
      case 'warning':
        return 'bg-amber-100 text-amber-800';
      case 'danger':
        return 'bg-rose-100 text-rose-800';
      case 'info':
        return 'bg-sky-50 text-sky-700';
      default:
        return 'bg-slate-100 text-slate-700';
    }
  }

  private inferTone(raw: string): ErpPillTone {
    const v = (raw || '').toLowerCase().trim();
    if (['active', 'approved', 'live', 'completed', 'paid', 'published', 'balanced', 'received'].includes(v)) {
      return 'success';
    }
    if (['pending', 'draft', 'issued', 'in_progress', 'partially_received'].includes(v)) {
      return 'warning';
    }
    if (['inactive', 'rejected', 'expired', 'cancelled', 'failed', 'overdue', 'critical'].includes(v)) {
      return 'danger';
    }
    return 'neutral';
  }
}
