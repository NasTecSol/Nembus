import { Component, OnInit, OnDestroy, ChangeDetectorRef, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { Subscription, combineLatest } from 'rxjs';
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
  UpdateRestaurantCustomer
} from '../../../../../core/store/restaurant/restaurant-order.actions';
import { RestaurantApiService, RestaurantOrder } from '../../../../../core/services/restaurant-api.service';
import { StoreService } from '../../../../../core/services/store.service';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';
import { AddCustomerComponent } from '../../add-customer/add-customer.component';
import { NavPermissionService } from '../../../../../core/services/nav-permission.service';
import { CartApiService } from '../../../../../core/services/cart-api.service';
import { CartState } from '../../../../../core/store/cart/cart.state';
import { SetOrderId, ClearCart } from '../../../../../core/store/cart/cart.actions';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

@Component({
  selector: 'app-restaurant-order-panel',
  standalone: true,
  imports: [CommonModule, AddCustomerComponent, TranslateModule],
  templateUrl: './restaurant-order-panel.component.html'
})
export class RestaurantOrderPanelComponent implements OnInit, OnDestroy {
  @ViewChild('restaurantItemsContainer') private restaurantItemsContainer?: ElementRef;
  public orderState: RestaurantOrderStateModel | null = null;
  public isSubmitting: boolean = false;
  public showCustomerModal: boolean = false;
  public canCreateCustomer: boolean = true;
  public canViewCustomerList: boolean = true;
  public showProceedOverlay: boolean = false;
  private sub: Subscription | null = null;
  private prevItemsCount: number = 0;

  constructor(
    private store: Store,
    private router: Router,
    private restaurantApi: RestaurantApiService,
    private storeService: StoreService,
    private sessionService: CashierSessionService,
    private navPermission: NavPermissionService,
    private toastr: ToastrService,
    private cdr: ChangeDetectorRef,
    private cartApi: CartApiService,
    public translate: TranslateService
  ) {}

