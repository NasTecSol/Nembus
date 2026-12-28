import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, ViewChild, ElementRef, inject } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AddCustomerComponent } from '../add-customer/add-customer.component';
import { DiscountsComponent } from '../discounts/discounts.component';
import { ConfirmModalComponent } from '../confirm-modal/confirm-modal.component';
import { AbandonedOrdersComponent } from '../abandoned-orders/abandoned-orders.component';
import { Subject, takeUntil } from 'rxjs';
import { CartUIService } from '../../../../core/services/cart-ui.service';
import {
    CartStateModel,
    CustomerInfo,
    CartItem,
} from '../../../../core/store/cart/cart.model';
import { Store } from '@ngxs/store';
import { CartState } from '../../../../core/store/cart/cart.state';
import {
    UpdateItem,
    RemoveItem,
    ClearCart,
    SetOrderId,
    SetCartNotes,
} from '../../../../core/store/cart/cart.actions';
import { ToastrService } from 'ngx-toastr';
import { TranslateService } from '@ngx-translate/core';
import { CartApiService } from '../../../../core/services/cart-api.service';
import { NavPermissionService } from '../../../../core/services/nav-permission.service';
import { SalesMode, StoreService } from '../../../../core/services/store.service';
import { ProductService } from '../../../../core/services/product.service';
import { CurrencyService } from '../../../../core/services/currency.service';
import { getCartLinePackage, getCartLineProductId, getCartLineStockFactor, getProductStockUsage } from '../../../../core/utils/wholesale-stock';
import { TranslateModule } from '@ngx-translate/core'; 

@Component({
    selector: 'app-item-sidebar',
    standalone: true,
    imports: [
        CommonModule,
        FormsModule,
        AddCustomerComponent,
        DiscountsComponent,
        ConfirmModalComponent,
        AbandonedOrdersComponent,
        TranslateModule
    ],
    templateUrl: './item-sidebar.component.html',
})
// Cosmetic comment to force re-evaluation of types in template
export class ItemSidebarComponent implements OnInit, OnDestroy {
    public readonly currencyService = inject(CurrencyService);
    @ViewChild('cartItemsContainer') private cartItemsContainer?: ElementRef;
    public activeTab: any;
    public isCartView: boolean = true;
    public isCartModalVisible: boolean = false;
    public isCheckingOut: boolean = false;
    public selectedCartPaymentMethod: 'cash' | 'card' | 'partial' = 'cash';
    /** True if the logged-in user has the add_customer permission */
    public canCreateCustomer: boolean = false;
    /** True if the logged-in user has the customer_list permission */
    public canViewCustomerList: boolean = false;
    /** True if the logged-in user can access the cart */
    public canAccessCart: boolean = false;
    /** True if the logged-in user can apply discounts */
    public canApplyDiscounts: boolean = false;
    public canAddItemsToCart: boolean = false;
    public canDeleteItemsFromCart: boolean = false;
    public canDraftOrders: boolean = false;
    public currentSalesMode: SalesMode = 'all';

    public cart: CartStateModel = {
        items: [],
        subTotal: 0,
        taxAmount: 0,
        totalAmount: 0,
        totalQuantity: 0,
        discount: 0
    };
    public customer?: CustomerInfo;
    public abandonedCartsCount: number = 0;
    /** Controls the draft-limit-reached blocking modal */
    public isDraftLimitModalVisible: boolean = false;
    /** Stores the configured max draft limit for display in the modal */
    public draftLimitMax: number = 0;

    // Keypad overlay
    public keypadItem: CartItem | null = null;
    public keypadValue: string = '';
    public keypadVisible: boolean = false;
    public keypadClosing: boolean = false;

    private destroy$ = new Subject<void>();
    private prevItemsCount: number = 0;

    constructor(
        private store: Store,
        private router: Router,
        private toasty: ToastrService,
        private cartApi: CartApiService,
        private navPermission: NavPermissionService,
        private storeService: StoreService,
        private productService: ProductService,
        private translate: TranslateService,
        private cartUIService: CartUIService
    ) {}

