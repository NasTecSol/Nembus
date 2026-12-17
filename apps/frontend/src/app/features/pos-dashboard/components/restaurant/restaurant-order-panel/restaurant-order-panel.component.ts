import { Component, OnInit, OnDestroy, ChangeDetectorRef, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { Subscription } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { RestaurantOrderStateModel, RestaurantCartItem } from '../../../../../core/store/restaurant/restaurant-order.model';
import { RestaurantOrderState } from '../../../../../core/store/restaurant/restaurant-order.state';
import {
  IncrementRestaurantItemQty,
  DecrementRestaurantItemQty,
  RemoveRestaurantItem,
  ClearRestaurantOrder,
  SetRestaurantOrderStatus,
  SetRestaurantOrderId,
  UpdateRestaurantCustomer,
  SetTable,
  SetOrderType
} from '../../../../../core/store/restaurant/restaurant-order.actions';
import { RestaurantApiService, RestaurantOrder, RestaurantTable, ApiEntityId } from '../../../../../core/services/restaurant-api.service';
import { coerceEntityId, toApiPathId } from '../../../../../core/utils/api-ids';
import { StoreService } from '../../../../../core/services/store.service';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';
import { AddCustomerComponent } from '../../add-customer/add-customer.component';
import { DiscountsComponent } from '../../discounts/discounts.component';
import { NavPermissionService } from '../../../../../core/services/nav-permission.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { KitchenDisplayService } from '../../../../../core/services/kitchen-display.service';
import { KitchenApiService } from '../../../../../core/services/kitchen-api.service';
import { CustomerDisplayService } from '../../../../../core/services/customer-display.service';
import { OrderQrService } from '../../../../../core/services/order-qr.service';
import { ReceiptPrinterService } from '../../../../../core/services/receipt-printer.service';

@Component({
  selector: 'app-restaurant-order-panel',
  standalone: true,
  imports: [CommonModule, AddCustomerComponent, DiscountsComponent, TranslateModule],
  templateUrl: './restaurant-order-panel.component.html'
})
export class RestaurantOrderPanelComponent implements OnInit, OnDestroy {
  @ViewChild('restaurantItemsContainer') private restaurantItemsContainer?: ElementRef;
  public orderState: RestaurantOrderStateModel | null = null;
  public isSubmitting: boolean = false;
  public showCustomerModal: boolean = false;
  public canCreateCustomer: boolean = true;
  public canViewCustomerList: boolean = true;
  public isSentToKitchen: boolean = false;
  private lastSentSignature: string = '';
  public tables: RestaurantTable[] = [];
  public showTableModal: boolean = false;
  public showDiscountsModal: boolean = false;
  public showClearOrderModal: boolean = false;
  private sub: Subscription | null = null;
  private prevItemsCount: number = 0;

  get orderDiscountAmount(): number {
    const order = this.orderState;
    if (!order) return 0;
    return Number(((order.subTotal * (order.discountPercentage || 0)) / 100).toFixed(2));
  }

  get hasUnsentChanges(): boolean {
    if (!this.isSentToKitchen) return false;
    return this.buildOrderSignature() !== this.lastSentSignature;
  }

  get hasSelectedCustomer(): boolean {
    return !!(this.orderState?.customer?.id || this.orderState?.customer?.name);
  }

  get isOrderPaid(): boolean {
    return String(this.orderState?.paymentStatus || '').toLowerCase() === 'paid'
      || String(this.orderState?.status || '').toLowerCase() === 'paid';
  }

  constructor(
    private store: Store,
    private router: Router,
    private restaurantApi: RestaurantApiService,
    private storeService: StoreService,
    private sessionService: CashierSessionService,
    private navPermission: NavPermissionService,
    private toastr: ToastrService,
    private cdr: ChangeDetectorRef,
    public translate: TranslateService,
    private kitchenDisplayService: KitchenDisplayService,
    private kitchenApi: KitchenApiService,
    private customerDisplayService: CustomerDisplayService,
    private orderQrService: OrderQrService,
    private printerService: ReceiptPrinterService
  ) {}

  ngOnInit(): void {
    this.canCreateCustomer = this.navPermission.canCreateCustomer();
    this.canViewCustomerList = this.navPermission.canViewCustomerList();
    
    // Auto-open customer selection modal if no customer has been assigned yet
    const currentOrder = this.store.selectSnapshot(RestaurantOrderState.selectOrder);
    if (!currentOrder?.customer?.name && !currentOrder?.customer?.id) {
      this.showCustomerModal = true;
    }

    const storeId = this.storeService.getStoreData()?.id;
    if (storeId) {
      this.restaurantApi.getStoreTables(storeId).subscribe(tables => {
        this.tables = tables;
      });
    }

    this.sub = this.store.select(RestaurantOrderState.selectOrder).subscribe(restOrder => {
      const currentItems = restOrder?.items || [];
      const isNewItemAdded = currentItems.length > this.prevItemsCount;
      this.prevItemsCount = currentItems.length;

      this.orderState = restOrder
        ? { ...restOrder, items: currentItems.map(item => ({ ...item })) }
        : null;

      if (!this.hasSelectedCustomer) this.showCustomerModal = true;

      const isKitchenActive = restOrder?.status === 'pending'
        || restOrder?.status === 'confirmed'
        || restOrder?.status === 'preparing'
        || restOrder?.status === 'ready'
        || restOrder?.status === 'served';

      if (isKitchenActive && !this.isSentToKitchen) {
        this.isSentToKitchen = true;
        this.lastSentSignature = this.buildOrderSignature();
      } else if (!isKitchenActive && !restOrder?.orderId && currentItems.length === 0) {
        this.isSentToKitchen = false;
        this.lastSentSignature = '';
      }

      this.cdr.detectChanges();

      if (isNewItemAdded) {
        this.scrollToBottom();
      }
    });
  }

  private scrollToBottom(): void {
    setTimeout(() => {
      if (this.restaurantItemsContainer?.nativeElement) {
        this.restaurantItemsContainer.nativeElement.scrollTo({
          top: this.restaurantItemsContainer.nativeElement.scrollHeight,
          behavior: 'smooth'
        });
      }
    }, 100);
  }

  openCustomerModal(): void {
    if (this.isOrderPaid) return;
    this.showCustomerModal = true;
  }

  closeCustomerModal(): void {
    if (this.hasSelectedCustomer) this.showCustomerModal = false;
  }

  clearCustomer(): void {
    if (this.isOrderPaid) return;
    this.store.dispatch(new UpdateRestaurantCustomer({ id: '', name: '', mobileNo: '', avatar: '', taxNumber: '' }));
  }

  openTableModal(): void {
    if (this.isOrderPaid) return;
    const storeId = this.storeService.getStoreData()?.id;
    if (!storeId) {
      this.toastr.error('Store is not available. Please reload the page.');
      return;
    }
    this.restaurantApi.getStoreTables(storeId).subscribe(tables => {
      this.tables = tables;
      this.showTableModal = true;
      this.cdr.detectChanges();
    });
  }

  closeTableModal(): void {
    this.showTableModal = false;
  }

  selectTable(table: RestaurantTable): void {
    if (this.isOrderPaid) return;
    const tableName = table.table_name || `Table ${table.table_number}`;
    this.store.dispatch(new SetTable(table.id, tableName));
    this.store.dispatch(new SetOrderType('dine-in'));
    this.showTableModal = false;
    this.toastr.info(`Assigned to ${tableName}`);
  }

  selectTakeaway(): void {
    if (this.isOrderPaid) return;
    this.store.dispatch(new SetTable(null, null));
    this.store.dispatch(new SetOrderType('takeaway'));
    this.showTableModal = false;
    this.toastr.info('Switched to Takeaway mode');
  }

  ngOnDestroy(): void {
    if (this.sub) {
      this.sub.unsubscribe();
    }
  }

  incrementItem(itemId: string): void {
    if (this.isOrderPaid) return;
    this.store.dispatch(new IncrementRestaurantItemQty(itemId));
  }

  decrementItem(itemId: string): void {
    if (this.isOrderPaid) return;
    this.store.dispatch(new DecrementRestaurantItemQty(itemId));
  }

  removeItem(itemId: string): void {
    if (this.isOrderPaid) return;
    this.store.dispatch(new RemoveRestaurantItem(itemId));
  }

  clearOrder(): void {
    if (this.isOrderPaid) return;
    this.showClearOrderModal = true;
  }

  cancelClearOrder(): void {
    if (!this.isSubmitting) this.showClearOrderModal = false;
  }

  confirmClearOrder(): void {
    if (this.isSubmitting || this.isOrderPaid) return;
    this.showClearOrderModal = false;

    const orderId = this.orderState?.orderId;
    if (!orderId) {
      this.resetLocalOrder();
      return;
    }

    this.isSubmitting = true;
    this.restaurantApi.deleteOrder(orderId).subscribe({
      next: () => {
        this.resetLocalOrder();
        this.toastr.success('Order cleared.');
        this.isSubmitting = false;
      },
      error: (err: any) => {
        console.error('❌ Failed to delete restaurant order:', err);
        this.toastr.error(err?.error?.message || 'Failed to clear the order on the server.');
        this.isSubmitting = false;
      }
    });
  }

  private resetLocalOrder(): void {
    this.store.dispatch(new ClearRestaurantOrder());
    this.isSentToKitchen = false;
    this.lastSentSignature = '';
  }

  /**
   * Covers quantity, price, modifier/combo and note changes, not just totals.
   * A modifier swap can keep the total identical while still needing a server update.
   */
  private buildOrderSignature(): string {
    const order = this.orderState;
    if (!order) return '';

    // Everything that the server payload depends on must be part of the
    // signature. Otherwise a discount/note/customer change after "send" would
    // not be pushed before checkout.
    return JSON.stringify({
      orderType: order.orderType,
      tableId: order.tableId,
      customerId: order.customer?.id ?? null,
      notes: (order.notes || '').trim(),
      discountPercentage: order.discountPercentage || 0,
      items: order.items.map(item => ({
        id: item.id,
        menuItemId: item.menuItemId,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        notes: (item.notes || '').trim(),
        modifiers: (item.selectedModifiers || []).map(modifier => ({
          id: modifier.id,
          name: modifier.name,
          price: modifier.priceAdjustment
        })),
        comboComponents: (item.selectedComboComponents || []).map(component => ({
          componentId: component.componentId,
          menuItemId: component.menuItemId,
          name: component.name,
          groupName: component.groupName,
          price: component.priceAdjustment,
          modifiers: (component.selectedModifiers || []).map(modifier => ({
            id: modifier.id,
            name: modifier.name,
            price: modifier.priceAdjustment
          }))
        }))
      }))
    });
  }

  closeDiscountsModal(): void {
    this.showDiscountsModal = false;
  }

  sendToKitchen(): void {
    if (!this.orderState || this.orderState.items.length === 0) {
      this.toastr.warning('Please add items to the order first.');
      return;
    }

    this.isSubmitting = true;
    this.sendToKitchenPromise()
      .then(() => this.toastr.success('Order sent to kitchen!'))
      .catch((err: any) => {
        console.error('❌ Failed to send restaurant order:', err);
        this.toastr.error(err?.error?.message || err?.message || 'Failed to send order to kitchen.');
      })
      .finally(() => {
        this.isSubmitting = false;
      });
  }

  async saveDraft(): Promise<void> {
    if (this.isOrderPaid) return;
    if (!this.orderState || this.orderState.items.length === 0) {
      this.toastr.warning('Add at least one item before saving a draft.');
      return;
    }

    this.isSubmitting = true;
    try {
      const payload = this.buildOrderPayload('draft');
      const currentOrderId = this.orderState.orderId;
      if (currentOrderId) {
        const response = await new Promise<any>((resolve, reject) => {
          this.restaurantApi.updateOrder(currentOrderId, payload).subscribe({ next: resolve, error: reject });
        });
        const serverOrder = this.extractOrderResponse(response);
        this.store.dispatch(new SetRestaurantOrderId(currentOrderId, serverOrder?.order_number || this.orderState?.orderNumber || null));
      } else {
        const response = await new Promise<any>((resolve, reject) => {
          this.restaurantApi.createOrder(payload).subscribe({ next: resolve, error: reject });
        });
        const serverOrder = this.extractOrderResponse(response);
        const newOrderId = coerceEntityId(response?.id ?? serverOrder?.id, null);
        if (newOrderId === null) {
          throw new Error('The server did not return an order ID for this draft.');
        }
        this.store.dispatch(new SetRestaurantOrderId(toApiPathId(newOrderId), serverOrder?.order_number || null));
      }
      this.store.dispatch(new SetRestaurantOrderStatus('draft'));
      this.isSentToKitchen = false;
      this.lastSentSignature = '';
      this.toastr.success('Draft saved. You can reopen it from this table.');
    } catch (error: any) {
      console.error('[Restaurant diagnostics] failed to save order draft', error);
      this.toastr.error(error?.error?.message || error?.message || 'Failed to save the draft.');
    } finally {
      this.isSubmitting = false;
    }
  }

  sendToKitchenPromise(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.isOrderPaid) {
        reject(new Error('This order is already paid and cannot be changed or sent again.'));
        return;
      }
      if (!this.orderState || this.orderState.items.length === 0) {
        reject(new Error('Please add items to the order first.'));
        return;
      }

      if (this.isSentToKitchen && !this.hasUnsentChanges) {
        resolve();
        return;
      }

      let payload: RestaurantOrder;
      try {
        payload = this.buildOrderPayload('pending');
      } catch (err: any) {
        reject(err);
        return;
      }

      // Capture what was actually sent. If the cashier edits the order while
      // the request is in flight, the difference remains "unsent".
      const sentSignature = this.buildOrderSignature();
      const existingOrderId = this.orderState.orderId;

      if (existingOrderId) {
        // The order already exists on the server: push the latest items/totals.
        this.restaurantApi.updateOrder(existingOrderId, payload).subscribe({
          next: (res: any) => {
            this.kitchenApi.submitOrder(String(existingOrderId), crypto.randomUUID()).subscribe({
              next: () => {
                const serverOrder = this.extractOrderResponse(res);
                const serverOrderNumber = serverOrder?.order_number
                  || this.orderState?.orderNumber
                  || payload.order_number
                  || null;
                this.store.dispatch(new SetRestaurantOrderId(existingOrderId, serverOrderNumber));
                this.store.dispatch(new SetRestaurantOrderStatus('pending'));
                this.afterSent(existingOrderId, sentSignature);
                this.notifyCustomerDisplayAndKitchenPrinter(existingOrderId, serverOrderNumber);
                resolve();
              },
              error: reject
            });
          },
          error: (err: any) => reject(err)
        });
        return;
      }

      this.restaurantApi.createOrder(payload).subscribe({
        next: (res: any) => {
          const serverOrder = this.extractOrderResponse(res);
          const newId = coerceEntityId(res?.id ?? serverOrder?.id, null);

          if (newId === null) {
            reject(new Error('The server did not return a valid order ID. The order was not sent.'));
            return;
          }

          const serverOrderNumber = serverOrder?.order_number || null;
          this.kitchenApi.submitOrder(String(newId), crypto.randomUUID()).subscribe({
            next: () => {
              this.store.dispatch(new SetRestaurantOrderId(toApiPathId(newId), serverOrderNumber));
              this.store.dispatch(new SetRestaurantOrderStatus('pending'));
              this.kitchenDisplayService.broadcastNewOrder({ ...payload, ...serverOrder, id: newId, table_name: this.orderState?.tableName });
              this.afterSent(newId, sentSignature);
              this.notifyCustomerDisplayAndKitchenPrinter(newId, serverOrderNumber);
              resolve();
            },
            error: reject
          });
        },
        error: (err: any) => reject(err)
      });
    });
  }

  async proceedToCheckout(): Promise<void> {
    if (this.isOrderPaid) return;
    if (!this.orderState || this.orderState.items.length === 0) {
      this.toastr.warning('The order is empty.');
      return;
    }

    this.isSubmitting = true;
    try {
      // Ensure the server has the latest order and items before payment.
      if (!this.isSentToKitchen || this.hasUnsentChanges) {
        await this.sendToKitchenPromise();
        this.toastr.success('Order sent to kitchen!');
      }

      const orderId = this.store.selectSnapshot(RestaurantOrderState.selectOrder)?.orderId;
      if (!orderId) {
        throw new Error('The order was not saved on the server. Please try again.');
      }

      await this.router.navigate(['/dashboard/restaurant-checkout']);
    } catch (err: any) {
      console.error('❌ Checkout / Send failed:', err);
      this.toastr.error(err?.error?.message || err?.message || 'Proceeding to checkout failed.');
    } finally {
      this.isSubmitting = false;
    }
  }

  private buildOrderPayload(status: 'draft' | 'pending' = 'pending'): RestaurantOrder {
    const order = this.orderState;
    if (!order || order.items.length === 0) {
      throw new Error('Please add items to the order first.');
    }

    const storeId = this.storeService.getStoreData()?.id;
    if (!storeId) {
      throw new Error('Store is not available. Please reload the page.');
    }

    const session = this.sessionService.getActiveSession();
    if (!session?.id) {
      throw new Error('No active cashier session. Please open a session first.');
    }
    if (!session.cashier_id) {
      throw new Error('Cashier is not identified for the active session.');
    }

    const customerId = String(order.customer?.id || '').trim();
    const terminalId = Number(session.pos_terminal_id) || this.sessionService.getTerminalId();
    const discountAmount = Number(((order.subTotal * (order.discountPercentage || 0)) / 100).toFixed(2));

    return {
      store_id: storeId,
      table_id: order.tableId,
      pos_terminal_id: terminalId,
      cashier_id: session.cashier_id,
      cashier_session_id: session.id,
      order_type: order.orderType === 'dine-in' ? 'dine_in' : 'takeaway',
      customer_id: customerId && customerId !== 'guest-hardcoded' ? customerId : null,
      customer_name: order.customer?.name || null,
      customer_email: order.customer?.email || null,
      customer_phone: order.customer?.mobileNo || null,
      // The server generates the order number when this is empty.
      order_number: order.orderNumber || '',
      order_source: 'pos',
      status,
      notes: order.notes || '',
      subtotal: order.subTotal.toFixed(2),
      discount_amount: discountAmount.toFixed(2),
      tax_amount: order.taxAmount.toFixed(2),
      total_amount: order.totalAmount.toFixed(2),
      items: order.items.map((item: RestaurantCartItem, idx: number) => ({
        menu_item_id: item.menuItemId,
        product_id: item.productId,
        menu_item_name: item.name,
        quantity: Number(item.quantity),
        unit_price: Number(item.unitPrice.toFixed(6)),
        subtotal: Number(item.subtotal.toFixed(2)),
        modifiers_total: Number(this.getModifiersTotal(item).toFixed(2)),
        modifiers_snapshot: this.buildModifiersSnapshot(item),
        notes: item.notes || '',
        status: 'pending',
        line_number: idx + 1
      }))
    };
  }

  private getModifiersTotal(item: RestaurantCartItem): number {
    const modifiersTotal = (item.selectedModifiers || [])
      .reduce((sum, modifier) => sum + Number(modifier.priceAdjustment || 0), 0);
    const comboTotal = (item.selectedComboComponents || [])
      .reduce((sum, component) => sum + Number(component.priceAdjustment || 0), 0);
    return modifiersTotal + comboTotal;
  }

  private buildModifiersSnapshot(item: RestaurantCartItem): string {
    return JSON.stringify({
      modifiers: item.selectedModifiers || [],
      combo_components: item.selectedComboComponents || []
    });
  }

  private extractOrderResponse(res: any): any {
    const data = res?.data ?? res;
    return data?.order ?? data;
  }

  private afterSent(orderId: ApiEntityId, sentSignature: string): void {
    this.isSentToKitchen = true;
    this.lastSentSignature = sentSignature;
    this.kitchenDisplayService.broadcastOrderStatusChanged(orderId, 'pending');
    this.kitchenDisplayService.broadcastRefresh();
  }

  /**
   * Generates the live App Clip order-tracking QR, broadcasts full order details + QR
   * to the Customer Facing Display, and fires a non-blocking Kitchen Order Ticket (KOT).
   */
  private notifyCustomerDisplayAndKitchenPrinter(
    orderId: ApiEntityId,
    orderNumber: string | null
  ): void {
    const baseOrder = this.store.selectSnapshot(RestaurantOrderState.selectOrder) || this.orderState;
    if (!baseOrder || !baseOrder.items.length) return;

    const orderSnapshot: RestaurantOrderStateModel = {
      ...baseOrder,
      orderId: toApiPathId(orderId),
      orderNumber: orderNumber || baseOrder.orderNumber,
      status: 'pending'
    };

    const storeData = this.storeService.getStoreData() as any;
    const storeId = Number(storeData?.id || localStorage.getItem('store_id') || 0) || 0;
    const storeName = storeData?.name || localStorage.getItem('store_name') || '';
    const currency = localStorage.getItem('currency_code') || 'SAR';
    const cartSnapshot = CustomerDisplayService.mapRestaurantOrderToCart(orderSnapshot);

    // 1. Broadcast to Customer Facing Display immediately (and enrich with App Clip QR once minted)
    this.customerDisplayService.broadcastOrderSentToKitchen(orderSnapshot, null, 'order_tracker', null);
    void this.orderQrService
      .generateOrderTrackingQr(cartSnapshot, {
        currency,
        storeName,
        storeId,
        orderNumber: orderSnapshot.orderNumber || undefined
      })
      .then((qrResult) => {
        this.customerDisplayService.broadcastOrderSentToKitchen(
          orderSnapshot,
          qrResult.dataUrl,
          qrResult.mode,
          qrResult.url ?? null
        );
      })
      .catch((err) => {
        console.warn('⚠️ Failed to generate App Clip QR for kitchen order:', err);
      });

    // 2. Dispatch non-blocking Kitchen Order Ticket (KOT) to station/kitchen printer
    const session = this.sessionService.getActiveSession();
    const orgId = Number(storeData?.organization_id ?? storeData?.org_id);
    void this.printerService.printKitchenTicket({
      org_id: Number.isInteger(orgId) && orgId > 0 ? orgId : undefined,
      printer: { mode: 'usb', printer_name: 'POS-Kitchen' },
      receipt: {
        is_kitchen_ticket: true,
        receipt_number: orderSnapshot.orderNumber || `KOT-${orderId}`,
        order_id: orderSnapshot.orderId,
        order_type: orderSnapshot.orderType,
        table_name: orderSnapshot.tableName || 'Takeaway',
        store_id: storeId,
        cashier: session?.cashier_name || localStorage.getItem('cashier_name') || '',
        customer: orderSnapshot.customer?.name || 'Walk-in Guest',
        notes: orderSnapshot.notes || '',
        items: orderSnapshot.items.map((i) => ({
          name: i.name,
          qty: i.quantity,
          price: i.unitPrice,
          modifiers: (i.selectedModifiers || []).map((m) => m.name),
          notes: i.notes || ''
        }))
      }
    });
  }

  formatAmount(amount: number | string | null | undefined): string {
    const num = Number(amount) || 0;
    const isAr = this.translate.currentLang === 'ar';
    const currency = isAr ? 'ر.س' : 'SAR';
    return `${num.toFixed(2)} ${currency}`;
  }

  getOrderTypeTitle(): string {
    if (this.orderState?.orderType === 'dine-in') {
      return this.orderState?.tableName || this.translate.instant('POS.RESTAURANT.DINE_IN_TABLE');
    }
    return this.translate.instant('POS.RESTAURANT.TAKE_AWAY_ORDER');
  }

  getOrderStatusLabel(): string {
    const status = String(this.orderState?.status || 'draft').toLowerCase();
    if (status === 'confirmed') return this.translate.instant('POS.RESTAURANT.STATUS_CONFIRMED');
    if (status === 'draft') return this.translate.instant('POS.RESTAURANT.STATUS_DRAFT');
    if (status === 'pending') return this.translate.instant('POS.RESTAURANT.STATUS_PENDING');
    return status.charAt(0).toUpperCase() + status.slice(1);
  }
}