  ngOnInit(): void {
    this.canCreateCustomer = this.navPermission.canCreateCustomer();
    
    // Auto-open customer selection modal if no customer has been assigned yet
    const currentOrder = this.store.selectSnapshot(RestaurantOrderState.selectOrder);
    if (!currentOrder?.customer?.name) {
      this.showCustomerModal = true;
    }

    this.sub = combineLatest([
      this.store.select(CartState.selectCart),
      this.store.select(RestaurantOrderState.selectOrder)
    ]).subscribe(([cart, restOrder]) => {
      const newCount = cart?.items?.length ?? 0;
      const isNewItemAdded = newCount > this.prevItemsCount;
      this.prevItemsCount = newCount;

      this.orderState = {
        orderId: restOrder?.orderId || null,
        orderNumber: restOrder?.orderNumber || null,
        orderType: restOrder?.orderType || 'takeaway',
        tableId: restOrder?.tableId || null,
        tableName: restOrder?.tableName || null,
        status: restOrder?.status || 'draft',
        discountPercentage: restOrder?.discountPercentage || 0,
        customer: restOrder?.customer || cart?.customer,
        
        items: (cart?.items || []).map((i: any) => ({
          id: i.id,
          menuItemId: i.menuItemId || i.id,
          name: i.name,
          basePrice: i.price,
          quantity: i.quantity,
          unitPrice: i.price,
          subtotal: i.price * i.quantity,
          selectedModifiers: i.selectedModifiers || [],
          notes: i.notes || '',
          cartItemId: i.cartItemId
        })),
        subTotal: cart?.subTotal || 0,
        taxAmount: cart?.taxAmount || 0,
        totalAmount: cart?.totalAmount || 0,
        totalQuantity: cart?.totalQuantity || 0
      };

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
    this.store.dispatch(new UpdateRestaurantCustomer({ id: 0, name: '', mobileNo: '', avatar: '', taxNumber: '' }));
  }

  ngOnDestroy(): void {
    if (this.sub) {
      this.sub.unsubscribe();
    }
  }

  async incrementItem(itemId: string): Promise<void> {
    const item = this.orderState?.items.find(i => i.id === itemId);
    this.store.dispatch(new IncrementRestaurantItemQty(itemId));
    const cartId = this.store.selectSnapshot(CartState.selectCart)?.cartId;
    if (item && item.cartItemId && cartId) {
      try {
        await this.cartApi.updateCartItemQuantity(item.cartItemId, item.quantity + 1);
        this.cartApi.scheduleCartRefresh(cartId, this.store);
      } catch (e) {
        console.warn('⚠️ Could not update cart item quantity on server:', e);
      }
    }
  }

  async decrementItem(itemId: string): Promise<void> {
    const item = this.orderState?.items.find(i => i.id === itemId);
    this.store.dispatch(new DecrementRestaurantItemQty(itemId));
    const cartId = this.store.selectSnapshot(CartState.selectCart)?.cartId;
    if (item && item.cartItemId && cartId) {
      try {
        if (item.quantity > 1) {
          await this.cartApi.updateCartItemQuantity(item.cartItemId, item.quantity - 1);
        } else {
          await this.cartApi.deleteCartItem(item.cartItemId);
        }
        this.cartApi.scheduleCartRefresh(cartId, this.store);
      } catch (e) {
        console.warn('⚠️ Could not update cart item quantity on server:', e);
      }
    }
  }

  async removeItem(itemId: string): Promise<void> {
    const item = this.orderState?.items.find(i => i.id === itemId);
    this.store.dispatch(new RemoveRestaurantItem(itemId));
    const cartId = this.store.selectSnapshot(CartState.selectCart)?.cartId;
    if (item && item.cartItemId && cartId) {
      try {
        await this.cartApi.deleteCartItem(item.cartItemId);
        this.cartApi.scheduleCartRefresh(cartId, this.store);
      } catch (e) {
        console.warn('⚠️ Could not remove item from cart on server:', e);
      }
    }
  }

  clearOrder(): void {
    if (confirm('Are you sure you want to clear this order?')) {
      this.store.dispatch(new ClearRestaurantOrder());
    }
  }

  sendToKitchen(): void {
    if (!this.orderState || this.orderState.items.length === 0) {
      this.toastr.warning('Please add items to the order first.');
      return;
    }

    this.isSubmitting = true;
    const storeData = this.storeService.getStoreData();
    const cashierId = parseInt(localStorage.getItem('cashier_id') || '1');
    const sessionId = this.sessionService.getActiveSession()?.id || 1;

    const payload: RestaurantOrder = {
      store_id: storeData?.id || 1,
      table_id: this.orderState.tableId,
      cashier_id: cashierId,
      cashier_session_id: sessionId,
      customer_id: this.orderState.customer?.id ? parseInt(String(this.orderState.customer.id)) : null,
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
          const newId = res.id || res.data?.id || 999;
          this.store.dispatch(new SetRestaurantOrderId(newId, payload.order_number));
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
  }

  sendToKitchenPromise(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.orderState?.status === 'confirmed') {
        resolve();
        return;
      }

      const storeData = this.storeService.getStoreData();
      const cashierId = parseInt(localStorage.getItem('cashier_id') || '1');
      const sessionId = this.sessionService.getActiveSession()?.id || 1;

      const payload: RestaurantOrder = {
        store_id: storeData?.id || 1,
        table_id: this.orderState!.tableId,
        cashier_id: cashierId,
        cashier_session_id: sessionId,
        customer_id: this.orderState!.customer?.id ? parseInt(String(this.orderState!.customer.id)) : null,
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
            const newId = res.id || res.data?.id || 999;
            this.store.dispatch(new SetRestaurantOrderId(newId, payload.order_number));
            this.store.dispatch(new SetRestaurantOrderStatus('confirmed'));
            resolve();
          },
          error: (err) => reject(err)
        });
      }
    });
  }

  async proceedToCheckout(): Promise<void> {
    const cartState = this.store.selectSnapshot(CartState.selectCart);
    const cartId = cartState?.cartId;

    if (!cartState?.items || cartState.items.length === 0) {
      this.toastr.warning('Cart is empty.');
      return;
    }

    if (!cartId) {
      this.toastr.error('Cart not initialized.');
      return;
    }

    this.isSubmitting = true;
    try {
      // Automate sending order to kitchen first
      await this.sendToKitchenPromise();
      this.toastr.success('Order automatically sent to kitchen!');
      
      // Delay opening the overlay slightly to let the toast render and register
      setTimeout(() => {
        this.showProceedOverlay = true;
        this.cdr.detectChanges();
      }, 150);
    } catch (err: any) {
      console.error('❌ Auto send to kitchen failed:', err);
      this.toastr.error('Failed to send order to kitchen.');
    } finally {
      this.isSubmitting = false;
    }
  }

  async confirmProceedNow(): Promise<void> {
    const cartState = this.store.selectSnapshot(CartState.selectCart);
    const cartId = cartState?.cartId;

    if (!cartId) {
      this.toastr.error('Cart not initialized.');
      return;
    }

    this.isSubmitting = true;
    try {
      const response = await this.cartApi.checkoutCart(cartId);

      const orderId =
        response?.data?.id ??
        response?.data?.order_id ??
        response?.id ??
        response?.order_id ??
        null;

      if (orderId) {
        this.store.dispatch(new SetOrderId(orderId));
        console.log('✅ Cart converted to order on server:', orderId);
      }

      this.showProceedOverlay = false;
      this.router.navigate(['/dashboard/checkout']);
    } catch (err: any) {
      console.error('❌ Checkout failed:', err);
      this.toastr.error(err?.error?.message || 'Checkout failed.');
    } finally {
      this.isSubmitting = false;
    }
  }

  async confirmPayLater(): Promise<void> {
    const cartState = this.store.selectSnapshot(CartState.selectCart);
    const cartId = cartState?.cartId;

    this.isSubmitting = true;
    try {
      if (cartId) {
        await this.cartApi.deleteCart(cartId);
      }
    } catch (e) {
      console.warn('⚠️ Failed to delete cart on backend during pay later/void:', e);
    } finally {
      // Clear order and cart locally to void transaction
      this.store.dispatch(new ClearRestaurantOrder());
      this.store.dispatch(new ClearCart());
      this.toastr.success('Transaction voided successfully.');
      this.showProceedOverlay = false;
      this.isSubmitting = false;
      // Navigate back to restaurant tables
      this.router.navigate(['/dashboard/restaurant-tables']);
    }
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
