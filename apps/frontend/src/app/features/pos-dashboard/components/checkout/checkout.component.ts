import { CommonModule } from '@angular/common';
import { Component, OnInit, OnDestroy, HostListener, inject, ChangeDetectorRef } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Store } from '@ngxs/store';
import { CartState } from '../../../../core/store/cart/cart.state';
import { CartStateModel } from '../../../../core/store/cart/cart.model';
import { ClearCart, SetOrderId, SetCartNotes } from '../../../../core/store/cart/cart.actions';
import { ClearRestaurantOrder } from '../../../../core/store/restaurant/restaurant-order.actions';
import { Subject, takeUntil, firstValueFrom } from 'rxjs';
import { StoreService } from '../../../../core/services/store.service';
import { CartApiService, OrderPaymentLegPayload } from '../../../../core/services/cart-api.service';
import { ToastrService } from 'ngx-toastr';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { ReceiptPrinterService } from '../../../../core/services/receipt-printer.service';
import { CustomerDisplayService } from '../../../../core/services/customer-display.service';
import { GeideaRecoveryModalComponent } from './geidea-recovery-modal.component';
import { GeideaPaymentService, GeideaTransactionResult } from '../../../../core/services/geidea-payment.service';
import { HeaderService } from '../../../../core/services/header.service';
import { NavPermissionService } from '../../../../core/services/nav-permission.service';
import { OrderQrService } from '../../../../core/services/order-qr.service';
import { CurrencyService } from '../../../../core/services/currency.service';

