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
import { toApiPathId } from '../../../../../core/utils/api-ids';
import { StoreService } from '../../../../../core/services/store.service';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';
import { AddCustomerComponent } from '../../add-customer/add-customer.component';
import { DiscountsComponent } from '../../discounts/discounts.component';
import { NavPermissionService } from '../../../../../core/services/nav-permission.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { KitchenDisplayService } from '../../../../../core/services/kitchen-display.service';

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
    private kitchenDisplayService: KitchenDisplayService
  ) {}

  ngOnInit(): void {
    this.canCreateCustomer = this.navPermission.canCreateCustomer();
    
    // Auto-open customer selection modal if no customer has been assigned yet
    const currentOrder = this.store.selectSnapshot(RestaurantOrderState.selectOrder);
    if (!currentOrder?.customer?.name) {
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

      const isConfirmed = restOrder?.status === 'confirmed'
        || restOrder?.status === 'preparing'
        || restOrder?.status === 'ready'
        || restOrder?.status === 'served';

      if (isConfirmed && !this.isSentToKitchen) {
        this.isSentToKitchen = true;
        this.lastSentSignature = this.buildOrderSignature();
      } else if (!isConfirmed && !restOrder?.orderId && currentItems.length === 0) {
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
    this.showCustomerModal = true;
  }

  closeCustomerModal(): void {
    this.showCustomerModal = false;
  }

  clearCustomer(): void {
    this.store.dispatch(new UpdateRestaurantCustomer({ id: '', name: '', mobileNo: '', avatar: '', taxNumber: '' }));
  }

  openTableModal(): void {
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
    const tableName = table.table_name || `Table ${table.table_number}`;
    this.store.dispatch(new SetTable(table.id, tableName));
    this.store.dispatch(new SetOrderType('dine-in'));
    this.showTableModal = false;
    this.toastr.info(`Assigned to ${tableName}`);
  }

  selectTakeaway(): void {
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
    this.store.dispatch(new IncrementRestaurantItemQty(itemId));
  }

  decrementItem(itemId: string): void {
    this.store.dispatch(new DecrementRestaurantItemQty(itemId));
  }

  removeItem(itemId: string): void {
    this.store.dispatch(new RemoveRestaurantItem(itemId));
  }

  clearOrder(): void {
    if (!confirm('Are you sure you want to clear this order?')) {
      return;
    }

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
    const storeData = this.storeService.getStoreData();
    const cashierId = parseInt(localStorage.getItem('cashier_id') || '1');
    const sessionId = String(this.sessionService.getActiveSession()?.id || '');

    const payload: RestaurantOrder = {
      store_id: storeData?.id || 1,
      table_id: this.orderState.tableId,
      cashier_id: cashierId,
      cashier_session_id: sessionId,
      customer_id: this.orderState.customer?.id ? String(this.orderState.customer.id) : null,
      order_number: this.orderState.orderNumber || `RO-${Date.now().toString().slice(-6)}`,
      order_source: 'pos',
      status: 'confirmed',
      subtotal: this.orderState.subTotal.toFixed(2),
      tax_amount: this.orderState.taxAmount.toFixed(2),
      total_amount: this.orderState.totalAmount.toFixed(2),
      items: this.orderState.items.map((i: RestaurantCartItem, idx: number) => ({
        menu_item_id: i.menuItemId,
        quantity: i.quantity.toString(),
        unit_price: i.unitPrice.toFixed(2),
        subtotal: i.subtotal.toFixed(2),
        modifiers_snapshot: JSON.stringify(i.selectedModifiers),
        notes: i.notes || '',
        line_number: idx + 1
      }))
    };

    if (this.orderState.orderId) {
      // Update existing order status to confirmed
      this.restaurantApi.updateOrderStatus(this.orderState.orderId, 'confirmed').subscribe({
        next: () => {
          this.store.dispatch(new SetRestaurantOrderStatus('confirmed'));
          this.toastr.success('Order sent to kitchen!');
          this.isSubmitting = false;
        },
        error: () => {
          this.toastr.error('Failed to send order to kitchen.');
          this.isSubmitting = false;
        }
      });
    } else {
      // Create order first
      this.restaurantApi.createOrder(payload).subscribe({
        next: (res: any) => {
          const newId = String(res.id || res.data?.id || '');
          this.store.dispatch(new SetRestaurantOrderId(newId || null, payload.order_number));
          this.store.dispatch(new SetRestaurantOrderStatus('confirmed'));
          this.toastr.success(`Order ${payload.order_number} sent to kitchen!`);
          this.isSubmitting = false;
        },
        error: () => {
          this.toastr.error('Failed to create restaurant order.');
          this.isSubmitting = false;
        }
      });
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

  sendToKitchenPromise(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.orderState || this.orderState.items.length === 0) {
        reject(new Error('Please add items to the order first.'));
        return;
      }

      if (this.isSentToKitchen && !this.hasUnsentChanges) {
        resolve();
        return;
      }


      const storeData = this.storeService.getStoreData();
      const cashierId = parseInt(localStorage.getItem('cashier_id') || '1');
      const sessionId = String(this.sessionService.getActiveSession()?.id || '');

      const payload: RestaurantOrder = {
        store_id: storeData?.id || 1,
        table_id: this.orderState!.tableId,
        cashier_id: cashierId,
        cashier_session_id: sessionId,
        customer_id: this.orderState!.customer?.id ? String(this.orderState!.customer.id) : null,
        order_number: this.orderState!.orderNumber || `RO-${Date.now().toString().slice(-6)}`,
        order_source: 'pos',
        status: 'confirmed',
        subtotal: this.orderState!.subTotal.toFixed(2),
        tax_amount: this.orderState!.taxAmount.toFixed(2),
        total_amount: this.orderState!.totalAmount.toFixed(2),
        items: this.orderState!.items.map((i: RestaurantCartItem, idx: number) => ({
          menu_item_id: i.menuItemId,
          quantity: i.quantity.toString(),
          unit_price: i.unitPrice.toFixed(2),
          subtotal: i.subtotal.toFixed(2),
          modifiers_snapshot: JSON.stringify(i.selectedModifiers),
          notes: i.notes || '',
          line_number: idx + 1
        }))
      };

      if (this.orderState!.orderId) {
        this.restaurantApi.updateOrderStatus(this.orderState!.orderId, 'confirmed').subscribe({
          next: () => {
            this.store.dispatch(new SetRestaurantOrderStatus('confirmed'));
            resolve();
          },
          error: (err) => reject(err)
        });
      } else {
        this.restaurantApi.createOrder(payload).subscribe({
          next: (res: any) => {
            const newId = String(res.id || res.data?.id || '');
            this.store.dispatch(new SetRestaurantOrderId(newId || null, payload.order_number));
            this.store.dispatch(new SetRestaurantOrderStatus('confirmed'));
            resolve();
          },
          error: (err) => reject(err)
        });
      }

      // Capture what was actually sent. If the cashier edits the order while
      // the request is in flight, the difference remains "unsent".
      const sentSignature = this.buildOrderSignature();
      const existingOrderId = this.orderState.orderId;

      if (existingOrderId) {
        // The order already exists on the server: push the latest items/totals.
        this.restaurantApi.updateOrder(existingOrderId, payload).subscribe({
          next: (res: any) => {
            const serverOrder = this.extractOrderResponse(res);
            const serverOrderNumber = serverOrder?.order_number
              || this.orderState?.orderNumber
              || payload.order_number
              || null;

            this.store.dispatch(new SetRestaurantOrderId(existingOrderId, serverOrderNumber));
            this.store.dispatch(new SetRestaurantOrderStatus('confirmed'));
            this.afterSent(existingOrderId, sentSignature);
            resolve();
          },
          error: (err: any) => reject(err)
        });
        return;
      }

      this.restaurantApi.createOrder(payload).subscribe({
        next: (res: any) => {
          const serverOrder = this.extractOrderResponse(res);
          const newId = Number(res?.id ?? serverOrder?.id);

          if (!Number.isInteger(newId) || newId <= 0) {
            reject(new Error('The server did not return a valid order ID. The order was not sent.'));
            return;
          }

          this.store.dispatch(new SetRestaurantOrderId(toApiPathId(newId), serverOrder?.order_number || null));
          this.store.dispatch(new SetRestaurantOrderStatus('confirmed'));
          this.kitchenDisplayService.broadcastNewOrder({
            ...payload,
            ...serverOrder,
            id: newId,
            table_name: this.orderState?.tableName
          });
          this.afterSent(newId, sentSignature);
          resolve();
        },
        error: (err: any) => reject(err)
      });
    });
  }

  async proceedToCheckout(): Promise<void> {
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

  private buildOrderPayload(): RestaurantOrder {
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

    const customerId = Number(order.customer?.id);
    const discountAmount = Number(((order.subTotal * (order.discountPercentage || 0)) / 100).toFixed(2));

    return {
      store_id: storeId,
      table_id: order.tableId,
      cashier_id: session.cashier_id,
      cashier_session_id: session.id,
      customer_id: Number.isInteger(customerId) && customerId > 0 ? customerId : null,
      // The server generates the order number when this is empty.
      order_number: order.orderNumber || '',
      order_source: 'pos',
      status: 'confirmed',
      notes: order.notes || '',
      subtotal: order.subTotal.toFixed(2),
      discount_amount: discountAmount.toFixed(2),
      tax_amount: order.taxAmount.toFixed(2),
      total_amount: order.totalAmount.toFixed(2),
      items: order.items.map((item: RestaurantCartItem, idx: number) => ({
        menu_item_id: item.menuItemId,
        product_id: item.productId,
        menu_item_name: item.name,
        quantity: item.quantity.toString(),
        unit_price: item.unitPrice.toFixed(2),
        subtotal: item.subtotal.toFixed(2),
        modifiers_total: this.getModifiersTotal(item).toFixed(2),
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
    this.kitchenDisplayService.broadcastOrderStatusChanged(orderId, 'confirmed');
    this.kitchenDisplayService.broadcastRefresh();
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
    const s = this.orderState?.status;
    if (s === 'confirmed') return this.translate.instant('POS.RESTAURANT.STATUS_CONFIRMED');
    return this.translate.instant('POS.RESTAURANT.STATUS_DRAFT');
  }
}
