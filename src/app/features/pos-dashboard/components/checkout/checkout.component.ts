import { CommonModule } from '@angular/common';
import { Component, OnInit, OnDestroy } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { Store } from '@ngxs/store';
import { CartState } from '../../../../core/store/cart/cart.state';
import { CartStateModel } from '../../../../core/store/cart/cart.model';
import { ClearCart } from '../../../../core/store/cart/cart.actions';
import { Subject, takeUntil } from 'rxjs';
import { StoreService } from '../../../../core/services/store.service';
import { CartApiService } from '../../../../core/services/cart-api.service';
import { ToastrService } from 'ngx-toastr';
import { InvoiceComponent } from '../invoice/invoice.component';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-checkout',
  standalone: true,
  imports: [CommonModule, FormsModule, InvoiceComponent, TranslateModule],
  templateUrl: './checkout.component.html',
})
export class CheckoutComponent implements OnInit, OnDestroy {
  public cart: CartStateModel | null = null;
  public paymentOptions: any[] = [];
  public selectedPaymentMethod: any = null;

  // Amount tendered (what customer pays)
  public amountTendered: string = '';

  // Quick cash amounts
  public quickCashAmounts: number[] = [];

  // Change due
  public changeDue: number = 0;

  // Print invoice control
  public showInvoice: boolean = false;

  // Snapshot of cart data captured just before clearing — used by the invoice
  public cartSnapshot: CartStateModel | null = null;

  // Loading state for complete order button
  public isCompletingOrder: boolean = false;

  // Default tax rate — used only as fallback before server responds
  private readonly DEFAULT_TAX_RATE = 15;

  private destroy$ = new Subject<void>();

  constructor(
    private store: Store,
    private router: Router,
    private storeService: StoreService,
    private cartApi: CartApiService,
    private toasty: ToastrService,
    private sessionService: CashierSessionService
  ) {}

