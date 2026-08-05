import { CommonModule } from '@angular/common';
import { Component, OnInit, OnDestroy } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Store } from '@ngxs/store';
import { CartState } from '../../../../core/store/cart/cart.state';
import { CartStateModel } from '../../../../core/store/cart/cart.model';
import { ClearCart, SetOrderId } from '../../../../core/store/cart/cart.actions';
import { ClearRestaurantOrder } from '../../../../core/store/restaurant/restaurant-order.actions';
import { Subject, takeUntil, firstValueFrom } from 'rxjs';
import { StoreService } from '../../../../core/services/store.service';
import { CartApiService } from '../../../../core/services/cart-api.service';
import { ToastrService } from 'ngx-toastr';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { ReceiptPrinterService } from '../../../../core/services/receipt-printer.service';

@Component({
  selector: 'app-checkout',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './checkout.component.html'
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

  // Loading state for complete order button
  public isCompletingOrder: boolean = false;

  // Default tax rate — used only as fallback before server responds
  private readonly DEFAULT_TAX_RATE = 15;

  private readonly apiUrl = environment.baseUrl;

  private destroy$ = new Subject<void>();

  constructor(
    private store: Store,
    private router: Router,
    private storeService: StoreService,
    private cartApi: CartApiService,
    private toasty: ToastrService,
    private sessionService: CashierSessionService,
    private http: HttpClient,
    private translate: TranslateService,
    private printerService: ReceiptPrinterService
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
        const cashOption = this.paymentOptions.find((o: any) => o.name.toLowerCase() === 'cash');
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
   * 1. PUT /api/orders/{id}/payment-status
   * 2. PUT /api/orders/{id}/fulfillment-status
   * 3. PUT /api/orders/{id}/status
   * Then fires POST /api/print/receipt for thermal printing.
   */
  private navigateAfterCheckout(): void {
    const isRestaurant = this.storeService.isRestaurantMode() || !!this.cart?.tableId;
    if (isRestaurant) {
      this.store.dispatch(new ClearRestaurantOrder());
      this.router.navigate(['/dashboard/restaurant-tables']);
    } else {
      this.router.navigate(['/dashboard/items-grid']);
    }
  }

  async completeOrder(): Promise<void> {
    if (!this.selectedPaymentMethod) {
      this.toasty.warning(this.translate.instant('POS.TOAST.SELECT_PAYMENT_METHOD'));
      return;
    }

    const tendered = parseFloat(this.amountTendered) || 0;
    const total = this.getTotal();

    if (tendered < total) {
      this.toasty.warning(this.translate.instant('POS.TOAST.AMOUNT_LESS_THAN_TOTAL'));
      return;
    }

    const orderId = this.cart?.orderId;
    if (!orderId) {
      console.warn('⚠️ No order ID found in cart state — skipping status updates');
      this.toasty.success(this.translate.instant('POS.TOAST.ORDER_SUCCESS'));
      this.store.dispatch(new ClearCart());
      this.navigateAfterCheckout();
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

      // Steps 1 → 2 → 3
      await this.cartApi.completeOrder(orderId, paymentStatus, paidAmount, paymentMethod, paymentGateway);

      // Re-sync session summary from backend to keep drawer in sync with single-counted backend calculations
      const activeSession = this.sessionService.getActiveSession();
      if (activeSession?.id) {
        try {
          await this.sessionService.fetchSessionSummary(activeSession.id);
        } catch (err) {
          console.warn('⚠️ Could not refresh session summary after checkout:', err);
          if (isCashPayment) {
            this.sessionService.adjustDrawerAmount(netDrawerDelta);
          }
        }
      } else if (isCashPayment) {
        this.sessionService.adjustDrawerAmount(netDrawerDelta);
      }

      this.toasty.success(this.translate.instant('POS.TOAST.ORDER_SUCCESS'));

      // Capture cart snapshot before clearing
      const cartSnapshot = { ...this.cart! };

      // Clear cart state
      this.store.dispatch(new ClearCart());

      // Fire print request (non-blocking — errors are just warned, not fatal)
      this.sendPrintReceipt(orderId, cartSnapshot, paidAmount, paymentMethod).catch(err => {
        console.warn('⚠️ Print request failed (non-fatal):', err);
        this.toasty.warning(this.translate.instant('POS.TOAST.PRINT_FAILED'));
      });

      // Navigate back to POS according to store mode (Restaurant vs Retail)
      this.navigateAfterCheckout();

    } catch (err: any) {
      console.error('❌ Complete order failed:', err);
      this.toasty.error(this.getErrorMessage(err, 'POS.TOAST.FAIL_COMPLETE_ORDER'));
    } finally {
      this.isCompletingOrder = false;
    }
  }

  /**
   * Builds the receipt payload and posts it to POST /api/print/receipt.
   * Reads printer settings from localStorage key `printer_settings`.
   */
  private async sendPrintReceipt(
    orderId: string,
    cart: CartStateModel,
    paidAmount: number,
    paymentMethod: string
  ): Promise<void> {
    // ── Org / printer info from localStorage ────────────────────────────────
    const decoded = (() => {
      try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
    })();
    const printerSettings = (() => {
      try { return JSON.parse(localStorage.getItem('printer_settings') ?? '{}'); } catch { return {}; }
    })();
    const session = this.sessionService.getActiveSession();

    const orgId = parseInt(decoded?.organization_id ?? '1', 10);
    const cashierName = session?.cashier_name ?? decoded?.name ?? 'Cashier';
    const terminalName = session?.terminal_name ?? localStorage.getItem('terminal_name') ?? 'T-01';
    const customerName = cart.customer?.name ?? 'Walk-in';

    // ── Printer config ───────────────────────────────────────────────────────
    const printer = {
      mode: printerSettings?.mode ?? 'usb',
      printer_name: printerSettings?.printer_name ?? 'POS-Receipt',
    };

    // ── Receipt items ────────────────────────────────────────────────────────
    const items = (cart.items ?? []).map(item => ({
      name: item.name,
      qty: item.quantity,
      price: item.price,
    }));

    // ── Totals ───────────────────────────────────────────────────────────────
    const total = cart.totalAmount ?? 0;
    const taxAmount = cart.taxAmount ?? 0;
    const subtotal = cart.subTotal ?? 0;
    const taxRate = subtotal > 0 ? taxAmount / subtotal : 0;
    const discountAmount = cart.discount ? (subtotal * cart.discount) / 100 : 0;

    const payload = {
      org_id: orgId,
      printer,
      receipt: {
        receipt_number: orderId,
        cashier: cashierName,
        terminal: terminalName,
        customer: customerName,
        items,
        discount: discountAmount,
        tax_rate: taxRate,
        paid: paidAmount,
        payment_method: paymentMethod.toUpperCase(),
        currency: localStorage.getItem('currency_code') || decoded?.currency_code || '',
        barcode: orderId,
      },
    };

    console.log('🖨️ Sending print receipt payload:', payload);
    await this.printerService.printReceipt(payload);
  }



  getPaymentIcon(option: any): string {
    return option.icon || 'fa-money-bill';
  }

  getPaymentName(option: any): string {
    return option.name || 'Unknown';
  }

  private getErrorMessage(err: any, fallbackKey: string): string {
    const serverMsg = err?.error?.message;
    if (serverMsg) {
      if (this.translate.currentLang === 'ar') {
        const lower = serverMsg.toLowerCase();
        if (lower.includes('stock') || lower.includes('insufficient')) return 'الكمية المطلوبة غير متوفرة في المخزون';
        if (lower.includes('session')) return 'جلسة أمين الصندوق غير نشطة أو مغلقة';
        if (lower.includes('customer')) return 'يرجى تحديد عميل أولاً';
        if (lower.includes('cart')) return 'حدث خطأ في السلة أو السلة غير موجودة';
        return 'فشل الاتصال بالخادم. يرجى المحاولة مرة أخرى.';
      }
      return serverMsg;
    }
    return this.translate.instant(fallbackKey);
  }
}