    ngOnInit() {
        // Read permission once
        this.canCreateCustomer = this.navPermission.canCreateCustomer();
        this.canViewCustomerList = this.navPermission.hasAccess('customer_list');
        this.canAccessCart = this.navPermission.canAccessCart();
        this.canApplyDiscounts = this.navPermission.canApplyDiscounts();
        this.canAddItemsToCart = this.navPermission.canAddItemsToCart();
        this.canDeleteItemsFromCart = this.navPermission.canDeleteItemsFromCart();
        this.canDraftOrders = this.navPermission.canDraftOrders();
        this.loadAbandonedCartsCount();
        this.storeService.selectedSalesMode$
            .pipe(takeUntil(this.destroy$))
            .subscribe(mode => this.currentSalesMode = mode);

        this.store
            .select(CartState.selectCart)
            .pipe(takeUntil(this.destroy$))
            .subscribe((cart) => {
                const newCount = cart?.items?.length ?? 0;
                const isNewItemAdded = newCount > this.prevItemsCount;
                this.prevItemsCount = newCount;

                this.cart = cart;
                if (this.cart && this.cart?.customer) {
                    this.customer = cart.customer;
                }

                if (isNewItemAdded) {
                    this.scrollToBottom();
                }
            });

        // When the cart becomes visible, if no customer is selected yet and cart has no items,
        // automatically open the customer selection panel ONLY if no expired draft orders exist!
        this.cartUIService.cartVisible$
            .pipe(takeUntil(this.destroy$))
            .subscribe(async visible => {
                if (visible) {
                    const isBlocked = await this.checkForExpiredDraftsAndBlock();
                    if (isBlocked) return;

                    if (!this.cart?.customer?.name && (!this.cart?.items || this.cart.items.length === 0)) {
                        this.activeTab = 'customer';
                        this.isCartView = false;
                    }
                }
            });
    }

    private scrollToBottom(): void {
        setTimeout(() => {
            if (this.cartItemsContainer?.nativeElement) {
                this.cartItemsContainer.nativeElement.scrollTo({
                    top: this.cartItemsContainer.nativeElement.scrollHeight,
                    behavior: 'smooth'
                });
            }
        }, 100);
    }

    async loadAbandonedCartsCount(): Promise<void> {
        try {
            const response = await this.cartApi.getDraftsByCashier();
            const carts: any[] = (Array.isArray(response?.data) ? response.data : response?.data?.carts) || response?.carts || [];
            this.abandonedCartsCount = carts.length;

            // Automatically check if any draft order is expired on page load ONLY IF no active cart is loaded
            const currentCartId = this.cart?.cartId || this.store.selectSnapshot(CartState.selectCart)?.cartId;
            if (!currentCartId) {
                const expiredCart = carts.find(cart => this.storeService.isCartExpired(cart.created_at || cart.converted_at));
                if (expiredCart) {
                    console.log('⚠️ Expired draft order detected on page load. Auto-opening abandoned orders panel:', expiredCart);
                    this.activeTab = 'abandoned_orders';
                    this.isCartView = false;
                    this.cartUIService.openCart();
                }
            }
        } catch (err) {
            console.warn('⚠️ Failed to load abandoned carts count:', err);
        }
    }

    async checkForExpiredDraftsAndBlock(): Promise<boolean> {
        // If an active cart is already loaded in state (e.g. resumed order), do not block working on or completing this cart!
        const activeCartId = this.cart?.cartId || this.store.selectSnapshot(CartState.selectCart)?.cartId;
        if (activeCartId) {
            return false;
        }

        const draftSettings = this.storeService.getDraftSettings();
        if (!draftSettings?.enabled) return false;
        try {
            const response = await this.cartApi.getDraftsByCashier();
            const carts: any[] = (Array.isArray(response?.data) ? response.data : response?.data?.carts) || response?.carts || [];
            const expiredCart = carts.find(cart => this.storeService.isCartExpired(cart.created_at || cart.converted_at));
            if (expiredCart) {
                this.toasty.warning(this.translate.instant('POS.TOAST.EXPIRED_DRAFT_BLOCK') || 'Expired draft order found. Please clear expired draft orders with Supervisor Authorization before proceeding.');
                this.activeTab = 'abandoned_orders';
                this.isCartView = false;
                return true;
            }
        } catch (e) {
            // ignore error
        }
        return false;
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }

