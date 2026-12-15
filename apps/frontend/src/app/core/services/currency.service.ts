import { Injectable, signal } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

const CURRENCY_STORAGE_KEY = 'currency_code';
const DEFAULT_CURRENCY = 'SAR';

@Injectable({
  providedIn: 'root',
})
export class CurrencyService {
  private readonly currencySubject = new BehaviorSubject<string>(this.readStoredCurrency());
  readonly currency$ = this.currencySubject.asObservable();
  readonly currency = signal<string>(this.currencySubject.value);

  get code(): string {
    return this.currency();
  }

  /**
   * Persist and broadcast a valid currency code (e.g. 'PKR', 'SAR').
   * Ignores empty/whitespace-only inputs so a missing field never overwrites a valid code.
   */
  setCurrency(code: string | null | undefined): void {
    const normalized = this.normalizeCode(code);
    if (!normalized) {
      return;
    }
    try {
      localStorage.setItem(CURRENCY_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage quota/access errors
    }
    if (this.currencySubject.value !== normalized) {
      this.currencySubject.next(normalized);
    }
    if (this.currency() !== normalized) {
      this.currency.set(normalized);
    }
  }

  /**
   * Re-read currency_code from localStorage (e.g. after DeviceConfigService.restore()).
   */
  refreshFromStorage(): void {
    const stored = this.readStoredCurrency();
    if (this.currencySubject.value !== stored) {
      this.currencySubject.next(stored);
    }
    if (this.currency() !== stored) {
      this.currency.set(stored);
    }
  }

  /**
   * Clear stored currency and reset to default (for non-POS logout).
   */
  clearCurrency(): void {
    try {
      localStorage.removeItem(CURRENCY_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
    if (this.currencySubject.value !== DEFAULT_CURRENCY) {
      this.currencySubject.next(DEFAULT_CURRENCY);
    }
    if (this.currency() !== DEFAULT_CURRENCY) {
      this.currency.set(DEFAULT_CURRENCY);
    }
  }

  private readStoredCurrency(): string {
    try {
      const raw = localStorage.getItem(CURRENCY_STORAGE_KEY);
      return this.normalizeCode(raw) || DEFAULT_CURRENCY;
    } catch {
      return DEFAULT_CURRENCY;
    }
  }

  private normalizeCode(code: string | null | undefined): string {
    if (typeof code !== 'string') {
      return '';
    }
    return code.trim().toUpperCase();
  }
}
