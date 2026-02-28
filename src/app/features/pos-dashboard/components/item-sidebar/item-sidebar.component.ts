import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AddCustomerComponent } from '../add-customer/add-customer.component';
import { DiscountsComponent } from '../discounts/discounts.component';
import { ConfirmModalComponent } from '../confirm-modal/confirm-modal.component';
import { Subject, takeUntil } from 'rxjs';
import {
    CartStateModel,
    CustomerInfo,
    CartItem,
} from '../../../../core/store/cart/cart.model';
import { Store } from '@ngxs/store';
import { Inject } from '@angular/core';
import { CartState } from '../../../../core/store/cart/cart.state';
import {
    UpdateItem,
    RemoveItem,
    ClearCart,
    SetOrderId,
} from '../../../../core/store/cart/cart.actions';
import { ToastrService } from 'ngx-toastr';
import { CartApiService } from '../../../../core/services/cart-api.service';

@Component({
    selector: 'app-item-sidebar',
    standalone: true,
    imports: [
        CommonModule,
        FormsModule,
        AddCustomerComponent,
        DiscountsComponent,
        ConfirmModalComponent,
    ],
    templateUrl: './item-sidebar.component.html',
})
export class ItemSidebarComponent implements OnInit, OnDestroy {
    public activeTab: any;
    public isCartView: boolean = true;
    public isCartModalVisible: boolean = false;
    public isCheckingOut: boolean = false;

    public cart!: CartStateModel;
    public customer?: CustomerInfo;

    private destroy$ = new Subject<void>();

    constructor(
      @Inject(Store) private store: Store,
        private router: Router,
        private toasty: ToastrService,
        private cartApi: CartApiService
    ) {}

    ngOnInit() {
        this.store
            .select(CartState.selectCart)
            .pipe(takeUntil(this.destroy$))
            .subscribe((cart) => {
                this.cart = cart;
                if (this.cart && this.cart?.customer) {
                    this.customer = cart.customer;
                }
            });
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }

    /** Toggle customer view */
    toggleCustomerView(tab: any) {
        this.activeTab = 'customer';
        this.isCartView = false;
    }

    /** Toggle discount view */
    toggleDiscountView(tab: any) {
        this.activeTab = 'discount';
        this.isCartView = false;
    }

    /** Toggle back to cart view */
    toggleCartView() {
        this.activeTab = '';
        this.isCartView = true;
    }

    /** Clear active tab (called by child components) */
    onClearActiveTab() {
        this.activeTab = null;
        this.isCartView = true;
    }

    /** Increase item quantity */
    increaseItemQuantity(item: CartItem): void {
        const updatedItem: CartItem = { ...item, quantity: item.quantity + 1 };
        this.store.dispatch(new UpdateItem(updatedItem));
    }

    /** Decrease item quantity, remove if reaches 0 */
    decreaseItemQuantity(item: CartItem): void {
        if (item.quantity > 1) {
            const updatedItem: CartItem = { ...item, quantity: item.quantity - 1 };
            this.store.dispatch(new UpdateItem(updatedItem));
        } else {
            this.removeItem(item);
        }
    }

    /** Remove a specific item from cart */
    removeItem(item: CartItem): void {
        this.store.dispatch(new RemoveItem(item.id));
        this.toasty.info('Item removed from cart');
    }

    /** Show clear-cart confirmation modal */
    showCartModal() {
        this.isCartModalVisible = true;
    }

    /** Clear entire cart */
    clearCart() {
        this.store.dispatch(new ClearCart());
        this.isCartModalVisible = false;
        this.toasty.success('Cart cleared');
    }

    /**
     * Proceed to payment:
     * 1. Calls POST /api/carts/{id}/checkout
     * 2. Saves the returned order ID to cart state
     * 3. Navigates to the checkout page
     */
    async proceedToPayment(): Promise<void> {
        if (!this.cart?.customer?.name) {
            this.toasty.warning('Please add a customer before proceeding');
            return;
        }

        if (!this.cart?.items || this.cart.items.length === 0) {
            this.toasty.warning('Cart is empty');
            return;
        }

        const cartId = this.cart?.cartId;
        if (!cartId) {
            this.toasty.error('Cart is not initialized. Please add a customer first.');
            return;
        }

        this.isCheckingOut = true;
        try {
            const response = await this.cartApi.checkoutCart(cartId);

            // Extract order ID — handles { data: { id } }, { data: { order_id } }, { id }, { order_id }
            const orderId =
                response?.data?.id ??
                response?.data?.order_id ??
                response?.id ??
                response?.order_id ??
                null;

            if (orderId) {
                this.store.dispatch(new SetOrderId(orderId));
                console.log('✅ Order ID saved to state:', orderId);
            } else {
                console.warn('⚠️ No order ID found in checkout response:', response);
            }

            this.router.navigate(['/dashboard/checkout']);
        } catch (err: any) {
            console.error('❌ Checkout failed:', err);
            this.toasty.error(
                err?.error?.message ?? 'Checkout failed. Please try again.'
            );
        } finally {
            this.isCheckingOut = false;
        }
    }
}