import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Input,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { BofcLayoutService, BofcShellLayout } from '../../core/services/bofc-layout.service';

@Component({
  selector: 'app-layout-theme-toggle',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="w-full" [ngClass]="compact ? '' : 'rounded-xl border border-gray-200 bg-white p-4'">
      <div *ngIf="!compact">
        <p class="text-sm font-semibold text-gray-900">Backoffice appearance</p>
        <p class="mt-1 text-xs text-gray-500">
          Switch between the classic sidebar layout and the new top navigation design.
        </p>
      </div>

      <label
        class="flex cursor-pointer items-center justify-between gap-3"
        [class.mt-3]="!compact"
        [class.py-2]="compact"
      >
        <span class="text-sm text-gray-700">
          {{ compact ? 'Modern navigation' : 'Use modern navigation (top bar + mega-menu)' }}
        </span>
        <span class="relative inline-flex items-center">
          <input
            type="checkbox"
            class="peer sr-only"
            [checked]="isModern"
            (change)="onToggle($event)"
          />
          <span
            class="h-6 w-11 rounded-full bg-gray-300 transition peer-checked:bg-selectedobj"
            aria-hidden="true"
          ></span>
          <span
            class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5"
            aria-hidden="true"
          ></span>
        </span>
      </label>

      <button
        *ngIf="showSwitchButton"
        type="button"
        (click)="switchNow()"
        class="mt-3 w-full rounded-xl border border-gray-200 px-3 py-2 text-left text-sm font-medium text-gray-800 transition hover:bg-gray-50"
        [class.!mt-2]="compact"
      >
        <i class="fas fa-repeat mr-2 text-selectedobj"></i>
        Switch to {{ isModern ? 'classic' : 'modern' }} layout now
      </button>
    </div>
  `,
})
export class LayoutThemeToggleComponent implements OnInit, OnDestroy {
  /** Smaller row for profile dropdown */
  @Input() compact = false;
  /** Show explicit switch button (settings page) */
  @Input() showSwitchButton = true;

  isModern = false;
  private sub?: Subscription;

  constructor(
    private layout: BofcLayoutService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.isModern = this.layout.isModern;
    this.sub = this.layout.layout$.subscribe(mode => {
      this.isModern = mode === 'modern';
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  onToggle(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.layout.setLayout(checked ? 'modern' : 'legacy');
  }

  switchNow(): void {
    this.layout.toggleLayout();
  }
}