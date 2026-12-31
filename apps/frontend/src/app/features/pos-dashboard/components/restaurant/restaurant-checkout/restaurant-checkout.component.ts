import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Store } from '@ngxs/store';
import { Observable, of, Subscription } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { RestaurantCartItem, RestaurantOrderStateModel } from '../../../../../core/store/restaurant/restaurant-order.model';
import { RestaurantOrderState } from '../../../../../core/store/restaurant/restaurant-order.state';
import { ClearRestaurantOrder } from '../../../../../core/store/restaurant/restaurant-order.actions';
import {
  RestaurantApiService,
  RestaurantSettlementResult,
  PosTransactionLineRequest,
  PosTransactionRequest
} from '../../../../../core/services/restaurant-api.service';
import { StoreService } from '../../../../../core/services/store.service';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';
import { ReceiptPrinterService } from '../../../../../core/services/receipt-printer.service';
import { ApiEntityId } from '../../../../../core/utils/api-ids';
import { NavPermissionService } from '../../../../../core/services/nav-permission.service';
import { CurrencyService } from '../../../../../core/services/currency.service';
import { CustomerDisplayService } from '../../../../../core/services/customer-display.service';
import { OrderQrService } from '../../../../../core/services/order-qr.service';

@Component({
  selector: 'app-restaurant-checkout',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './restaurant-checkout.component.html'
})
export class RestaurantCheckoutComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  public orderState: RestaurantOrderStateModel | null = null;
  public selectedPaymentMethod: string = 'cash';
  public amountTendered: number = 0;
  public quickCashAmounts: number[] = [];
  public isProcessing: boolean = false;

  private sub: Subscription | null = null;

  /**
   * If the POS transaction was created but the payment/settle request failed,
   * reuse the same transaction on retry instead of creating a duplicate.
   */
  private pendingPosTransactionId: ApiEntityId | null = null;
  private pendingPosTransactionNumber: string | null = null;

  public paymentMethods = [
    { id: 'cash', label: 'POS.RESTAURANT_CHECKOUT.CASH_LABEL', icon: 'fa-money-bill-wave', color: 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400' },
    { id: 'card', label: 'POS.RESTAURANT_CHECKOUT.CARD_LABEL', icon: 'fa-credit-card', color: 'bg-sky-500/20 border-sky-500/50 text-sky-400' },
    { id: 'wallet', label: 'POS.RESTAURANT_CHECKOUT.WALLET_LABEL', icon: 'fa-mobile-alt', color: 'bg-purple-500/20 border-purple-500/50 text-purple-400' }
  ];

  constructor(
    private store: Store,
    private router: Router,
    private restaurantApi: RestaurantApiService,
    private storeService: StoreService,
    private sessionService: CashierSessionService,
    private toastr: ToastrService,
    private printerService: ReceiptPrinterService,
    private navPermission: NavPermissionService,
    private customerDisplayService: CustomerDisplayService,
    private orderQrService: OrderQrService
  ) {}

  ngOnInit(): void {
    this.sub = this.store.select(RestaurantOrderState.selectOrder).subscribe((state: RestaurantOrderStateModel) => {
      this.orderState = state;
      if (state) {
        this.amountTendered = Math.ceil(state.totalAmount);
        this.calculateQuickCash(state.totalAmount);
      }
    });
  }

  ngOnDestroy(): void {
    if (this.sub) {
      this.sub.unsubscribe();
    }
  }

  calculateQuickCash(total: number): void {
    const exact = Math.ceil(total);
    this.quickCashAmounts = Array.from(new Set([
      exact,
      Math.ceil(exact / 10) * 10 || 10,
      Math.ceil(exact / 50) * 50 || 50,
      Math.ceil(exact / 100) * 100 || 100
    ])).sort((a, b) => a - b);
  }

  selectPaymentMethod(methodId: string): void {
    this.selectedPaymentMethod = methodId;
  }

  setTendered(amount: number): void {
    this.amountTendered = amount;
  }

  appendKeypad(val: string): void {
    if (val === 'C') {
      this.amountTendered = 0;
      return;
    }
    const currentStr = this.amountTendered > 0 ? this.amountTendered.toString() : '';
    this.amountTendered = parseFloat(currentStr + val) || 0;
  }

  get changeDue(): number {
    if (!this.orderState) return 0;
    const diff = this.amountTendered - this.orderState.totalAmount;
    return diff > 0 ? Number(diff.toFixed(2)) : 0;
  }

  get isTenderedSufficient(): boolean {
    if (!this.orderState) return false;
    return this.amountTendered >= this.orderState.totalAmount;
  }

  get orderDiscountAmount(): number {
    if (!this.orderState) return 0;
    return Number(((this.orderState.subTotal * (this.orderState.discountPercentage || 0)) / 100).toFixed(2));
  }

  get isServerOrderReady(): boolean {
    return !!this.orderState?.orderId;
  }

  async completeSettlement(): Promise<void> {
    if (this.isProcessing) return;
    if (String(this.orderState?.paymentStatus || '').toLowerCase() === 'paid'
      || String(this.orderState?.status || '').toLowerCase() === 'paid') {
      this.toastr.warning('This order has already been paid. It cannot be paid again.');
      return;
    }
    if (!this.navPermission.canProcessSales()) {
      this.toastr.error('You do not have permission to process sales. Contact your supervisor.');
      return;
    }
    if (!this.orderState || this.orderState.items.length === 0) {
      this.toastr.warning('Order is empty');
      return;
    }

    if (!this.orderState.orderId) {
      this.toastr.error('This order has not been saved on the server yet. Return to the order and send it to the kitchen first.');
      return;
    }

    if (this.selectedPaymentMethod === 'cash' && !this.isTenderedSufficient) {
      this.toastr.error('Tendered amount is less than total price');
      return;
    }

    this.isProcessing = true;
    let session: any = null;
    try {
      session = await this.sessionService.fetchActiveSession();
    } catch (error) {
      console.error('Could not validate cashier session before restaurant settlement:', error);
    }
    if (!session?.id || !this.sessionService.hasActiveSession()) {
      this.toastr.error('No valid active cashier session. The order was not settled.');
      this.isProcessing = false;
      return;
    }

    const cashierId = Number(session.cashier_id);
    const terminalId = Number(session.pos_terminal_id);
    if (!Number.isInteger(cashierId) || cashierId <= 0 || !Number.isInteger(terminalId) || terminalId <= 0) {
      this.toastr.error('The active cashier session is missing a cashier or POS terminal. Please re-open the session.');
      this.isProcessing = false;
      return;
    }

    const storeId = Number(this.storeService.getStoreData()?.id);
    if (!Number.isInteger(storeId) || storeId <= 0) {
      this.toastr.error('Store is not available. Please reload the page.');
      this.isProcessing = false;
      return;
    }

    const orderId = this.orderState.orderId;

    // The POS transaction line contract uses product_id, while the restaurant
    // order uses menu_item_id. Resolve the linked product from the menu when a
    // resumed order did not carry it.
    this.resolveItemsWithProducts(this.orderState.items, storeId).subscribe({
      next: (items) => {
        if (!items) return; // an explicit error was already shown
        this.createTransactionAndSettle(items, orderId, session, storeId);
      }
    });
  }


  private resolveItemsWithProducts(
    items: RestaurantCartItem[],
    storeId: number
  ): Observable<RestaurantCartItem[] | null> {
    const missingProduct = items.filter(i => !i.productId);
    if (missingProduct.length === 0) {
      return of(items.map(i => ({ ...i })));
    }

    return new Observable<RestaurantCartItem[] | null>((observer) => {
      this.restaurantApi.getStoreMenu(storeId).subscribe({
        next: (menu) => {
          if (!menu || menu.length === 0) {
            this.toastr.error('Could not load the menu to resolve the POS product IDs. Please try again.');
            this.isProcessing = false;
            observer.next(null);
            observer.complete();
            return;
          }

          const productByMenuId = new Map<number, number>();
          for (const menuItem of menu) {
            const menuId = Number((menuItem as any).id ?? (menuItem as any).menu_item_id);
            const productId = Number((menuItem as any).product_id);
            if (Number.isInteger(menuId) && menuId > 0 && Number.isInteger(productId) && productId > 0) {
              productByMenuId.set(menuId, productId);
            }
          }

          const resolved = items.map(item => ({
            ...item,
            productId: item.productId ?? productByMenuId.get(Number(item.menuItemId))
          }));

          const stillMissing = resolved.filter(item => !item.productId);
          if (stillMissing.length > 0) {
            const names = stillMissing.map(item => item.name || `Menu item #${item.menuItemId}`).join(', ');
            this.toastr.error(`Cannot create the POS transaction: ${names} is not linked to an inventory product.`);
            this.isProcessing = false;
            observer.next(null);
            observer.complete();
            return;
          }

          observer.next(resolved);
          observer.complete();
        },
        error: (err: any) => {
          this.toastr.error(this.getErrorMessage(err, 'Could not load the menu to resolve the POS product IDs.'));
          this.isProcessing = false;
          observer.next(null);
          observer.complete();
        }
      });
    });
  }

  private createTransactionAndSettle(
    items: RestaurantCartItem[],
    orderId: ApiEntityId,
    session: any,
    storeId: number
  ): void {
    // A retry after a failed payment must reuse the same POS transaction.
    if (this.pendingPosTransactionId) {
      this.payAndSettle(
        this.pendingPosTransactionId,
        this.pendingPosTransactionNumber,
        orderId,
        session
      );
      return;
    }

    const order = this.orderState!;
    const orderSubtotal = Number(order.subTotal) || 0;
    const orderTax = Number(order.taxAmount) || 0;
    const orderDiscount = this.orderDiscountAmount;

    const lines: PosTransactionLineRequest[] = items.map((item, index) => {
      const lineSubtotal = Number(item.subtotal) || 0;
      const share = orderSubtotal > 0 ? lineSubtotal / orderSubtotal : 0;
      const lineDiscount = Number((orderDiscount * share).toFixed(2));
      const lineTax = Number((orderTax * share).toFixed(2));
      const lineTotal = Number((lineSubtotal - lineDiscount + lineTax).toFixed(2));

      return {
        product_id: item.productId!,
        quantity: (Number(item.quantity) || 0).toString(),
        unit_price: (Number(item.unitPrice) || 0).toFixed(6),
        subtotal: lineSubtotal.toFixed(2),
        discount_amount: lineDiscount.toFixed(2),
        tax_amount: lineTax.toFixed(2),
        line_total: lineTotal.toFixed(2),
        line_number: index + 1,
        metadata: {
          restaurant_order_id: orderId,
          restaurant_order_number: order.orderNumber,
          menu_item_id: item.menuItemId,
          menu_item_name: item.name,
          modifiers: item.selectedModifiers || [],
          combo_components: item.selectedComboComponents || [],
          notes: item.notes || ''
        }
      };
    });

    const customerId = Number(order.customer?.id);
    const payload: PosTransactionRequest = {
      store_id: storeId,
      cashier_id: session.cashier_id,
      cashier_session_id: session.id,
      pos_terminal_id: session.pos_terminal_id,
      customer_id: Number.isInteger(customerId) && customerId > 0 ? customerId : undefined,
      transaction_type: 'sale',
      subtotal: orderSubtotal.toFixed(2),
      discount_amount: orderDiscount.toFixed(2),
      tax_amount: orderTax.toFixed(2),
      total_amount: Number(order.totalAmount).toFixed(2),
      lines,
      metadata: {
        source: 'restaurant',
        restaurant_order_id: orderId,
        restaurant_order_number: order.orderNumber
      }
    };

    this.restaurantApi.createPosTransaction(payload).subscribe({
      next: (transaction) => {
        if (!transaction.id) {
          this.toastr.error('The server created a POS transaction but did not return its ID. Checkout was not completed.');
          this.isProcessing = false;
          return;
        }

        this.pendingPosTransactionId = transaction.id;
        this.pendingPosTransactionNumber = transaction.transactionNumber;
        this.payAndSettle(
          transaction.id,
          transaction.transactionNumber,
          orderId,
          session
        );
      },
      error: (err: any) => {
        console.error('Could not create POS transaction:', err);
        this.toastr.error(this.getErrorMessage(err, 'Could not create the POS transaction. The order has not been settled.'));
        this.isProcessing = false;
      }
    });
  }

  private payAndSettle(
    transactionId: ApiEntityId,
    transactionNumber: string | null,
    orderId: ApiEntityId,
    session: any
  ): void {
    // If a previous attempt already recorded the payment, do not charge twice.
    this.restaurantApi.getPosTransactionPayments(transactionId).subscribe({
      next: (payments) => {
        const alreadyPaid = payments.some(payment => {
          const status = String(payment?.status || '').toLowerCase();
          return Number(payment?.amount) > 0 && status !== 'voided' && status !== 'cancelled';
        });

        if (alreadyPaid) {
          this.settleTransaction(transactionId, transactionNumber, orderId, session);
          return;
        }

        const orderTotal = Number(this.orderState?.totalAmount) || 0;
        this.restaurantApi.addPosPayment({
          transaction_id: transactionId,
          payment_method: this.selectedPaymentMethod,
          amount: orderTotal.toFixed(2),
          metadata: {
            restaurant_order_id: orderId,
            restaurant_order_number: this.orderState?.orderNumber || null
          }
        }).subscribe({
          next: () => {
            this.settleTransaction(transactionId, transactionNumber, orderId, session);
          },
          error: (err: any) => {
            console.error('Could not record POS payment:', err);
            this.toastr.error(this.getErrorMessage(err, 'The payment could not be recorded. The order has not been settled.'));
            this.isProcessing = false;
          }
        });
      },
      error: (err: any) => {
        // Do not risk a duplicate payment if we cannot verify the existing ones.
        console.error('Could not verify POS payments:', err);
        this.toastr.error(this.getErrorMessage(err, 'Could not verify the POS payment status. The order has not been settled.'));
        this.isProcessing = false;
      }
    });
  }

  private settleTransaction(
    transactionId: ApiEntityId,
    transactionNumber: string | null,
    orderId: ApiEntityId,
    session: any
  ): void {
    this.restaurantApi.settleOrder(orderId, { pos_transaction_id: transactionId }).subscribe({
      next: (res: RestaurantSettlementResult) => {
        const settlement = this.extractSettlement(res);
        this.finalizeSettlement(
          settlement.transactionId ?? transactionId,
          settlement.transactionNumber ?? transactionNumber,
          settlement.orderNumber,
          session.id
        );
      },
      error: (err: any) => {
        console.error('Error settling order:', err);
        this.resolvePersistedSettlement(
          orderId,
          session.id,
          transactionNumber,
          this.getErrorMessage(err, 'Settlement failed. The order has not been cleared.')
        );
      }
    });
  }

  /**
   * A settle request can fail after the server already committed it (timeout,
   * dropped response). Read the persisted order and only treat it as settled
   * when the server has really marked it paid and linked a POS transaction.
   */
  private resolvePersistedSettlement(
    orderId: ApiEntityId,
    sessionId: ApiEntityId,
    transactionNumber: string | null,
    failureMessage: string
  ): void {
    this.restaurantApi.getOrder(orderId).subscribe({
      next: (result) => {
        const order = result?.order as any;
        const transactionId = Number(order?.pos_transaction_id);
        const isPaid = order?.status === 'paid';

        if (isPaid && Number.isInteger(transactionId) && transactionId > 0) {
          this.finalizeSettlement(
            transactionId,
            transactionNumber,
            order?.order_number || null,
            sessionId
          );
          return;
        }

        this.toastr.error(failureMessage);
        this.isProcessing = false;
      },
      error: () => {
        this.toastr.error(failureMessage);
        this.isProcessing = false;
      }
    });
  }

  private getErrorMessage(err: any, fallback: string): string {
    return err?.error?.message || err?.error?.error || err?.message || fallback;
  }

  private finalizeSettlement(
    transactionId: ApiEntityId,
    transactionNumber: string | null,
    orderNumber: string | null,
    sessionId: ApiEntityId
  ): void {
    const orderSnapshot = this.orderState ? {
      ...this.orderState,
      orderNumber: orderNumber || this.orderState.orderNumber,
      status: 'paid',
      paymentStatus: 'paid',
      items: (this.orderState.items || []).map((i) => ({ ...i }))
    } : null;

    if (orderSnapshot) {
      this.broadcastCompletedOrderToCustomerDisplay(orderSnapshot);
    }

    void this.printReceipt(transactionId, transactionNumber).catch((err: any) => {
      console.error('❌ Could not print receipt:', err);
      this.toastr.warning('Order settled, but the receipt could not be printed.');
    });

    // The cashier drawer is server-authoritative; re-fetch after settlement.
    this.sessionService.fetchSessionSummary(String(sessionId)).catch((err: any) => {
      console.error('❌ Could not refresh cashier session summary:', err);
      this.toastr.warning('Order settled, but the cashier drawer could not be refreshed. Please refresh the session summary.');
    });

    const settledOrderNumber = orderNumber || this.orderState?.orderNumber;
    this.toastr.success(settledOrderNumber
      ? `Order #${settledOrderNumber} settled successfully!`
      : 'Order settled successfully!');

    this.store.dispatch(new ClearRestaurantOrder());
    this.isProcessing = false;
    this.router.navigate(['/dashboard']);
  }

  private broadcastCompletedOrderToCustomerDisplay(order: RestaurantOrderStateModel): void {
    const storeData = this.storeService.getStoreData() as any;
    const storeId = Number(storeData?.id || localStorage.getItem('store_id') || 0) || 0;
    const storeName = storeData?.name || localStorage.getItem('store_name') || '';
    const currency = localStorage.getItem('currency_code') || 'SAR';
    const cartSnapshot = CustomerDisplayService.mapRestaurantOrderToCart(order);

    // Broadcast full order details immediately, then attach the live App Clip QR once minted
    this.customerDisplayService.broadcastOrderCompleted(cartSnapshot, null, 'order_tracker', null);
    void this.orderQrService
      .generateOrderTrackingQr(cartSnapshot, {
        paymentMethod: this.selectedPaymentMethod,
        currency,
        storeName,
        storeId,
        orderNumber: order.orderNumber || undefined
      })
      .then((qrResult) => {
        this.customerDisplayService.broadcastOrderCompleted(
          cartSnapshot,
          qrResult.dataUrl,
          qrResult.mode,
          qrResult.url ?? null
        );
      })
      .catch((err) => {
        console.warn('⚠️ Failed to generate App Clip QR for settled restaurant order:', err);
      });
  }

  private extractSettlement(res: RestaurantSettlementResult | any): {
    transactionId: ApiEntityId | null;
    transactionNumber: string | null;
    orderNumber: string | null;
  } {
    const data = res?.data ?? res ?? {};
    const order = data?.order ?? data?.restaurant_order ?? null;
    const transaction = data?.transaction ?? data?.pos_transaction ?? order?.transaction ?? null;

    const rawTransactionId = data?.pos_transaction_id
      ?? data?.transaction_id
      ?? transaction?.id
      ?? order?.pos_transaction_id;
    const parsedTransactionId = Number(rawTransactionId);

    const transactionNumber = data?.transaction_number
      ?? data?.receipt_number
      ?? transaction?.transaction_number
      ?? transaction?.receipt_number
      ?? null;

    const orderNumber = order?.order_number ?? data?.order_number ?? null;

    return {
      transactionId: Number.isInteger(parsedTransactionId) && parsedTransactionId > 0
        ? parsedTransactionId
        : null,
      transactionNumber: transactionNumber ? String(transactionNumber) : null,
      orderNumber: orderNumber ? String(orderNumber) : null
    };
  }

  private async printReceipt(txId: ApiEntityId, txNumber: string | null): Promise<void> {
    const order = this.orderState;
    if (!order) return;

    const session = this.sessionService.getActiveSession();
    const store = this.storeService.getStoreData() as any;
    const orgId = Number(store?.organization_id ?? store?.org_id);

    const discountAmount = Number(((order.subTotal * (order.discountPercentage || 0)) / 100).toFixed(2));
    const taxableAmount = Math.max(order.subTotal - discountAmount, 0);
    const taxRate = taxableAmount > 0 ? order.taxAmount / taxableAmount : 0;
    const receiptNumber = txNumber || String(txId);


    const payload = {
      org_id: Number.isInteger(orgId) && orgId > 0 ? orgId : undefined,
      printer: { mode: 'usb', printer_name: 'POS-Receipt' },
      receipt: {
        receipt_number: receiptNumber,
        store_id: Number(localStorage.getItem('store_id') || 0),
        cashier: session?.cashier_name || localStorage.getItem('cashier_name') || '',
        terminal: session?.terminal_name || localStorage.getItem('terminal_name') || '',
        customer: order.customer?.name || 'Walk-in Guest',
        items: order.items.map((i: any) => ({ name: i.name, qty: i.quantity, price: i.unitPrice })),
        discount: discountAmount,
        tax_rate: Number(taxRate.toFixed(4)),
        paid: order.totalAmount,
        payment_method: this.selectedPaymentMethod.toUpperCase(),
        currency: 'SAR',
        barcode: receiptNumber,
        subtotal: order.subTotal,
        tax_amount: order.taxAmount,
        total_amount: order.totalAmount
      }
    };
    await this.printerService.printReceipt(payload);
  }

  cancelCheckout(): void {
    this.router.navigate(['/dashboard/restaurant-menu']);
  }
}