@Component({
  selector: 'app-checkout',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, GeideaRecoveryModalComponent],
  templateUrl: './checkout.component.html'
})
export class CheckoutComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  private readonly cdr = inject(ChangeDetectorRef);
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

  // Payment mode: Cash or Card (with separate Cash + multi-Card splitting)
  public activePaymentTab: 'cash' | 'card' = 'cash';
  public cardSplits: Array<{
    id: string;
    name: string;
    amount: number;
    amountStr: string;
    status: 'pending' | 'approved' | 'failed';
    geideaResult?: GeideaTransactionResult | null;
    geideaPaymentId?: string;
  }> = [];
  public activeCardIndex: number = 0;
  public cardCapWarning: string = '';
  public cashEditedByUser: boolean = false;
  public paidCashSplits: Array<{ id: string; name: string; amount: number; status: 'approved' }> = [];

  // Sequential Payment Stepper state (Cards first, Cash always final when > 0)
  public splitPayments: Array<{
    methodId: string | number;
    name: string;
    amount: number;
    icon: string;
    status: 'pending' | 'approved' | 'failed';
    isCard: boolean;
    cardIndex?: number;
    geideaResult?: GeideaTransactionResult | null;
    geideaPaymentId?: string;
  }> = [];
  public selectedSplitMethod: any = null;
  public splitAmountInput: string = '';
  public editingSplitPaymentIndex: number | null = null;
  private replaceSplitAmountOnNextDigit = false;
  private stepperJumpTargetIndex: number | null = null;

  // Suspend Order Modal State
  public showSuspendModal: boolean = false;
  public suspendRemarks: string = '';
  public isSuspending: boolean = false;

  // Geidea Local ECR Terminal State
  public isProcessingCard: boolean = false;
  public geideaActiveAmount: number = 0;
  private cardCancel$ = new Subject<void>();
  private isCardCancelled: boolean = false;

  // Horizontal Split Payment Stepper Overlay State
  public showSplitStepperOverlay: boolean = false;
  public splitStepperActiveIndex: number = 0;
  public splitStepperStage: 'processing' | 'transitioning' | 'cash_confirm' | 'summary' | 'failed' = 'processing';
  public splitStepperMessage: string = '';
  public splitStepperSubMessage: string = '';
  private splitStepperActionResolver: ((action: 'confirm' | 'switch_to_card' | 'jump' | 'cancel') => void) | null = null;
  private splitFailedActionResolver: ((action: 'retry' | 'switch_to_cash' | 'next' | 'jump' | 'cancel') => void) | null = null;
  public geideaCountdown: number = 90;
  public geideaCountdownTimer: any = null;
  public geideaStatusMessage: string = '';
  public geideaStatusArabic: string = '';
  public showGeideaRecoveryModal: boolean = false;
  public geideaPaymentContext: any = null;
  public geideaLastResult: GeideaTransactionResult | null = null;
  public geideaErrorMessage: string = '';

  constructor(
    private store: Store,
    private router: Router,
    private storeService: StoreService,
    private cartApi: CartApiService,
    private toasty: ToastrService,
    private sessionService: CashierSessionService,
    private http: HttpClient,
    private translate: TranslateService,
    private printerService: ReceiptPrinterService,
    private customerDisplayService: CustomerDisplayService,
    private geideaService: GeideaPaymentService,
    private headerService: HeaderService,
    private navPermission: NavPermissionService,
    private orderQrService: OrderQrService
  ) {}

  get isRefundMode(): boolean {
    return this.getTotal() < 0;
  }

  get refundDue(): number {
    return Math.abs(this.getTotal());
  }

  get displaySubtotal(): number {
    if (!this.cart) return 0;
    const returnItems = (this.cart.items || []).filter(i => i.isReturn);
    const salesItems = (this.cart.items || []).filter(i => !i.isReturn);
    if (returnItems.length > 0 && salesItems.length === 0) {
      const returnSub = returnItems.reduce((sum, i: any) => sum + (i.subtotal !== undefined ? i.subtotal : (i.price * i.quantity)), 0);
      return returnSub;
    }
    return Math.abs(this.cart.subTotal ?? 0);
  }

  ngOnInit(): void {
    // Subscribe to cart
    this.store
      .select(CartState.selectCart)
      .pipe(takeUntil(this.destroy$))
      .subscribe((cart) => {
        this.cart = cart;
        this.calculateQuickCashAmounts();
        if (this.isRefundMode && (!this.amountTendered || parseFloat(this.amountTendered) <= 0)) {
          this.amountTendered = this.refundDue.toFixed(2);
        }
        this.calculateChange();
      });

    // Subscribe to payment options
    this.storeService.paymentOptions$
      .pipe(takeUntil(this.destroy$))
      .subscribe((options) => {
        const fallbackOptions = [
          { id: 'cash', name: 'Cash', icon: 'fa-money-bill-wave' },
          { id: 'credit_card', name: 'Credit Card', icon: 'fa-credit-card' },
          { id: 'debit_card', name: 'Debit Card', icon: 'fa-credit-card' },
          { id: 'loyalty_points', name: 'Loyalty Points', icon: 'fa-star' },
          { id: 'split_payment', name: 'Split Payment', icon: 'fa-columns' }
        ];

        if (options && options.length > 0) {
          this.paymentOptions = [...options];
        } else {
          this.paymentOptions = fallbackOptions;
        }

        // Auto-select Cash as default
        const cashOption = this.paymentOptions.find((o: any) => o.name.toLowerCase() === 'cash');
        if (cashOption) {
          this.selectedPaymentMethod = cashOption;
        } else if (this.paymentOptions.length > 0) {
          this.selectedPaymentMethod = this.paymentOptions[0];
        }
        this.activePaymentTab = 'cash';
        const due = this.isRefundMode ? this.refundDue : this.getTotal();
        if (!this.amountTendered && due > 0) {
          this.amountTendered = due.toFixed(2);
        }
        this.calculateChange();
      });

    // Subscribe to Geidea terminal status events
    this.geideaService.status$
      .pipe(takeUntil(this.destroy$))
      .subscribe((ev) => {
        if (ev) {
          this.geideaStatusMessage = ev.message_en;
          this.geideaStatusArabic = ev.message_ar;
        }
      });
  }

  ngOnDestroy(): void {
    this.stopGeideaCountdown();
    this.destroy$.next();
    this.destroy$.complete();
  }

  getTaxRate(): number {
    return this.DEFAULT_TAX_RATE;
  }

  calculateTax(): number {
    if (!this.cart) return 0;
    return Math.max(0, this.cart.taxAmount ?? 0);
  }

  /** Returns the grand total (server-accurate after refresh, optimistic before) */
  getTotal(): number {
    if (!this.cart) return 0;
    const returnItems = (this.cart.items || []).filter(i => i.isReturn);
    const salesItems = (this.cart.items || []).filter(i => !i.isReturn);
    if (returnItems.length > 0 && salesItems.length === 0) {
      const returnTotal = returnItems.reduce((sum, i: any) => sum + (i.totalAmount !== undefined ? i.totalAmount : (i.price * i.quantity)), 0);
      return -returnTotal;
    }
    return this.cart.totalAmount ?? 0;
  }

  hasDiscount(): boolean {
    return !!(
      this.cart &&
      ((this.cart.discount && this.cart.discount > 0) ||
        (this.cart.discountAmount && this.cart.discountAmount > 0))
    );
  }

  calculateDiscount(): number {
    if (!this.cart) return 0;
    if (this.cart.discountAmount && this.cart.discountAmount > 0) {
      return this.cart.discountAmount;
    }
    if (!this.cart.discount) return 0;
    return (this.cart.subTotal * this.cart.discount) / 100;
  }

  calculateQuickCashAmounts(): void {
    if (!this.cart) return;

    if (this.isRefundMode) {
      const refund = this.refundDue;
      const exact = parseFloat(refund.toFixed(2));
      const rounded = Math.ceil(refund);
      const amounts = [exact];
      if (rounded > exact) {
        amounts.push(rounded);
      }
      this.quickCashAmounts = amounts;
      return;
    }

    const total = this.getTotal();
    const exactAmount = Math.ceil(total);

    this.quickCashAmounts = [
      exactAmount,
      Math.ceil(total / 50) * 50,
      Math.ceil(total / 100) * 100,
      Math.ceil(total / 100) * 100 + 100,
    ].filter((v, i, a) => a.indexOf(v) === i);
  }

  parseAmount(val: string): number {
    return parseFloat(val) || 0;
  }

  isPartialPaymentSelected(): boolean {
    if (!this.selectedPaymentMethod) return false;
    const id = String(this.selectedPaymentMethod.id).toLowerCase();
    const name = String(this.selectedPaymentMethod.name || '').toLowerCase();
    return id.includes('partial') || name.includes('partial') || id.includes('split') || name.includes('split');
  }

  isCardPayment(method: any): boolean {
    if (!method) return false;
    const id = String(method.id || '').toLowerCase();
    const name = String(method.name || '').toLowerCase();
    return id.includes('card') || id.includes('mada') || id.includes('debit') || id.includes('credit') || id === 'eft' ||
           name.includes('card') || name.includes('mada') || name.includes('debit') || name.includes('credit') || name === 'eft';
  }

  getAvailableSplitMethods(): any[] {
    return this.paymentOptions.filter((opt: any) => {
      const id = String(opt.id).toLowerCase();
      const name = String(opt.name || '').toLowerCase();
      return !id.includes('partial') && !name.includes('partial') && !id.includes('split') && !name.includes('split');
    });
  }

  selectPaymentMethod(option: any): void {
    this.selectedPaymentMethod = option;
    if (this.isPartialPaymentSelected()) {
      const available = this.getAvailableSplitMethods();
      if (available.length > 0 && !this.selectedSplitMethod) {
        this.selectedSplitMethod = available[0];
      }
      const remaining = this.getRemainingBalance();
      this.splitAmountInput = remaining > 0 ? remaining.toFixed(2) : '';
    } else if (this.editingSplitPaymentIndex !== null) {
      this.cancelEditSplitPayment();
    }
    this.calculateChange();
  }

  isPaymentMethodSelected(option: any): boolean {
    return this.selectedPaymentMethod?.id === option.id;
  }

  selectPaymentTab(tab: 'cash' | 'card'): void {
    this.activePaymentTab = tab;
    this.cardCapWarning = '';
    const due = this.isRefundMode ? this.refundDue : this.getTotal();

    if (tab === 'cash') {
      const cashOpt = this.paymentOptions.find((o: any) => String(o.name || '').toLowerCase().includes('cash'));
      if (cashOpt) this.selectedPaymentMethod = cashOpt;
      if (!this.cashEditedByUser && this.getTotalCardPaid() === 0 && (!this.amountTendered || parseFloat(this.amountTendered) === 0)) {
        this.amountTendered = due > 0 ? due.toFixed(2) : '';
      }
    } else {
      const cardOpt = this.paymentOptions.find((o: any) => this.isCardPayment(o));
      if (cardOpt) this.selectedPaymentMethod = cardOpt;
      if (this.cardSplits.length === 0) {
        if (!this.cashEditedByUser) {
          this.amountTendered = '';
        }
        const initialCardAmt = Math.max(0, Number((due - this.getTotalCashPaid()).toFixed(2)));
        this.cardSplits.push({
          id: `card-${Date.now()}-1`,
          name: 'Card 1',
          amount: initialCardAmt,
          amountStr: initialCardAmt.toFixed(2),
          status: 'pending',
        });
        this.activeCardIndex = 0;
      }
    }
    this.calculateChange();
  }

  getTotalPendingCash(): number {
    return parseFloat(this.amountTendered) || 0;
  }

  getTotalPaidCash(): number {
    return this.paidCashSplits.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  }

  getTotalCashPaid(): number {
    return Number((this.getTotalPendingCash() + this.getTotalPaidCash()).toFixed(2));
  }

  getTotalCardPaid(): number {
    return this.cardSplits.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  }

  getTotalAllPaid(): number {
    return Number((this.getTotalCashPaid() + this.getTotalCardPaid()).toFixed(2));
  }

  getRemainingUnpaid(): number {
    const due = this.isRefundMode ? this.refundDue : this.getTotal();
    return Math.max(0, Number((due - this.getTotalAllPaid()).toFixed(2)));
  }

  getActiveCardMaxAllowed(index: number = this.activeCardIndex): number {
    const due = this.isRefundMode ? this.refundDue : this.getTotal();
    const cash = this.getTotalCashPaid();
    const hasShiftTarget = index + 1 < this.cardSplits.length && this.cardSplits[index + 1].status !== 'approved';
    let otherCards = 0;
    for (let i = 0; i < this.cardSplits.length; i++) {
      if (i === index) continue;
      if (hasShiftTarget && i === index + 1) continue;
      otherCards += Number(this.cardSplits[i].amount) || 0;
    }
    return Math.max(0, Number((due - cash - otherCards).toFixed(2)));
  }

  private getNextCardName(): string {
    let num = 1;
    const existing = new Set(this.cardSplits.map(c => c.name.trim().toLowerCase()));
    while (existing.has(`card ${num}`)) {
      num++;
    }
    return `Card ${num}`;
  }

  addCardSplit(): void {
    const idx = this.cardSplits.length + 1;
    const remaining = this.getRemainingUnpaid();
    this.cardSplits.push({
      id: `card-${Date.now()}-${idx}`,
      name: this.getNextCardName(),
      amount: remaining,
      amountStr: remaining.toFixed(2),
      status: 'pending',
    });
    this.activeCardIndex = this.cardSplits.length - 1;
    this.cardCapWarning = '';
    this.calculateChange();
  }

  selectCardSplit(index: number): void {
    if (index >= 0 && index < this.cardSplits.length) {
      this.activeCardIndex = index;
      this.cardCapWarning = '';
    }
  }

  removeCardSplit(index: number): void {
    if (index < 0 || index >= this.cardSplits.length) return;
    if (this.cardSplits[index].status === 'approved') {
      this.toasty.warning('Cannot remove an already approved card payment leg.');
      return;
    }
    this.cardSplits.splice(index, 1);
    if (this.activeCardIndex >= this.cardSplits.length) {
      this.activeCardIndex = Math.max(0, this.cardSplits.length - 1);
    }
    this.cardCapWarning = '';
    this.calculateChange();
  }

  onCashInputChange(raw: string): void {
    this.cashEditedByUser = true;
    const sanitized = raw.replace(/[^0-9.]/g, '');
    const parts = sanitized.split('.');
    this.amountTendered = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : sanitized;
    this.calculateChange();
  }

  onCardInputChange(raw: string): void {
    const card = this.cardSplits[this.activeCardIndex];
    if (!card || card.status === 'approved') return;
    const sanitized = raw.replace(/[^0-9.]/g, '');
    const parts = sanitized.split('.');
    const clean = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : sanitized;
    this.applyActiveCardAmountString(clean);
  }

  private applyActiveCardAmountString(nextStr: string): void {
    const card = this.cardSplits[this.activeCardIndex];
    if (!card || card.status === 'approved') return;

    const maxAllowed = this.getActiveCardMaxAllowed(this.activeCardIndex);
    const parsed = parseFloat(nextStr) || 0;

    if (parsed > maxAllowed + 0.001) {
      card.amount = maxAllowed;
      card.amountStr = maxAllowed.toFixed(2);
      this.cardCapWarning = this.translate.instant('POS.CHECKOUT.CARD_CAP_WARNING', {
        currency: this.currencyService.currency(),
        amount: maxAllowed.toFixed(2),
      });
    } else {
      card.amount = parsed;
      card.amountStr = nextStr;
      this.cardCapWarning = '';
    }

    // Shift remaining unpaid balance to the next pending card if present
    if (this.activeCardIndex + 1 < this.cardSplits.length) {
      const nextCard = this.cardSplits[this.activeCardIndex + 1];
      if (nextCard && nextCard.status !== 'approved') {
        const due = this.isRefundMode ? this.refundDue : this.getTotal();
        const cash = this.getTotalCashPaid();
        let otherCards = 0;
        for (let i = 0; i < this.cardSplits.length; i++) {
          if (i === this.activeCardIndex + 1) continue;
          otherCards += Number(this.cardSplits[i].amount) || 0;
        }
        const shifted = Math.max(0, Number((due - cash - otherCards).toFixed(2)));
        nextCard.amount = shifted;
        nextCard.amountStr = shifted.toFixed(2);
      }
    }

    this.calculateChange();
  }

  clearActiveInput(): void {
    this.cardCapWarning = '';
    if (this.activePaymentTab === 'cash') {
      this.cashEditedByUser = true;
      this.amountTendered = '';
      this.calculateChange();
    } else {
      this.applyActiveCardAmountString('0.00');
    }
  }

  useRemainingForActiveInput(): void {
    this.cardCapWarning = '';
    const due = this.isRefundMode ? this.refundDue : this.getTotal();
    if (this.activePaymentTab === 'cash') {
      this.cashEditedByUser = true;
      const rem = Math.max(0, Number((due - this.getTotalCardPaid()).toFixed(2)));
      this.amountTendered = rem.toFixed(2);
      this.calculateChange();
    } else {
      const maxAllowed = this.getActiveCardMaxAllowed(this.activeCardIndex);
      this.applyActiveCardAmountString(maxAllowed.toFixed(2));
    }
  }

  addSplitPayment(): void {
    const amount = parseFloat(this.splitAmountInput) || 0;
    if (amount <= 0) {
      this.toasty.warning(this.translate.instant('POS.TOAST.AMOUNT_LESS_THAN_TOTAL'));
      return;
    }
    if (!this.selectedSplitMethod) {
      const available = this.getAvailableSplitMethods();
      if (available.length > 0) {
        this.selectedSplitMethod = available[0];
      } else {
        return;
      }
    }

    if (this.editingSplitPaymentIndex !== null) {
      const current = this.splitPayments[this.editingSplitPaymentIndex];
      if (!current || current.status === 'approved') {
        this.cancelEditSplitPayment();
        return;
      }
      if (amount > this.getRemainingBalance() + current.amount + 0.005) {
        this.toasty.warning(this.translate.instant('POS.TOAST.AMOUNT_LESS_THAN_TOTAL'));
        return;
      }
      this.splitPayments[this.editingSplitPaymentIndex] = {
        ...current,
        methodId: this.selectedSplitMethod.id,
        name: this.selectedSplitMethod.name,
        amount,
        icon: this.getPaymentIcon(this.selectedSplitMethod),
        status: 'pending',
        geideaResult: null,
        geideaPaymentId: undefined,
      };
      this.editingSplitPaymentIndex = null;
      this.replaceSplitAmountOnNextDigit = false;
    } else {
      this.splitPayments.push({
        methodId: this.selectedSplitMethod.id,
        name: this.selectedSplitMethod.name,
        amount,
        icon: this.getPaymentIcon(this.selectedSplitMethod),
        status: 'pending',
        isCard: this.isCardPayment(this.selectedSplitMethod),
      });
    }

    const remaining = this.getRemainingBalance();
    this.splitAmountInput = remaining > 0 ? remaining.toFixed(2) : '';
    this.calculateChange();
  }

  editSplitPayment(index: number): void {
    const split = this.splitPayments[index];
    if (!split || split.status === 'approved' || this.isProcessingCard || this.isCompletingOrder) return;

    this.editingSplitPaymentIndex = index;
    this.selectedSplitMethod = this.getAvailableSplitMethods().find(
      method => String(method.id) === String(split.methodId)
    ) || { id: split.methodId, name: split.name };
    this.splitAmountInput = split.amount.toFixed(2);
    this.replaceSplitAmountOnNextDigit = true;
  }

  cancelEditSplitPayment(): void {
    this.editingSplitPaymentIndex = null;
    this.replaceSplitAmountOnNextDigit = false;
    const remaining = this.getRemainingBalance();
    this.splitAmountInput = remaining > 0 ? remaining.toFixed(2) : '';
  }

  removeSplitPayment(index: number): void {
    if (index >= 0 && index < this.splitPayments.length) {
      if (this.splitPayments[index].status === 'approved') {
        this.toasty.warning('Cannot remove an already approved card payment leg.');
        return;
      }
      if (this.editingSplitPaymentIndex === index) {
        this.editingSplitPaymentIndex = null;
        this.replaceSplitAmountOnNextDigit = false;
      } else if (this.editingSplitPaymentIndex !== null && this.editingSplitPaymentIndex > index) {
        this.editingSplitPaymentIndex--;
      }
      this.splitPayments.splice(index, 1);
      const remaining = this.getRemainingBalance();
      this.splitAmountInput = remaining > 0 ? remaining.toFixed(2) : '';
      this.calculateChange();
    }
  }

  getTotalSplitPaid(): number {
    return this.splitPayments.reduce((sum, item) => sum + item.amount, 0);
  }

  getRemainingBalance(): number {
    const total = this.isRefundMode ? this.refundDue : this.getTotal();
    const splitPaid = this.getTotalSplitPaid();
    return Math.max(0, total - splitPaid);
  }

  fillRemainingSplitAmount(): void {
    const editingAmount = this.editingSplitPaymentIndex === null
      ? 0
      : this.splitPayments[this.editingSplitPaymentIndex]?.amount || 0;
    this.splitAmountInput = (this.getRemainingBalance() + editingAmount).toFixed(2);
    this.replaceSplitAmountOnNextDigit = false;
  }

  @HostListener('document:keydown', ['$event'])
  handleKeyboardInput(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return;
    }

    const key = event.key;

    if ((key >= '0' && key <= '9') || key === '.') {
      event.preventDefault();
      this.addDigit(key);
    } else if (key === 'Backspace' || key === 'Delete') {
      event.preventDefault();
      this.clearAmount();
    } else if (key === 'Enter') {
      event.preventDefault();
      if (this.isPartialPaymentSelected()) {
        const remaining = this.getRemainingBalance();
        const inputAmount = parseFloat(this.splitAmountInput) || 0;
        if (inputAmount > 0) {
          this.addSplitPayment();
        } else if (remaining <= 0) {
          this.completeOrder();
        }
      } else {
        this.completeOrder();
      }
    }
  }

  addDigit(digit: string): void {
    if (this.activePaymentTab === 'card' && this.cardSplits[this.activeCardIndex]) {
      const card = this.cardSplits[this.activeCardIndex];
      if (card.status === 'approved') return;
      let current = card.amountStr ?? '';
      if (current === '0.00' || current === '0') {
        current = digit === '.' ? '0.' : digit;
      } else if (digit === '.' && current.includes('.')) {
        return;
      } else {
        current += digit;
      }
      this.applyActiveCardAmountString(current);
    } else {
      this.cashEditedByUser = true;
      if (digit === '.' && this.amountTendered.includes('.')) return;
      if (this.amountTendered === '0' && digit !== '.') {
        this.amountTendered = digit;
      } else {
        this.amountTendered += digit;
      }
      this.calculateChange();
    }
  }

  clearAmount(): void {
    if (this.activePaymentTab === 'card' && this.cardSplits[this.activeCardIndex]) {
      const card = this.cardSplits[this.activeCardIndex];
      if (card.status === 'approved') return;
      const current = card.amountStr ?? '';
      const next = current.length > 1 ? current.slice(0, -1) : '0.00';
      this.applyActiveCardAmountString(next);
    } else {
      this.cashEditedByUser = true;
      if (this.amountTendered.length > 0) {
        this.amountTendered = this.amountTendered.slice(0, -1);
      }
      this.calculateChange();
    }
  }

  setQuickCash(amount: number): void {
    this.cashEditedByUser = true;
    this.amountTendered = amount.toFixed(2);
    this.calculateChange();
  }

  calculateChange(): void {
    if (this.isRefundMode) {
      const tendered = this.getTotalAllPaid();
      this.changeDue = Number((tendered - this.refundDue).toFixed(2));
      return;
    }

    const total = this.getTotal();
    const totalPaid = this.getTotalAllPaid();
    this.changeDue = Number((totalPaid - total).toFixed(2));
  }

  private navigateAfterCheckout(): void {
    const isRestaurant = this.storeService.isRestaurantMode() || !!this.cart?.tableId;
    if (isRestaurant) {
      this.store.dispatch(new ClearRestaurantOrder());
      this.router.navigate(['/dashboard/restaurant-tables']);
    } else {
      this.router.navigate(['/dashboard/items-grid']);
    }
  }

  openSuspendModal(): void {
    this.suspendRemarks = '';
    this.showSuspendModal = true;
  }

  closeSuspendModal(): void {
    this.showSuspendModal = false;
  }

  async confirmSuspend(): Promise<void> {
    const cartId = this.cart?.cartId;
    const orderId = this.cart?.orderId;
    if (!cartId) {
      this.toasty.warning(this.translate.instant('POS.TOAST.CART_NOT_INITIALIZED'));
      return;
    }

    this.isSuspending = true;
    try {
      const remarks = this.suspendRemarks.trim();

      // 1. Reopen the cart on backend via API (no payload)
      await this.cartApi.reopenCart(cartId);

      // 2. Save remarks locally to localStorage
      if (remarks) {
        localStorage.setItem(`cart_remarks_${cartId}`, remarks);
      } else {
        localStorage.removeItem(`cart_remarks_${cartId}`);
      }

      // 3. Update store notes & reset order ID
      this.store.dispatch(new SetCartNotes(remarks));
      this.store.dispatch(new SetOrderId(null));

      // 4. Schedule cart refresh to sync fresh status in store
      this.cartApi.scheduleCartRefresh(cartId, this.store);
      this.toasty.success(this.translate.instant('POS.TOAST.ORDER_SUSPENDED') || 'Order suspended and cart unlocked.');

      // 4. Navigate back to cart view
      this.showSuspendModal = false;
      this.navigateAfterCheckout();
    } catch (err: any) {
      console.error('❌ Failed to suspend order:', err);
      this.toasty.error(this.getErrorMessage(err, 'POS.TOAST.FAIL_SUSPEND') || 'Failed to suspend order.');
    } finally {
      this.isSuspending = false;
    }
  }

  async completeOrder(): Promise<void> {
    if (this.editingSplitPaymentIndex !== null) {
      this.toasty.warning(this.translate.instant('POS.CHECKOUT.FINISH_SPLIT_EDIT'));
      return;
    }
    if (this.isCompletingOrder) return;
    this.isCompletingOrder = true;
    try {
      if (!this.navPermission.canProcessSales()) {
        this.toasty.error(this.translate.instant('POS.CHECKOUT.NO_SALE_PERMISSION'));
        return;
      }

      let validatedSession: any = null;
      try {
        // Recheck with the server immediately before charging; local storage
        // and a session confirmed earlier in this app lifetime are not enough.
        validatedSession = await this.sessionService.fetchActiveSession();
      } catch (error) {
        console.error('Could not validate cashier session before checkout:', error);
      }

      if (!validatedSession?.id || !this.sessionService.hasActiveSession()) {
        if (this.navPermission.canOpenSession()) {
          this.toasty.warning(this.translate.instant('POS.CHECKOUT.SESSION_REQUIRED'));
          this.headerService.requestOpenSessionModal();
        } else {
          this.toasty.error(this.translate.instant('POS.CHECKOUT.NO_OPEN_SESSION_NO_PERM'));
        }
        return;
      }

      await this.completeOrderAfterSessionValidation();
    } finally {
      this.isCompletingOrder = false;
    }
  }

  private async completeOrderAfterSessionValidation(): Promise<void> {
    const total = this.getTotal();
    const cashPaid = this.getTotalCashPaid();
    const activeCards = this.cardSplits.filter(c => (Number(c.amount) || 0) > 0);
    const totalPaid = this.getTotalAllPaid();

    if (this.isRefundMode) {
      if (totalPaid < this.refundDue) {
        this.toasty.warning(this.translate.instant('POS.CHECKOUT.INSUFFICIENT'));
        return;
      }
    } else if (totalPaid < total - 0.005) {
      this.toasty.warning(this.translate.instant('POS.TOAST.AMOUNT_LESS_THAN_TOTAL'));
      return;
    }

    const orderId = this.cart?.orderId;
    if (!orderId) {
      console.error('Cannot complete transaction: no persisted order ID is present in cart state.');
      this.toasty.error(this.translate.instant('POS.CHECKOUT.ORDER_NOT_SAVED'));
      return;
    }

    const posTransactionId = (localStorage.getItem('pos_transaction_id') || '').trim();
    const hasCards = activeCards.length > 0;

    if (hasCards && !this.isRefundMode && !this.geideaService.isWails() && !posTransactionId) {
      this.toasty.error(this.translate.instant('POS.CHECKOUT.NO_POS_TXN_ID'));
      return;
    }

    const isSplitSequence = activeCards.length > 1 || (activeCards.length >= 1 && cashPaid > 0);
    let paymentMethod = 'cash';
    if (isSplitSequence) {
      paymentMethod = 'partial';
    } else if (hasCards) {
      paymentMethod = 'card';
    }

    const settledAmount = this.isRefundMode ? this.refundDue : total;
    const tenderedVal = this.isRefundMode ? this.refundDue : totalPaid;
    const changeVal = Math.max(this.changeDue, 0);
    const isCashPayment = cashPaid > 0;
    const netDrawerDelta = this.isRefundMode
      ? (isCashPayment ? -this.refundDue : 0)
      : (isCashPayment ? Math.max(cashPaid - changeVal, 0) : 0);

    let cardTxResult: GeideaTransactionResult | null = null;

    if (hasCards) {
      const shouldRunStepper = this.splitStepperStage !== 'summary' || !this.allSplitStepsApproved;
      if (shouldRunStepper) {
        // Build sequential steps: all Cards first, paid Cash, then pending Cash final
        this.splitPayments = activeCards.map((c, idx) => ({
          methodId: 'card',
          name: c.name || `Card ${idx + 1}`,
          amount: Number(c.amount),
          icon: 'fa-credit-card',
          status: c.status,
          isCard: true,
          cardIndex: idx,
          geideaResult: c.geideaResult,
          geideaPaymentId: c.geideaPaymentId,
        }));
        for (const paidCash of this.paidCashSplits) {
          this.splitPayments.push({
            methodId: 'cash',
            name: paidCash.name,
            amount: Number(paidCash.amount),
            icon: 'fa-money-bill-wave',
            status: 'approved',
            isCard: false,
          });
        }
        const pendingCash = this.getTotalPendingCash();
        if (pendingCash > 0) {
          this.splitPayments.push({
            methodId: 'cash',
            name: 'Cash',
            amount: Number(pendingCash.toFixed(2)),
            icon: 'fa-money-bill-wave',
            status: 'pending',
            isCard: false,
          });
        }

        const readyToComplete = await this.runSplitPaymentStepper(orderId, posTransactionId);
        if (!readyToComplete) {
          return;
        }
      }
      if (!this.allSplitStepsApproved) {
        this.toasty.warning(this.translate.instant('POS.CHECKOUT.MUST_COMPLETE_ALL_STEPS'));
        return;
      }
      this.showSplitStepperOverlay = false;
      this.splitStepperStage = 'processing';
      cardTxResult = this.splitPayments.find(l => l.geideaResult)?.geideaResult || null;
    }

    try {
      console.log(`🚀 Completing order #${orderId}...`);

      const paymentStatus = 'paid';
      const paymentGateway = !isSplitSequence && hasCards ? 'geidea_eft' : 'pos';
      const paymentsPayload: OrderPaymentLegPayload[] = this.splitPayments.length > 0
        ? this.splitPayments.map(leg => ({
            payment_id: leg.geideaPaymentId,
            payment_method: leg.isCard ? 'card' : 'cash',
            payment_gateway: leg.isCard ? 'geidea_eft' : 'pos',
            amount: leg.amount.toFixed(2),
            reference_number: leg.geideaResult?.rrn || undefined,
            rrn: leg.geideaResult?.rrn || undefined,
            auth_code: leg.geideaResult?.auth_code || undefined,
            card_scheme: leg.geideaResult?.card_scheme || undefined,
            masked_pan: leg.geideaResult?.card_number || undefined,
          }))
        : [{
            payment_method: 'cash',
            payment_gateway: 'pos',
            amount: settledAmount.toFixed(2),
          }];

      const paidAmount = totalPaid;

      await this.cartApi.completeOrder(
        orderId,
        paymentStatus,
        settledAmount,
        paymentMethod,
        paymentGateway,
        tenderedVal,
        changeVal,
        paymentsPayload
      );

      // Re-sync session summary from backend to keep drawer in sync
      const activeSession = this.sessionService.getActiveSession();
      if (activeSession?.id) {
        try {
          await this.sessionService.fetchSessionSummary(activeSession.id);
        } catch (err) {
          console.warn('⚠️ Could not refresh session summary after checkout:', err);
          if (isCashPayment && netDrawerDelta !== 0) {
            this.sessionService.adjustDrawerAmount(netDrawerDelta);
          }
        }
      } else if (isCashPayment && netDrawerDelta !== 0) {
        this.sessionService.adjustDrawerAmount(netDrawerDelta);
      }

      const successToast = this.isRefundMode
        ? this.translate.instant('POS.TOAST.REFUND_SUCCESS')
        : this.translate.instant('POS.TOAST.ORDER_SUCCESS');
      this.toasty.success(successToast);

      // Capture cart snapshot before clearing
      const cartSnapshot = { ...this.cart! };

      // Record any exchange return items against their original transaction in localStorage
      const returnCartItems = (cartSnapshot.items || []).filter(i => i.isReturn);
      if (returnCartItems.length > 0) {
        const txMap = new Map<number, typeof returnCartItems>();
        returnCartItems.forEach(item => {
          const tid = item.originalTransactionId || item.original_transaction_id;
          if (tid) {
            const numTid = Number(tid);
            if (!txMap.has(numTid)) txMap.set(numTid, []);
            txMap.get(numTid)!.push(item);
          }
        });

        if (txMap.size === 0) {
          const fallbackId = (this.cart as any)?.metadata?.original_transaction_id;
          if (fallbackId) {
            txMap.set(Number(fallbackId), returnCartItems);
          }
        }

        txMap.forEach((itemsForTxn, origTxnId) => {
          const returnSubtotal = itemsForTxn.reduce((acc, i) => acc + (i.subtotal !== undefined ? i.subtotal : (i.price * i.quantity)), 0);
          const returnTax = itemsForTxn.reduce((acc, i) => acc + (i.taxAmount !== undefined ? i.taxAmount : 0), 0);
          const returnTotal = itemsForTxn.reduce((acc, i) => acc + (i.totalAmount !== undefined ? i.totalAmount : (i.price * i.quantity)), 0);

          const formattedItems = itemsForTxn.map(item => ({
            product_id: item.product_id || item.productId,
            product_name: item.name,
            line_id: item.line_id,
            return_quantity: item.quantity,
            quantity: item.quantity,
            unit_price: item.price,
            condition: item.condition || 'good',
            reason: item.returnReason || 'Exchange',
            restock: item.restock !== undefined ? item.restock : true,
            subtotal: Number(returnSubtotal.toFixed(2)),
            tax_amount: Number(returnTax.toFixed(2)),
            total: Number(returnTotal.toFixed(2))
          }));

          const storageKey = `txn_returns_${origTxnId}`;
          try {
            const existing = JSON.parse(localStorage.getItem(storageKey) || '[]');
            const returnRecord = {
              returnReference: `EXC-${orderId || Date.now()}`,
              returnedAt: new Date().toISOString(),
              refundMethod: 'exchange',
              refundSubtotal: Number(returnSubtotal.toFixed(2)),
              refundTax: Number(returnTax.toFixed(2)),
              totalRefund: Number(returnTotal.toFixed(2)),
              items: formattedItems,
              notes: `[EXCHANGE] Linked to completed order #${orderId}`,
              updatedStatus: 'partially_refunded'
            };
            existing.push(returnRecord);
            localStorage.setItem(storageKey, JSON.stringify(existing));
            console.log(`✅ Persisted exchange return record for Bill #${origTxnId}:`, returnRecord);
          } catch (storageErr) {
            console.warn(`Could not save return record for Bill #${origTxnId}:`, storageErr);
          }
        });
      }

      // Notify customer display of completed order
      // Generate QR code for the order receipt and pass it to the display
      const decoded = (() => {
        try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
      })();
      const storeName = decoded?.org_name_en || decoded?.organization_name || '';
      const currency = localStorage.getItem('currency_code') || decoded?.currency_code || 'SAR';
      const storeId = Number(localStorage.getItem('store_id') || decoded?.store_id || 0) || 0;
      const isRestaurantOrder = Boolean(
        cartSnapshot?.orderType ||
        cartSnapshot?.tableName ||
        (localStorage.getItem('business_type') || '').toLowerCase().includes('restaurant') ||
        (localStorage.getItem('business_type') || '').toLowerCase().includes('cafe')
      );
      if (isRestaurantOrder) {
        const qrResult = await this.orderQrService.generateOrderTrackingQr(cartSnapshot, {
          paymentMethod: paymentMethod,
          currency: currency,
          storeName: storeName,
          storeId: storeId
        });
        this.customerDisplayService.broadcastOrderCompleted(cartSnapshot, qrResult.dataUrl, qrResult.mode);
      } else {
        const qrDataUrl = await this.orderQrService.generateOrderQr(cartSnapshot, {
          paymentMethod: paymentMethod,
          currency: currency,
          storeName: storeName
        });
        this.customerDisplayService.broadcastOrderCompleted(cartSnapshot, qrDataUrl, 'receipt');
      }

      // Clear cart state
      this.store.dispatch(new ClearCart());
      localStorage.removeItem('pos_transaction_id');

      // Fire print request (non-blocking)
      this.sendPrintReceipt(orderId, cartSnapshot, paidAmount, paymentMethod, isSplitSequence ? this.splitPayments : []).catch(err => {
        console.warn('⚠️ Print request failed (non-fatal):', err);
        this.toasty.warning(this.translate.instant('POS.TOAST.PRINT_FAILED'));
      });

      // If payment was made via Geidea card terminal, print official SAMA mada bilingual receipt
      if (cardTxResult) {
        try {
          const decoded = (() => {
            try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
          })();
          const madaReceiptData = {
            is_customer_copy: true,
            merchant_name_ar: decoded?.org_name_ar || decoded?.organization_name || 'متجر نيمبوس',
            merchant_name_en: decoded?.org_name_en || decoded?.organization_name || 'Nembus Store',
            address_ar: decoded?.address_ar || '',
            address_en: decoded?.address_en || '',
            phone: decoded?.phone || '',
            date_time: (cardTxResult as any).date_time || new Date().toLocaleString(),
            bank_id: (cardTxResult as any).bank_id || 'BSFB',
            terminal_id: (cardTxResult as any).terminal_id || '63450001',
            merchant_id: (cardTxResult as any).merchant_id || '450109003680',
            mcc: (cardTxResult as any).mcc || '5411',
            stan: (cardTxResult as any).stan || '000001',
            rrn: (cardTxResult as any).rrn || '',
            scheme_name: (cardTxResult as any).card_scheme || 'mada',
            tx_type_en: this.isRefundMode ? 'REFUND' : 'PURCHASE',
            tx_type_ar: this.isRefundMode ? 'استرجاع' : 'شراء',
            masked_card: (cardTxResult as any).card_number || '****',
            expiry_date: (cardTxResult as any).expiry_date || '',
            amount: (cardTxResult as any).amount || settledAmount,
            cashback_amount: (cardTxResult as any).cashback_amount || 0,
            status_en: 'APPROVED',
            status_ar: 'مقبولة',
            approval_code: (cardTxResult as any).auth_code || '',
            verification_en: 'CARDHOLDER PIN VERIFIED',
            verification_ar: 'تم التحقق من الرقم السري للعميل',
            card_entry_mode: (cardTxResult as any).card_entry_mode || 'CONTACTLESS',
            aid: (cardTxResult as any).aid || '',
            tvr: (cardTxResult as any).tvr || '',
            tsi: (cardTxResult as any).tsi || '',
            cryptogram: (cardTxResult as any).cryptogram || ''
          };
          this.geideaService.printMadaReceipt(madaReceiptData).catch(printErr => {
            console.warn('⚠️ Mada receipt print failed:', printErr);
          });
        } catch (printErr) {
          console.warn('⚠️ Mada receipt formatting failed:', printErr);
        }
      }

      // Navigate back to POS according to store mode
      this.navigateAfterCheckout();

    } catch (err: any) {
      console.error('❌ Complete order failed:', err);
      this.toasty.error(this.getErrorMessage(err, 'POS.TOAST.FAIL_COMPLETE_ORDER'));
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
    paymentMethod: string,
    splitPayments: Array<any> = []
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
      name: item.isReturn ? `[RETURN] ${item.name}` : item.name,
      qty: item.quantity,
      price: item.isReturn ? -item.price : item.price,
    }));

    // ── Totals ───────────────────────────────────────────────────────────────
    const total = cart.totalAmount ?? 0;
    const taxAmount = cart.taxAmount ?? 0;
    const subtotal = cart.subTotal ?? 0;
    const taxRate = subtotal > 0 ? taxAmount / subtotal : 0;
    const discountAmount = cart.discountAmount ?? (cart.discount ? (subtotal * cart.discount) / 100 : 0);

    const formattedPaymentMethod = splitPayments.length > 0
      ? `PARTIAL (${splitPayments.map(s => `${s.name}: ${s.amount.toFixed(2)}`).join(', ')})`
      : paymentMethod.toUpperCase();

    const payload = {
      org_id: orgId,
      printer,
      receipt: {
        receipt_number: orderId,
        sales_order_id: orderId,
        store_id: Number(localStorage.getItem('store_id') || 0),
        cashier: cashierName,
        terminal: terminalName,
        customer: customerName,
        items,
        discount: discountAmount,
        tax_rate: taxRate,
        paid: paidAmount,
        payment_method: formattedPaymentMethod,
        split_payments: splitPayments.map(s => ({ method: s.name, amount: s.amount })),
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

  private getGeideaPaymentError(err: any): string {
    const body = err?.error;
    const serverMessage = typeof body === 'string'
      ? body
      : body?.message
        ?? body?.error?.message
        ?? body?.error
        ?? body?.data?.message
        ?? body?.details;

    if (typeof serverMessage === 'string' && serverMessage.trim()) {
      return serverMessage.trim();
    }

    if (err?.status === 0) {
      return 'Could not reach the Geidea payment service. Check the network connection and try again.';
    }

    if (err?.status) {
      return `Geidea payment request failed (HTTP ${err.status}). Please try again or resolve the payment status before retrying.`;
    }

    return err?.message || 'Geidea payment failed. Please resolve the payment status before retrying.';
  }

  startGeideaCountdown(onTimeout?: () => void): void {
    this.geideaCountdown = 90;
    if (this.geideaCountdownTimer) {
      clearInterval(this.geideaCountdownTimer);
    }
    this.geideaCountdownTimer = setInterval(() => {
      this.geideaCountdown--;
      if (this.geideaCountdown <= 0) {
        clearInterval(this.geideaCountdownTimer);
        this.geideaCountdownTimer = null;
        if (onTimeout) onTimeout();
      }
    }, 1000);
  }

  stopGeideaCountdown(): void {
    if (this.geideaCountdownTimer) {
      clearInterval(this.geideaCountdownTimer);
      this.geideaCountdownTimer = null;
    }
  }

  async cancelCardPayment(): Promise<void> {
    this.isCardCancelled = true;
    this.geideaErrorMessage = this.translate.instant('POS.CHECKOUT.TXN_CANCELLED_USER');
    this.cardCancel$.next();
    this.stopGeideaCountdown();
    this.isProcessingCard = false;
    this.isCompletingOrder = false;
    this.cdr.detectChanges();

    if (this.geideaService.isWails()) {
      try {
        await this.geideaService.cancel();
        this.toasty.info(this.translate.instant('POS.CHECKOUT.TXN_CANCEL_REQUESTED'));
      } catch (err) {
        console.warn('Could not send cancel command:', err);
      }
    } else {
      this.toasty.info(this.translate.instant('POS.CHECKOUT.TXN_CANCELLED_TOAST'));
    }
  }

  async onGeideaResolved(res: any): Promise<void> {
    this.showGeideaRecoveryModal = false;
    this.toasty.success(this.translate.instant('POS.CHECKOUT.TXN_RESOLVED_TOAST'));
    if (res?.status === 'approved' || res?.resolution_type === 'manual_slip' || res?.resolution_type === 'query') {
      await this.completeOrder();
    }
  }

  async paySplitCardLeg(index: number): Promise<void> {
    if (this.isProcessingCard || this.isCompletingOrder) return;
    const leg = this.splitPayments[index];
    if (!leg || leg.status === 'approved') return;
    if (!this.isCardPayment({ id: leg.methodId, name: leg.name })) return;

    const orderId = this.cart?.orderId;
    if (!orderId) {
      this.toasty.error('This order has not been saved by the server yet.');
      return;
    }

    const posTransactionId = (localStorage.getItem('pos_transaction_id') || '').trim();
    if (!this.geideaService.isWails() && !posTransactionId) {
      this.toasty.error('No valid POS transaction ID was returned by checkout. Please restart checkout before taking card payment.');
      return;
    }

    const approved = await this.authorizeSplitCardLeg(index, orderId, posTransactionId, false);
    if (!approved) {
      this.toasty.warning('Card payment failed or cancelled. You can retry this card or remove it and pay with Cash.');
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  confirmSplitCashStep(): void {
    if (this.splitStepperActionResolver) {
      const resolve = this.splitStepperActionResolver;
      this.splitStepperActionResolver = null;
      resolve('confirm');
    }
  }

  switchCashStepToCard(): void {
    if (this.splitStepperActionResolver) {
      const resolve = this.splitStepperActionResolver;
      this.splitStepperActionResolver = null;
      resolve('switch_to_card');
    }
  }

  retryFailedCardStep(): void {
    this.showGeideaRecoveryModal = false;
    if (this.splitFailedActionResolver) {
      const resolve = this.splitFailedActionResolver;
      this.splitFailedActionResolver = null;
      resolve('retry');
    }
  }

  switchFailedCardToCash(): void {
    this.showGeideaRecoveryModal = false;
    if (this.splitFailedActionResolver) {
      const resolve = this.splitFailedActionResolver;
      this.splitFailedActionResolver = null;
      resolve('switch_to_cash');
    }
  }

  moveNextFromFailedStep(): void {
    this.showGeideaRecoveryModal = false;
    if (this.splitFailedActionResolver) {
      const resolve = this.splitFailedActionResolver;
      this.splitFailedActionResolver = null;
      resolve('next');
    }
  }

  closeSplitStepperOverlay(): void {
    if (this.splitStepperActionResolver) {
      const resolve = this.splitStepperActionResolver;
      this.splitStepperActionResolver = null;
      resolve('cancel');
    }
    if (this.splitFailedActionResolver) {
      const resolve = this.splitFailedActionResolver;
      this.splitFailedActionResolver = null;
      resolve('cancel');
    }
    this.stepperJumpTargetIndex = null;
    this.showSplitStepperOverlay = false;
    this.splitStepperStage = 'processing';
    this.isCompletingOrder = false;
  }

  jumpToStepperStep(index: number): void {
    const step = this.splitPayments[index];
    if (!step || step.status === 'approved') return;
    if (this.splitStepperStage === 'processing' || this.splitStepperStage === 'transitioning') return;

    this.showGeideaRecoveryModal = false;
    this.stepperJumpTargetIndex = index;

    if (this.splitFailedActionResolver) {
      const resolve = this.splitFailedActionResolver;
      this.splitFailedActionResolver = null;
      resolve('jump');
      return;
    }
    if (this.splitStepperActionResolver) {
      const resolve = this.splitStepperActionResolver;
      this.splitStepperActionResolver = null;
      resolve('jump');
      return;
    }
    if (this.splitStepperStage === 'summary') {
      const orderId = this.cart?.orderId;
      if (!orderId) return;
      const posTransactionId = (localStorage.getItem('pos_transaction_id') || '').trim();
      void this.runSplitPaymentStepper(orderId, posTransactionId);
    }
  }

  async completeRemainingFromSummary(): Promise<void> {
    this.showGeideaRecoveryModal = false;
    const orderId = this.cart?.orderId;
    if (!orderId) return;
    const posTransactionId = (localStorage.getItem('pos_transaction_id') || '').trim();
    await this.runSplitPaymentStepper(orderId, posTransactionId);
  }

  async retrySplitStepperFromFailed(): Promise<void> {
    this.retryFailedCardStep();
  }

  get allSplitStepsApproved(): boolean {
    return this.splitPayments.length > 0 && this.splitPayments.every(p => p.status === 'approved');
  }

  async confirmSplitSummaryAndComplete(): Promise<void> {
    if (this.isCompletingOrder) return;
    if (!this.allSplitStepsApproved) {
      this.toasty.warning(this.translate.instant('POS.CHECKOUT.MUST_COMPLETE_ALL_STEPS'));
      return;
    }
    this.isCompletingOrder = true;
    try {
      await this.completeOrderAfterSessionValidation();
    } finally {
      this.isCompletingOrder = false;
    }
  }

  private async runSplitPaymentStepper(
    orderId: string | number,
    posTransactionId: string
  ): Promise<boolean> {
    this.showSplitStepperOverlay = true;

    let i = this.stepperJumpTargetIndex !== null ? this.stepperJumpTargetIndex : 0;
    this.stepperJumpTargetIndex = null;

    while (i < this.splitPayments.length) {
      const leg = this.splitPayments[i];
      this.splitStepperActiveIndex = i;

      if (leg.status === 'approved') {
        i++;
        continue;
      }

      if (leg.isCard) {
        leg.status = 'pending';
        this.splitStepperStage = 'processing';
        this.splitStepperMessage = this.translate.instant('POS.CHECKOUT.STEP_PROCESSING_CARD', {
          current: i + 1,
          total: this.splitPayments.length,
          name: leg.name,
        });
        this.splitStepperSubMessage = this.translate.instant('POS.CHECKOUT.INSERT_SWIPE_TAP_CARD');

        const approved = await this.authorizeSplitCardLeg(i, orderId, posTransactionId, true);
        if (!approved) {
          this.splitStepperStage = 'failed';
          this.splitStepperMessage = this.translate.instant('POS.CHECKOUT.STEP_CARD_FAILED', { name: leg.name });
          this.splitStepperSubMessage = this.geideaErrorMessage || this.translate.instant('POS.CHECKOUT.STEP_CARD_FAILED_SUB');
          this.cdr.detectChanges();

          const decision = await new Promise<'retry' | 'switch_to_cash' | 'next' | 'jump' | 'cancel'>(resolve => {
            this.splitFailedActionResolver = resolve;
          });

          if (decision === 'cancel') {
            return false;
          }
          if (decision === 'jump' && this.stepperJumpTargetIndex !== null) {
            i = this.stepperJumpTargetIndex;
            this.stepperJumpTargetIndex = null;
            continue;
          }
          if (decision === 'retry') {
            continue;
          }
          if (decision === 'switch_to_cash') {
            const failedAmt = leg.amount;
            this.splitPayments.splice(i, 1);
            // Reallocate failed card amount to pending Cash at the end of the sequence
            const existingCashIdx = this.splitPayments.findIndex(p => !p.isCard && p.status !== 'approved');
            if (existingCashIdx >= 0) {
              const cashLeg = this.splitPayments.splice(existingCashIdx, 1)[0];
              cashLeg.amount = Number((cashLeg.amount + failedAmt).toFixed(2));
              this.splitPayments.push(cashLeg);
            } else {
              this.splitPayments.push({
                methodId: 'cash',
                name: 'Cash',
                amount: Number(failedAmt.toFixed(2)),
                icon: 'fa-money-bill-wave',
                status: 'pending',
                isCard: false,
              });
            }
            // Keep pending Cash + cardSplits workspace synced
            this.cashEditedByUser = true;
            this.amountTendered = (this.getTotalPendingCash() + failedAmt).toFixed(2);
            if (leg.cardIndex !== undefined && this.cardSplits[leg.cardIndex]) {
              this.cardSplits.splice(leg.cardIndex, 1);
            }
            this.calculateChange();
            continue;
          }
          if (decision === 'next') {
            i++;
            continue;
          }
        }
      } else {
        this.splitStepperStage = 'cash_confirm';
        this.splitStepperMessage = this.translate.instant('POS.CHECKOUT.STEP_COLLECT_CASH', {
          current: i + 1,
          total: this.splitPayments.length,
          name: leg.name,
        });
        this.splitStepperSubMessage = this.translate.instant('POS.CHECKOUT.CONFIRM_CASH_AMOUNT', {
          currency: this.currencyService.currency(),
          amount: leg.amount.toFixed(2),
        });

        const action = await new Promise<'confirm' | 'switch_to_card' | 'jump' | 'cancel'>(resolve => {
          this.splitStepperActionResolver = resolve;
        });
        if (action === 'cancel') {
          return false;
        }
        if (action === 'jump' && this.stepperJumpTargetIndex !== null) {
          i = this.stepperJumpTargetIndex;
          this.stepperJumpTargetIndex = null;
          continue;
        }
        if (action === 'switch_to_card') {
          const cardName = this.getNextCardName();
          leg.isCard = true;
          leg.methodId = 'card';
          leg.name = cardName;
          leg.icon = 'fa-credit-card';
          leg.status = 'pending';
          this.amountTendered = '0.00';
          this.cardSplits.push({
            id: `card-${Date.now()}-${this.cardSplits.length + 1}`,
            name: cardName,
            amount: leg.amount,
            amountStr: leg.amount.toFixed(2),
            status: 'pending',
          });
          leg.cardIndex = this.cardSplits.length - 1;
          this.calculateChange();
          continue;
        }
        leg.status = 'approved';
        // Move confirmed Cash into paidCashSplits and reset Cash input to 0.00
        this.paidCashSplits.push({
          id: `cash-paid-${Date.now()}-${this.paidCashSplits.length + 1}`,
          name: 'Cash',
          amount: Number(leg.amount.toFixed(2)),
          status: 'approved',
        });
        this.cashEditedByUser = true;
        this.amountTendered = '0.00';
        this.calculateChange();
      }

      if (i < this.splitPayments.length - 1) {
        this.splitStepperStage = 'transitioning';
        this.splitStepperMessage = this.translate.instant('POS.CHECKOUT.MOVING_NEXT');
        this.splitStepperSubMessage = this.translate.instant('POS.CHECKOUT.NEXT_PAYMENT_LABEL', {
          name: this.splitPayments[i + 1].name,
          currency: this.currencyService.currency(),
          amount: this.splitPayments[i + 1].amount.toFixed(2),
        });
        await this.delay(900);
      }
      i++;
    }

    this.splitStepperStage = 'summary';
    if (this.allSplitStepsApproved) {
      this.splitStepperMessage = this.translate.instant('POS.CHECKOUT.PAYMENT_COMPLETE');
      this.splitStepperSubMessage = this.changeDue > 0.005
        ? this.translate.instant('POS.CHECKOUT.CHANGE_DUE_CUSTOMER', {
            currency: this.currencyService.currency(),
            amount: this.changeDue.toFixed(2),
          })
        : this.translate.instant('POS.CHECKOUT.ALL_PAYMENTS_PROCESSED');
    } else {
      this.splitStepperMessage = this.translate.instant('POS.CHECKOUT.INCOMPLETE_PAYMENTS');
      this.splitStepperSubMessage = this.translate.instant('POS.CHECKOUT.INCOMPLETE_PAYMENTS_DESC');
    }
    return false; // Pause on summary view until user clicks "Done"
  }

  private async authorizeSplitCardLeg(
    index: number,
    orderId: string | number,
    posTransactionId: string,
    useStepperOverlay: boolean = false
  ): Promise<boolean> {
    const leg = this.splitPayments[index];
    if (!leg) return false;

    const ecrRef = `${posTransactionId || orderId}-L${index + 1}-${Date.now()}`;
    const legResult = await this.executeGeideaTransaction(leg.amount, orderId, posTransactionId, false, ecrRef, useStepperOverlay);
    if (!legResult) {
      leg.status = 'failed';
      if (leg.cardIndex !== undefined && this.cardSplits[leg.cardIndex]) {
        this.cardSplits[leg.cardIndex].status = 'failed';
      }
      return false;
    }
    leg.status = 'approved';
    leg.geideaResult = legResult;
    leg.geideaPaymentId = (legResult as any)?.payment_id || (legResult as any)?.id || undefined;
    if (leg.cardIndex !== undefined && this.cardSplits[leg.cardIndex]) {
      this.cardSplits[leg.cardIndex].status = 'approved';
      this.cardSplits[leg.cardIndex].geideaResult = legResult;
      this.cardSplits[leg.cardIndex].geideaPaymentId = leg.geideaPaymentId;
    }
    this.geideaLastResult = legResult;
    this.toasty.success(`${leg.name} (${leg.amount.toFixed(2)}) Approved`);
    return true;
  }

  private raceWithCardCancel<T>(promise: Promise<T>): Promise<T | null> {
    return Promise.race([
      promise,
      firstValueFrom(this.cardCancel$, { defaultValue: undefined }).then(() => null),
    ]);
  }

  private async executeGeideaTransaction(
    cardAmount: number,
    orderId: string | number,
    posTransactionId: string,
    isRefund: boolean,
    ecrRef?: string,
    suppressSingleOverlay: boolean = false
  ): Promise<GeideaTransactionResult | null> {
    let cardTxResult: GeideaTransactionResult | null = null;
    const invoiceOrEcrRef = ecrRef || String(posTransactionId || orderId);
    this.isCardCancelled = false;
    this.geideaErrorMessage = '';
    this.geideaActiveAmount = cardAmount;
    if (!suppressSingleOverlay) {
      this.isProcessingCard = true;
    }
    this.geideaStatusMessage = 'Please Insert / Swipe / Tap Card';
    this.geideaStatusArabic = 'يرجى إدخال أو تمرير البطاقة في الجهاز';

    this.startGeideaCountdown(() => {
      this.isProcessingCard = false;
      if (!suppressSingleOverlay) {
        this.geideaPaymentContext = { ecrRef: invoiceOrEcrRef, amount: cardAmount, paymentId: 0 };
        this.showGeideaRecoveryModal = true;
      }
    });

    try {
      if (isRefund) {
        const origRrn = (this.cart as any)?.metadata?.rrn || '000000000000';
        cardTxResult = await this.raceWithCardCancel(
          this.geideaService.refund({
            amount: cardAmount,
            invoice_number: String(orderId),
            rrn: origRrn
          })
        );
        if (this.isCardCancelled || !cardTxResult) {
          return null;
        }
      } else if (this.geideaService.isWails()) {
        cardTxResult = await this.raceWithCardCancel(
          this.geideaService.purchase({
            amount: cardAmount,
            invoice_number: invoiceOrEcrRef
          })
        );
        if (this.isCardCancelled || !cardTxResult) {
          return null;
        }
      } else {
        const terminalId = Number(localStorage.getItem('terminal_id'));
        if (!Number.isInteger(terminalId) || terminalId <= 0) {
          throw new Error('A valid POS terminal ID is required for card payment.');
        }

        const response = await firstValueFrom(
          this.http.post<any>(
            `${this.apiUrl}/api/pos/payments/geidea/purchase`,
            {
              transaction_id: posTransactionId,
              terminal_id: terminalId,
              amount: Number(cardAmount.toFixed(2)),
              ecr_reference_id: invoiceOrEcrRef
            }
          ).pipe(takeUntil(this.cardCancel$)),
          { defaultValue: null }
        );
        if (this.isCardCancelled || !response) {
          return null;
        }
        const result = response?.data ?? response;
        const paymentObj = result?.payment ?? result;
        const termResp = result?.terminal_response ?? result;
        const paymentStatus = String(
          termResp?.status ?? paymentObj?.status ?? result?.status ?? result?.payment_status ?? ''
        ).toLowerCase();
        const hasApiError = Boolean(
          result?.error || result?.error_message || response?.error || response?.error_message ||
          ['failed', 'declined', 'error', 'cancelled', 'canceled', 'rejected', 'uncertain'].includes(paymentStatus)
        );
        const extractedPaymentId = paymentObj?.id ?? result?.payment_id ?? result?.id;
        cardTxResult = {
          ...termResp,
          payment_id: extractedPaymentId ? String(extractedPaymentId) : undefined,
          success: termResp?.success ?? result?.success ?? response?.success ?? !hasApiError,
          response_code: termResp?.response_code ?? result?.response_code ?? '',
          response_message_en: termResp?.response_message ?? termResp?.response_message_en ?? result?.response_message_en ?? result?.message ?? result?.error?.message ?? result?.error ?? 'Card payment approved',
          response_message_ar: termResp?.response_message_ar ?? result?.response_message_ar ?? '',
          amount: termResp?.amount ?? paymentObj?.amount ?? cardAmount,
          cashback_amount: termResp?.cashback_amount ?? 0,
          card_number: termResp?.masked_pan ?? termResp?.card_number ?? paymentObj?.masked_pan ?? '',
          card_scheme: termResp?.card_scheme ?? paymentObj?.card_scheme ?? '',
          card_scheme_code: termResp?.card_scheme_code ?? '',
          stan: termResp?.stan ?? '',
          date_time: termResp?.date_time ?? new Date().toISOString(),
          expiry_date: termResp?.expiry_date ?? '',
          rrn: termResp?.rrn ?? paymentObj?.rrn ?? '',
          auth_code: termResp?.auth_code ?? paymentObj?.auth_code ?? '',
          terminal_id: String(termResp?.tid ?? termResp?.terminal_id ?? paymentObj?.tid ?? terminalId),
          merchant_id: termResp?.mid ?? termResp?.merchant_id ?? paymentObj?.mid ?? '',
          ecr_number: termResp?.ecr_reference_id ?? paymentObj?.ecr_reference_id ?? invoiceOrEcrRef,
          bank_id: termResp?.bank_id ?? '',
          mcc: termResp?.mcc ?? '',
          card_entry_mode: termResp?.card_entry_mode ?? '',
          aid: termResp?.aid ?? paymentObj?.aid ?? '',
          tvr: termResp?.tvr ?? '',
          tsi: termResp?.tsi ?? '',
          cvr: termResp?.cvr ?? '',
          cryptogram: termResp?.cryptogram ?? ''
        } as GeideaTransactionResult & { payment_id?: string };
      }
    } catch (err: any) {
      if (this.isCardCancelled) {
        return null;
      }
      console.error('❌ Card payment failed:', err);
      this.geideaErrorMessage = this.getGeideaPaymentError(err);
      this.toasty.error(this.geideaErrorMessage);
      this.stopGeideaCountdown();
      this.isProcessingCard = false;
      if (!suppressSingleOverlay) {
        this.geideaPaymentContext = { ecrRef: invoiceOrEcrRef, amount: cardAmount, paymentId: 0 };
        this.showGeideaRecoveryModal = true;
      }
      return null;
    } finally {
      this.stopGeideaCountdown();
      this.isProcessingCard = false;
      this.geideaActiveAmount = 0;
    }

    if (!cardTxResult || !cardTxResult.success) {
      const errorMsg = cardTxResult?.response_message_en || 'Card Payment Declined / تم رفض العملية';
      this.toasty.error(errorMsg);
      return null;
    }

    return cardTxResult;
  }
}
