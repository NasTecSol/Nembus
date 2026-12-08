import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type BofcShellLayout = 'legacy' | 'modern';

const STORAGE_KEY = 'bofc-shell-layout';

@Injectable({ providedIn: 'root' })
export class BofcLayoutService {
  private readonly modeSubject = new BehaviorSubject<BofcShellLayout>(this.readStoredMode());

  /** Emits whenever shell layout changes (legacy sidebar vs modern top nav). */
  readonly layout$ = this.modeSubject.asObservable();

  get current(): BofcShellLayout {
    return this.modeSubject.value;
  }

  get isModern(): boolean {
    return this.current === 'modern';
  }

  get isLegacy(): boolean {
    return this.current === 'legacy';
  }

  setLayout(mode: BofcShellLayout): void {
    if (this.modeSubject.value === mode) {
      this.applyDocumentClass(mode);
      return;
    }
    localStorage.setItem(STORAGE_KEY, mode);
    this.modeSubject.next(mode);
    this.applyDocumentClass(mode);
  }

  toggleLayout(): void {
    this.setLayout(this.isModern ? 'legacy' : 'modern');
  }

  /** Call once at app boot after `bofc-theme` is on `<html>`. */
  initDocumentClass(): void {
    this.applyDocumentClass(this.current);
  }

  private applyDocumentClass(mode: BofcShellLayout): void {
    const root = document.documentElement;
    root.classList.remove('bofc-layout-legacy', 'bofc-layout-modern');
    root.classList.add(mode === 'modern' ? 'bofc-layout-modern' : 'bofc-layout-legacy');
  }

  private readStoredMode(): BofcShellLayout {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'modern' || stored === 'legacy') {
      return stored;
    }
    // Default: legacy for stable rollout; users opt into modern from profile/settings.
    return 'legacy';
  }
}