    // ─── Display helpers ─────────────────────────────────────────────
    /** Subtotal from state (server-accurate after refresh, optimistic before) */
    get displaySubtotal(): number {
        if (!this.cart) return 0;
        const returnItems = (this.cart.items || []).filter(i => i.isReturn);
        const salesItems = (this.cart.items || []).filter(i => !i.isReturn);
        if (returnItems.length > 0 && salesItems.length === 0) {
            const returnSub = returnItems.reduce((sum, i: any) => sum + (i.subtotal !== undefined ? i.subtotal : (i.price * i.quantity)), 0);
            return -returnSub;
        }
        return this.cart.subTotal ?? 0;
    }

    /** Tax from state — never negative */
    get displayTax(): number {
        return Math.max(0, this.cart?.taxAmount ?? 0);
    }

    /** Discount amount (local or server-provided) */
    get displayDiscount(): number {
        return this.cart?.discountAmount ?? 0;
    }

    /** Grand total from state (server-accurate after refresh, optimistic before) */
    get displayTotal(): number {
        if (!this.cart) return 0;
        const returnItems = (this.cart.items || []).filter(i => i.isReturn);
        const salesItems = (this.cart.items || []).filter(i => !i.isReturn);
        if (returnItems.length > 0 && salesItems.length === 0) {
            const returnTotal = returnItems.reduce((sum, i: any) => sum + (i.totalAmount !== undefined ? i.totalAmount : (i.price * i.quantity)), 0);
            return -returnTotal;
        }
        return this.cart.totalAmount ?? 0;
    }

    /** Toggle customer view */
    async toggleCustomerView(tab: any) {
        if (await this.checkForExpiredDraftsAndBlock()) return;
        this.activeTab = 'customer';
        this.isCartView = false;
    }

    /** Toggle discount view */
    async toggleDiscountView(tab: any) {
        if (!this.canApplyDiscounts) {
            this.toasty.warning('You do not have permission to apply discounts.');
            return;
        }
        if (await this.checkForExpiredDraftsAndBlock()) return;
        this.activeTab = 'discount';
        this.isCartView = false;
    }

    /** Toggle abandoned orders view */
    toggleAbandonedOrdersView() {
        this.activeTab = 'abandoned_orders';
        this.isCartView = false;
    }

    /** Update abandoned orders count when child component fires countChanged */
    onAbandonedOrdersCountChanged(count: number): void {
        this.abandonedCartsCount = count;
    }

    /** Toggle back to cart view */
    async toggleCartView() {
        if (await this.checkForExpiredDraftsAndBlock()) return;
        if (!this.customer?.name && (!this.cart?.items || this.cart.items.length === 0)) {
            this.activeTab = 'customer';
            this.isCartView = false;
        } else {
            this.activeTab = '';
            this.isCartView = true;
        }
    }

    /** Clear active tab (called by child components) */
    async onClearActiveTab() {
        if (await this.checkForExpiredDraftsAndBlock()) return;
        if (!this.customer?.name && (!this.cart?.items || this.cart.items.length === 0)) {
            this.activeTab = 'customer';
            this.isCartView = false;
        } else {
            this.activeTab = null;
            this.isCartView = true;
        }
        this.loadAbandonedCartsCount();
    }
    // ─── Keypad Overlay ────────────────────────────────────────────────
    async openKeypad(item: CartItem): Promise<void> {
        item = await this.ensureWholesaleStock(item);
        this.keypadItem = item;
        this.keypadValue = String(item.quantity);
        this.keypadVisible = true;
    }

