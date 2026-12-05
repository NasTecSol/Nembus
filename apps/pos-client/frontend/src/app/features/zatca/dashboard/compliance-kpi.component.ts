import { Component, input, output } from '@angular/core';

@Component({
  selector: 'app-compliance-kpi',
  standalone: true,
  template: ` <button
    type="button"
    [class]="'kpi ' + tone()"
    [disabled]="loading()"
    (click)="activate.emit()"
    [attr.aria-label]="label() + ': ' + value() + '. View affected invoices'"
    [attr.aria-busy]="loading()"
  >
    <span class="kpi-top"
      ><span class="icon"
        ><i [class]="'fa ' + icon()" aria-hidden="true"></i
      ></span>
      <i class="fa fa-arrow-up-right-from-square arrow" aria-hidden="true"></i
    ></span>
    <span class="label">{{ label() }}</span>
    @if (loading()) {
      <span class="skeleton" aria-label="Loading"></span>
    } @else {
      <strong>{{ value() }}</strong>
    }
    <span class="hint">{{ hint() }}</span>
  </button>`,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .kpi {
        width: 100%;
        height: 100%;
        text-align: start;
        border: 1px solid var(--zc-border);
        border-radius: 12px;
        background: var(--zc-panel);
        color: var(--zc-text);
        padding: 18px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        transition:
          border-color 0.15s,
          transform 0.15s;
      }
      .kpi:hover:not(:disabled) {
        border-color: var(--app-color-selectedobj, #009689);
        transform: translateY(-2px);
      }
      .kpi:focus-visible {
        outline: 3px solid #009689;
        outline-offset: 3px;
      }
      .kpi-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .icon {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        display: grid;
        place-items: center;
        background: #5177d118;
        color: #5177d1;
      }
      .success .icon {
        background: #00968918;
        color: var(--zc-success);
      }
      .warning .icon {
        background: #d99a2218;
        color: var(--zc-warning);
      }
      .danger .icon {
        background: #dc474718;
        color: var(--zc-danger);
      }
      .arrow,
      .hint {
        color: var(--zc-muted);
        font-size: 11px;
      }
      .label {
        color: var(--zc-muted);
        font-size: 12px;
        font-weight: 600;
      }
      strong {
        font-size: 30px;
        letter-spacing: -1px;
        line-height: 1.15;
        font-variant-numeric: tabular-nums;
      }
      .hint {
        line-height: 1.5;
        margin-top: auto;
      }
      .skeleton {
        display: block;
        height: 35px;
        width: 75%;
        background: var(--zc-soft);
        border-radius: 5px;
        animation: pulse 1.2s infinite;
      }
      @keyframes pulse {
        50% {
          opacity: 0.4;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .kpi {
          transition: none;
        }
        .skeleton {
          animation: none;
        }
      }
    `,
  ],
})
export class ComplianceKpiComponent {
  label = input.required<string>();
  value = input.required<string>();
  hint = input('');
  icon = input('fa-file-invoice');
  tone = input('neutral');
  loading = input(false);
  activate = output<void>();
}