  ngOnInit(): void {
    // Subscribe to cart
    this.store
      .select(CartState.selectCart)
      .pipe(takeUntil(this.destroy$))
      .subscribe((cart) => {
        this.cart = cart;
        this.calculateQuickCashAmounts();
      });

    // Subscribe to payment options
    this.storeService.paymentOptions$
      .pipe(takeUntil(this.destroy$))
      .subscribe((options) => {
        if (options && options.length > 0) {
          this.paymentOptions = options;
        } else {
          this.paymentOptions = [
            { id: 1, name: 'Cash', icon: 'fa-money-bill-wave' },
            { id: 2, name: 'Credit Card', icon: 'fa-credit-card' },
            { id: 3, name: 'Loyalty Points', icon: 'fa-star' }
          ];
        }

        // Auto-select Cash as default
        const cashOption = this.paymentOptions.find(o => o.name.toLowerCase() === 'cash');
        if (cashOption) {
          this.selectedPaymentMethod = cashOption;
        }
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  getTaxRate(): number {
    return this.DEFAULT_TAX_RATE;
  }

  calculateTax(): number {
    if (!this.cart) return 0;
    // taxAmount is set from server on every RefreshCartTotals dispatch;
    // falls back to 0 until the first server response arrives.
    return this.cart.taxAmount ?? 0;
  }

  /** Returns the grand total (server-accurate after refresh, optimistic before) */
  getTotal(): number {
    return this.cart?.totalAmount ?? 0;
  }

  hasDiscount(): boolean {
    return !!(this.cart && this.cart.discount && this.cart.discount > 0);
  }

  calculateDiscount(): number {
    if (!this.cart || !this.cart.discount) return 0;
    return (this.cart.subTotal * this.cart.discount) / 100;
  }

  calculateQuickCashAmounts(): void {
    if (!this.cart) return;

    const total = this.getTotal();
    const exactAmount = Math.ceil(total);

    this.quickCashAmounts = [
      exactAmount,
      Math.ceil(total / 50) * 50,
      Math.ceil(total / 100) * 100,
      Math.ceil(total / 100) * 100 + 100,
    ].filter((v, i, a) => a.indexOf(v) === i);
  }

  selectPaymentMethod(option: any): void {
    this.selectedPaymentMethod = option;
  }

  isPaymentMethodSelected(option: any): boolean {
    return this.selectedPaymentMethod?.id === option.id;
  }

  addDigit(digit: string): void {
    if (digit === '.' && this.amountTendered.includes('.')) return;
    if (this.amountTendered === '0' && digit === '0') return;
    if (this.amountTendered === '0' && digit !== '.') {
      this.amountTendered = digit;
    } else {
      this.amountTendered += digit;
    }
    this.calculateChange();
  }

  clearAmount(): void {
    if (this.amountTendered.length > 0) {
      this.amountTendered = this.amountTendered.slice(0, -1);
      this.calculateChange();
    }
  }

  setQuickCash(amount: number): void {
    this.amountTendered = amount.toFixed(2);
    this.calculateChange();
  }

  calculateChange(): void {
    const tendered = parseFloat(this.amountTendered) || 0;
    const total = this.getTotal();
    this.changeDue = tendered - total;
  }

  /**
   * Complete the order — runs 3 API calls in sequence:
   * 1. PATCH /api/orders/{id}/payment-status
   * 2. PATCH /api/orders/{id}/fulfillment-status  { fulfillment_status: "fulfilled" }
   * 3. PATCH /api/orders/{id}/status              { order_status: "fulfilled" }
   */
  async completeOrder(): Promise<void> {
    if (!this.selectedPaymentMethod) {
      this.toasty.warning('Please select a payment method');
      return;
    }

    const tendered = parseFloat(this.amountTendered) || 0;
    const total = this.getTotal();

    if (tendered < total) {
      this.toasty.warning('Amount tendered is less than total');
      return;
    }

    const orderId = this.cart?.orderId;
    if (!orderId) {
      console.warn('⚠️ No order ID found in cart state — skipping status updates');
      // Still show invoice even without API calls (e.g. offline/dev mode)
      this.toasty.success('Order completed successfully');
      this.showInvoice = true;
      return;
    }

    this.isCompletingOrder = true;
    try {
      console.log(`🚀 Completing order #${orderId}...`);

      const paymentStatus = 'paid';
      const paidAmount = parseFloat(this.amountTendered) || 0;
      const paymentMethod = (this.selectedPaymentMethod?.name ?? 'cash').toLowerCase();
      const paymentGateway = 'pos';
      const isCashPayment = paymentMethod === 'cash';
      const changeGiven = Math.max(this.changeDue, 0);
      const netDrawerDelta = isCashPayment ? Math.max(paidAmount - changeGiven, 0) : 0;

      // Step 1 → Step 2 → Step 3 (sequential)
      await this.cartApi.completeOrder(orderId, paymentStatus, paidAmount, paymentMethod, paymentGateway);
      if (isCashPayment) {
        this.sessionService.adjustDrawerAmount(netDrawerDelta);
      }

      this.toasty.success('Order completed successfully!');

      // Capture cart data BEFORE clearing — invoice needs it for display
      this.cartSnapshot = { ...this.cart! };

      // Clear cart state now that order is confirmed
      this.store.dispatch(new ClearCart());

      // Show invoice section so it renders into the DOM before printing
      this.showInvoice = true;

      // Wait for Angular to render the invoice, then call window.print()
      // The main checkout container has print:hidden so it won't appear in the printout
      // Navigation happens in closeInvoice() after the user dismisses the print dialog
      setTimeout(() => {
        window.print();
      }, 300);

    } catch (err: any) {
      console.error('❌ Complete order failed:', err);
      this.toasty.error(
        err?.error?.message ?? 'Failed to complete order. Please try again.'
      );
    } finally {
      this.isCompletingOrder = false;
    }
  }

  closeInvoice(): void {
    this.showInvoice = false;
    this.router.navigate(['/dashboard/pos']);
  }

  goBack(): void {
    this.router.navigate(['/dashboard']);
  }

  getPaymentIcon(option: any): string {
    return option.icon || 'fa-money-bill';
  }

  getPaymentName(option: any): string {
    return option.name || 'Unknown';
  }
}