    closeKeypad(): void {
        this.keypadClosing = true;
        setTimeout(() => {
            this.keypadVisible = false;
            this.keypadClosing = false;
            this.keypadItem = null;
            this.keypadValue = '';
        }, 280); // match CSS transition duration
    }

    keypadPress(digit: string): void {
        if (this.keypadValue === '0') {
            this.keypadValue = digit;
        } else {
            if (this.keypadValue.length < 4) {
                this.keypadValue += digit;
            }
        }
    }

    keypadBackspace(): void {
        this.keypadValue = this.keypadValue.slice(0, -1) || '0';
    }

    async keypadConfirm(): Promise<void> {
        if (!this.canAddItemsToCart) {
            this.toasty.warning('You do not have permission to add items to the cart.');
            this.closeKeypad();
            return;
        }
        const qty = parseInt(this.keypadValue, 10);
        if (!this.keypadItem || isNaN(qty) || qty < 1) {
            this.closeKeypad();
            return;
        }
        const item = await this.ensureWholesaleStock(this.keypadItem);
        this.keypadItem = item;
        const stockLimit = this.getWholesaleStockLimit(item);
        if (this.shouldEnforceWholesaleStock(item)) {
            const factor = item.stockUnitsPerQuantity;
            const usedByOtherLines = item.productId != null
                ? getProductStockUsage(this.cart.items, Number(item.productId), undefined, item.id)
                : null;
            const step = this.getWholesaleQuantityStep(item);
            if (stockLimit === undefined || factor === undefined || qty < step || (item.wholesaleMaxQuantity != null && qty > item.wholesaleMaxQuantity) || Math.abs(qty / step - Math.round(qty / step)) > 1e-8 || usedByOtherLines === null || usedByOtherLines + qty * factor > stockLimit) {
                this.toasty.warning(stockLimit === undefined ? 'Unable to verify available wholesale stock.' : `Available stock is ${stockLimit} ${item.stockUomCode || 'units'}.`);
                return;
            }
        }
        const delta = qty - item.quantity;  // delta from current qty
        const updatedItem: CartItem = { ...item, quantity: qty };
        this.store.dispatch(new UpdateItem(updatedItem));

        // Persist to backend using delta quantity (same as +/- buttons)
        try {
            if (item.cartItemId && delta !== 0) {
                await this.cartApi.updateCartItemQuantity(item.cartItemId, delta);
            }
        } catch (e) {
            console.error('Keypad qty update failed', e);
        }
        this.triggerServerRefresh();
        this.closeKeypad();
    }
    // ───────────────────────────────────────────────────────────────────

    /** Increase item quantity */
    async increaseItemQuantity(item: CartItem): Promise<void> {
        if (!this.canAddItemsToCart) {
            this.toasty.warning('You do not have permission to add items to the cart.');
            return;
        }
        item = await this.ensureWholesaleStock(item);
        const step = this.getWholesaleQuantityStep(item);
        const newQty = item.quantity + (this.currentSalesMode === 'wholesale' ? step : 1);
        const stockLimit = this.getWholesaleStockLimit(item);
        if (this.shouldEnforceWholesaleStock(item) && item.wholesaleMaxQuantity != null && newQty > item.wholesaleMaxQuantity) {
            this.toasty.warning(`Maximum package quantity is ${item.wholesaleMaxQuantity}.`);
            return;
        }
        if (this.shouldEnforceWholesaleStock(item)) {
            const productId = getCartLineProductId(item);
            const factor = item.stockUnitsPerQuantity;
            const usedStock = productId != null ? getProductStockUsage(this.cart.items, productId) : null;
            if (stockLimit === undefined || factor === undefined || usedStock === null || usedStock + factor * step > stockLimit) {
                this.toasty.warning(stockLimit === undefined ? 'Unable to verify available wholesale stock.' : `Available stock is ${stockLimit} ${item.stockUomCode || 'units'}.`);
                return;
            }
        }
        const updatedItem: CartItem = { ...item, quantity: newQty };
        this.store.dispatch(new UpdateItem(updatedItem));

        // Persist to backend if we have the backend item ID
        await this.patchItemQtyIfPossible(item, newQty - item.quantity);
        this.triggerServerRefresh();
    }

