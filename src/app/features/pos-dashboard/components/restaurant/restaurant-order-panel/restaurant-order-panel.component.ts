import { Component, OnInit, OnDestroy } from '@angular/core';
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
  UpdateRestaurantCustomer
} from '../../../../../core/store/restaurant/restaurant-order.actions';
import { RestaurantApiService, RestaurantOrder } from '../../../../../core/services/restaurant-api.service';
import { StoreService } from '../../../../../core/services/store.service';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';
import { AddCustomerComponent } from '../../add-customer/add-customer.component';
import { NavPermissionService } from '../../../../../core/services/nav-permission.service';

@Component({
  selector: 'app-restaurant-order-panel',
  standalone: true,
  imports: [CommonModule, AddCustomerComponent],
  templateUrl: './restaurant-order-panel.component.html'
})
export class RestaurantOrderPanelComponent implements OnInit, OnDestroy {
  public orderState: RestaurantOrderStateModel | null = null;
  public isSubmitting: boolean = false;
  public showCustomerModal: boolean = false;
  public canCreateCustomer: boolean = true;
  public canViewCustomerList: boolean = true;
  private sub: Subscription | null = null;

  constructor(
    private store: Store,
    private router: Router,
    private restaurantApi: RestaurantApiService,
    private storeService: StoreService,
    private sessionService: CashierSessionService,
    private navPermission: NavPermissionService,
    private toastr: ToastrService
  ) {}

  ngOnInit(): void {
    this.canCreateCustomer = this.navPermission.canCreateCustomer();
    this.sub = this.store.select(RestaurantOrderState.selectOrder).subscribe(state => {
      this.orderState = state;
    });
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

  proceedToCheckout(): void {
    if (!this.orderState || this.orderState.items.length === 0) {
      this.toastr.warning('Cart is empty.');
      return;
    }
    this.router.navigate(['/dashboard/restaurant-checkout']);
  }
}
