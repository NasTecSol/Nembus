import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class CartUIService {
  // Cart visibility state
  private cartVisibleSubject = new BehaviorSubject<boolean>(false);
  public cartVisible$ = this.cartVisibleSubject.asObservable();

  constructor() {
    // Load initial state from sessionStorage (persists during session)
    const savedState = sessionStorage.getItem('cart_visible');
    if (savedState === 'true') {
      this.cartVisibleSubject.next(true);
    }
  }

  /**
   * Show cart sidebar
   */
  showCart(): void {
    this.cartVisibleSubject.next(true);
    sessionStorage.setItem('cart_visible', 'true');
    console.log('✅ Cart opened');
  }

  /**
   * Hide cart sidebar
   */
  hideCart(): void {
    this.cartVisibleSubject.next(false);
    sessionStorage.setItem('cart_visible', 'false');
    console.log('✅ Cart closed');
  }

  /**
   * Open cart sidebar (alias for showCart)
   */
  openCart(): void {
    this.showCart();
  }

  /**
   * Close cart sidebar (alias for hideCart)
   */
  closeCart(): void {
    this.hideCart();
  }

  /**
   * Toggle cart visibility
   */
  toggleCart(): void {
    const current = this.cartVisibleSubject.value;
    if (current) {
      this.hideCart();
    } else {
      this.showCart();
    }
  }

  /**
   * Check if cart is currently visible
   */
  isCartVisible(): boolean {
    return this.cartVisibleSubject.value;
  }

  /**
   * Clear cart visibility state (on logout)
   */
  clearState(): void {
    this.cartVisibleSubject.next(false);
    sessionStorage.removeItem('cart_visible');
  }
}