    /** Decrease item quantity, remove if reaches 0 */
    async decreaseItemQuantity(item: CartItem): Promise<void> {
        if (!this.canDeleteItemsFromCart) {
            this.toasty.warning('You do not have permission to delete items from the cart.');
            return;
        }
        if (this.shouldEnforceWholesaleStock(item)) item = await this.ensureWholesaleStock(item);
        const step = this.currentSalesMode === 'wholesale' ? this.getWholesaleQuantityStep(item) : 1;
        if (item.quantity > step) {
            const newQty = item.quantity - step;
            const updatedItem: CartItem = { ...item, quantity: newQty };
            this.store.dispatch(new UpdateItem(updatedItem));
            await this.patchItemQtyIfPossible(item, newQty - item.quantity);
        } else {
            this.removeItem(item);
        }
        this.triggerServerRefresh();
    }

    /** Remove a specific item from cart */
    async removeItem(item: CartItem): Promise<void> {
        if (!this.canDeleteItemsFromCart) {
            this.toasty.warning('You do not have permission to delete items from the cart.');
            return;
        }
        this.store.dispatch(new RemoveItem(item.id));
        this.toasty.info(this.translate.instant('POS.TOAST.ITEM_REMOVED'));

        if (item.cartItemId) {
            try {
                await this.cartApi.deleteCartItem(item.cartItemId);
            } catch (err: any) {
                console.error('❌ Failed to delete item from server:', err);
                // Optionally show error tooty, but we already removed it optimistically
                this.toasty.error(this.getErrorMessage(err, 'POS.TOAST.FAIL_REMOVE_ITEM'));
            }
        }

        this.triggerServerRefresh();
    }

    /** Calls PATCH to update item qty on the server if cartItemId is known */
    private async patchItemQtyIfPossible(item: CartItem, deltaQty: number): Promise<void> {
        const cartId = this.cart?.cartId;
        if (!cartId || !item.cartItemId) {
            console.warn('⚠️ Cannot update qty — no cartId or cartItemId on item:', item);
            return;
        }
        try {
            await this.cartApi.updateCartItemQuantity(item.cartItemId, deltaQty);
        } catch (err: any) {
            console.error('❌ Failed to update item qty on server:', err);
            this.toasty.error(this.getErrorMessage(err, 'POS.TOAST.FAIL_UPDATE_QTY'));
        }
    }

    /** Schedules a server cart refresh if there is an active cart */
    private triggerServerRefresh(): void {
        const cartId = this.cart?.cartId;
        if (cartId) {
            this.cartApi.scheduleCartRefresh(cartId, this.store);
        }
    }

    private getWholesaleStockLimit(item: CartItem): number | undefined {
        return this.currentSalesMode === 'wholesale' ? item.availableStock : undefined;
    }

    private shouldEnforceWholesaleStock(item: CartItem): boolean {
        return this.currentSalesMode === 'wholesale' && !item.isReturn && item.menuItemId == null;
    }

    canIncreaseItem(item: CartItem): boolean {
        if (!this.shouldEnforceWholesaleStock(item) || item.availableStock === undefined || item.stockUnitsPerQuantity === undefined || item.wholesaleQuantityStep === undefined) return true;
        const productId = getCartLineProductId(item);
        const usedStock = productId != null ? getProductStockUsage(this.cart.items, productId) : null;
        const step = this.getWholesaleQuantityStep(item);
        return usedStock !== null && (item.wholesaleMaxQuantity == null || item.quantity + step <= item.wholesaleMaxQuantity) && usedStock + item.stockUnitsPerQuantity * step <= item.availableStock;
    }

    private async ensureWholesaleStock(item: CartItem): Promise<CartItem> {
        if (!this.shouldEnforceWholesaleStock(item)) {
            return item;
        }
        const productId = getCartLineProductId(item);
        if (productId == null) return item;
        const relatedLines = this.cart.items.filter(line => getCartLineProductId(line) === productId);
        if (relatedLines.every(line => line.availableStock !== undefined && line.stockUnitsPerQuantity !== undefined && line.wholesaleQuantityStep !== undefined)) return item;
        const barcode = item.barcode || relatedLines.find(line => line.barcode)?.barcode;
        if (!barcode) return item;
        try {
            const product = await this.productService.getFullProductByBarcode(String(barcode));
            if (product) {
                for (const line of relatedLines) {
                    const factor = getCartLineStockFactor(line, product);
                    if (factor === null) continue;
                    const updatedLine = {
                        ...line,
                        productId: product.id,
                        availableStock: product.stockQuantity,
                        stockUnitsPerQuantity: factor,
                        stockUomCode: product.size || undefined,
                        wholesaleQuantityStep: getCartLinePackage(line, product)?.min_quantity || 1,
                        wholesaleMaxQuantity: getCartLinePackage(line, product)?.max_quantity,
                    };
                    this.store.dispatch(new UpdateItem(updatedLine));
                    if (line.id === item.id) item = updatedLine;
                }
                return item;
            }
        } catch (error) {
            console.error('Failed to load product stock for wholesale cart item:', error);
        }
        return item;
    }

    private getWholesaleQuantityStep(item: CartItem): number {
        const step = Number(item.wholesaleQuantityStep);
        return Number.isFinite(step) && step > 0 ? step : 1;
    }

    /** Show clear-cart confirmation modal */
    showCartModal() {
        this.isCartModalVisible = true;
    }

    /** Clear entire cart */
    async clearCart(): Promise<void> {
        if (!this.canDeleteItemsFromCart) {
            this.toasty.warning('You do not have permission to delete items from the cart.');
            return;
        }
        this.isCartModalVisible = false;

        const cartId = this.cart?.cartId;
        if (cartId) {
            try {
                await this.cartApi.deleteCart(cartId);
            } catch (err: any) {
                console.error('❌ Failed to delete cart on server:', err);
                this.toasty.error(this.getErrorMessage(err, 'POS.TOAST.FAIL_DELETE_CART'));
            }
        }

        this.store.dispatch(new ClearCart());
        this.toasty.success(this.translate.instant('POS.TOAST.CART_CLEARED'));
        this.loadAbandonedCartsCount();
        // Return to customer selection step after clearing
        this.customer = undefined;
        this.activeTab = 'customer';
        this.isCartView = false;
    }

    /**
     * Park Sale: Marks the current cart as draft/parked.
     * Enforces the store's draft_settings.max_limit per cashier.
     */
    async parkSale(): Promise<void> {
        if (!this.canDraftOrders) {
            this.toasty.warning('You do not have permission to park or draft sales.');
            return;
        }
        const cartId = this.cart?.cartId;
        if (!cartId) {
            this.toasty.warning(this.translate.instant('POS.TOAST.NO_ACTIVE_CART_PARK'));
            return;
        }

        // ── Draft limit & Expiry check ─────────────────────────────────────────
        const draftSettings = this.storeService.getDraftSettings();
        if (draftSettings?.enabled) {
            try {
                const draftsResponse = await this.cartApi.getDraftsByCashier();
                const existingDrafts: any[] =
                    (Array.isArray(draftsResponse?.data) ? draftsResponse.data
                        : Array.isArray(draftsResponse) ? draftsResponse
                        : []);

                // 1. Check for expired draft orders
                const expiredDraft = existingDrafts.find(cart => this.storeService.isCartExpired(cart.created_at || cart.converted_at));
                if (expiredDraft) {
                    this.toasty.warning(this.translate.instant('POS.TOAST.EXPIRED_DRAFT_BLOCK') || 'Expired draft order found. Please clear expired draft orders with Supervisor Authorization before proceeding.');
                    this.activeTab = 'abandoned_orders';
                    this.isCartView = false;
                    return;
                }

                // 2. Draft limit check
                if (draftSettings.max_limit > 0 && existingDrafts.length >= draftSettings.max_limit) {
                    this.draftLimitMax = draftSettings.max_limit;
                    this.isDraftLimitModalVisible = true;
                    return; // abort — show blocking modal
                }
            } catch (err) {
                console.warn('⚠️ Could not check draft limit — proceeding without limit check:', err);
            }
        }
        // ── End draft limit & Expiry check ─────────────────────────────────────

        try {
            await this.cartApi.markCartAsDraft(cartId);
            this.toasty.success(this.translate.instant('POS.TOAST.SALE_PARKED'));
            this.store.dispatch(new ClearCart());
            this.customer = undefined;
            this.activeTab = 'customer';
            this.isCartView = false;
            this.loadAbandonedCartsCount();
        } catch (err: any) {
            console.error('❌ Failed to park sale:', err);
            this.toasty.error(this.getErrorMessage(err, 'POS.TOAST.FAIL_PARK_SALE'));
        }
    }

    /** Close the draft-limit modal */
    closeDraftLimitModal(): void {
        this.isDraftLimitModalVisible = false;
    }

    /** Close modal and open the abandoned orders tab so the cashier can manage drafts */
    viewDraftOrders(): void {
        this.isDraftLimitModalVisible = false;
        this.activeTab = 'abandoned_orders';
        this.isCartView = false;
    }


    getCartRemarks(cartId: any): string | null {
        if (!cartId) return null;
        return localStorage.getItem(`cart_remarks_${cartId}`);
    }

    clearCartRemarks(cartId: any): void {
        if (!cartId) return;
        localStorage.removeItem(`cart_remarks_${cartId}`);
        this.store.dispatch(new SetCartNotes(''));
        this.toasty.success(this.translate.instant('POS.TOAST.REMARKS_CLEARED') || 'Remarks cleared successfully.');
    }

    public isCheckoutConfirmVisible: boolean = false;

    /**
     * Shows the checkout confirmation modal.
     */
    async confirmCheckout(): Promise<void> {
        if (!this.canAccessCart) {
            this.toasty.warning('You do not have permission to manage the cart.');
            return;
        }
        if (!this.cart?.customer?.name) {
            this.toasty.warning(this.translate.instant('POS.TOAST.ADD_CUSTOMER_PROCEED'));
            return;
        }

        if (!this.cart?.items || this.cart.items.length === 0) {
            this.toasty.warning(this.translate.instant('POS.TOAST.CART_EMPTY_WARNING'));
            return;
        }

        if (!(await this.validateWholesaleCartStock())) return;

        this.isCheckoutConfirmVisible = true;
    }

    /**
     * Proceed to payment:
     * 1. Calls POST /api/carts/{id}/checkout
     * 2. Saves the returned order ID to cart state
     * 3. Navigates to the checkout page
     */
    async proceedToPayment(): Promise<void> {
        if (!this.canAccessCart) {
            this.toasty.warning('You do not have permission to manage the cart.');
            return;
        }
        this.isCheckoutConfirmVisible = false;
        if (!this.cart?.customer?.name) {
            this.toasty.warning(this.translate.instant('POS.TOAST.ADD_CUSTOMER_PROCEED'));
            return;
        }

        if (!this.cart?.items || this.cart.items.length === 0) {
            this.toasty.warning(this.translate.instant('POS.TOAST.CART_EMPTY_WARNING'));
            return;
        }

        if (!(await this.validateWholesaleCartStock())) return;

        const cartId = this.cart?.cartId;
        if (!cartId) {
            this.toasty.error(this.translate.instant('POS.TOAST.CART_NOT_INITIALIZED'));
            return;
        }

        this.isCheckingOut = true;
        localStorage.removeItem('pos_transaction_id');
        try {
            const gateway = this.selectedCartPaymentMethod === 'card' ? 'geidea_eft' : 'pos';
            localStorage.setItem('pos_selected_payment_method', this.selectedCartPaymentMethod);
            try {
                await this.cartApi.updateCartPaymentMethod(
                    cartId,
                    {
                        subtotal: this.displaySubtotal,
                        discountAmount: this.displayDiscount,
                        taxAmount: this.displayTax,
                        totalAmount: this.displayTotal < 0 ? 0 : this.displayTotal,
                    },
                    this.selectedCartPaymentMethod,
                    gateway
                );
            } catch (cartUpdateErr) {
                console.warn('⚠️ Failed to pre-save payment method on cart:', cartUpdateErr);
            }

            const response = await this.cartApi.checkoutCart(cartId);

            // Extract order ID — handles { data: { id } }, { data: { order_id } }, { id }, { order_id }
            const orderId =
                response?.data?.id ??
                response?.data?.order_id ??
                response?.id ??
                response?.order_id ??
                null;

            if (orderId) {
                const zatca = response?.zatca;
                const receiptQr = zatca?.reported === true && zatca?.document_status === 'reported'
                    && typeof zatca?.receipt_qr_code_base64 === 'string'
                    ? zatca.receipt_qr_code_base64 : null;
                this.store.dispatch(new SetOrderId(orderId, receiptQr));
                console.log('✅ Order ID saved to state:', orderId);
            } else {
                console.warn('⚠️ No order ID found in checkout response:', response);
            }

            const rawTransactionId = response?.data?.pos_transaction_id
                ?? response?.data?.transaction_id
                ?? response?.pos_transaction_id
                ?? response?.transaction_id;
            const transactionId = rawTransactionId != null ? String(rawTransactionId).trim() : '';
            if (transactionId && transactionId !== '0' && transactionId !== 'null' && transactionId !== 'undefined') {
                localStorage.setItem('pos_transaction_id', transactionId);
                console.log('✅ POS transaction ID saved for card payment:', transactionId);
            } else {
                localStorage.removeItem('pos_transaction_id');
                console.warn('⚠️ No valid POS transaction ID found in checkout response:', response);
            }

            this.router.navigate(['/dashboard/checkout']);
        } catch (err: any) {
            console.error('❌ Checkout failed:', err);
            this.toasty.error(this.getErrorMessage(err, 'POS.TOAST.FAIL_CHECKOUT'));
        } finally {
            this.isCheckingOut = false;
        }
    }

    trackByItemId(index: number, item: any): any {
        return item ? item.id : index;
    }

    private async validateWholesaleCartStock(): Promise<boolean> {
        if (this.currentSalesMode !== 'wholesale') return true;

        const productIds = new Set(this.cart.items
            .filter(item => !item.isReturn && item.menuItemId == null)
            .map(item => getCartLineProductId(item))
            .filter((id): id is number => id != null));

        for (const productId of productIds) {
            const productLine = this.cart.items.find(item => getCartLineProductId(item) === productId && !item.isReturn);
            if (productLine) await this.ensureWholesaleStock(productLine);
        }

        for (const productId of productIds) {
            const lines = this.cart.items.filter(item => getCartLineProductId(item) === productId && !item.isReturn && item.menuItemId == null);
            const stockLimit = lines.find(item => item.availableStock !== undefined)?.availableStock;
            const usedStock = getProductStockUsage(this.cart.items, productId);
            const hasInvalidWholesaleQty = lines.some(item => {
                const step = this.getWholesaleQuantityStep(item);
                return item.quantity < step || (item.wholesaleMaxQuantity != null && item.quantity > item.wholesaleMaxQuantity) || Math.abs(item.quantity / step - Math.round(item.quantity / step)) > 1e-8;
            });

            if (stockLimit === undefined || usedStock === null || hasInvalidWholesaleQty || usedStock > stockLimit) {
                const productName = lines[0]?.name || 'Product';
                this.toasty.warning(stockLimit === undefined
                    ? `Unable to verify wholesale stock for ${productName}.`
                    : `${productName} exceeds available wholesale stock (${stockLimit} ${lines[0]?.stockUomCode || 'units'}).`);
                return false;
            }
        }
        return true;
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
