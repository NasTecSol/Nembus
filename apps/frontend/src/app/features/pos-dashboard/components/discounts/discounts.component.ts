import { CommonModule } from '@angular/common';
import { Component, Input, Output, EventEmitter, OnInit, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { VerificationModalComponent } from "../verification-modal/verification-modal.component";
import { NumberPadComponent } from "../numberpad/numberpad.component";
import { Store } from '@ngxs/store';
import { ApplyDiscount } from '../../../../core/store/cart/cart.actions';
import { ApplyRestaurantDiscount } from '../../../../core/store/restaurant/restaurant-order.actions';
import { RestaurantOrderState } from '../../../../core/store/restaurant/restaurant-order.state';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { NavPermissionService } from '../../../../core/services/nav-permission.service';
import { CartApiService } from '../../../../core/services/cart-api.service';
import { ToastrService } from 'ngx-toastr';
import { CartState } from '../../../../core/store/cart/cart.state';
import { CartStateModel } from '../../../../core/store/cart/cart.model';

@Component({
    selector: 'app-discounts',
    standalone: true,
    imports: [
        CommonModule,   
        FormsModule,
        VerificationModalComponent,
        NumberPadComponent,
        TranslateModule
    ],
    templateUrl: './discounts.component.html',
})
export class DiscountsComponent implements OnInit, OnDestroy {
    @Input() activeTab!: string | null;
    @Input() context: 'retail' | 'restaurant' = 'retail';
    @Output() clearActive = new EventEmitter<void>();

    public showVerificationModal: boolean = false;
    public isSelectOffer: boolean = false;
    public amount: string = '';
    public discountTabs: string[] = [
        'Discounts',
        'Coupons',
        'Rewards',
        'Promotions',
    ];
    public discountActiveTab: string = this.discountTabs[0];

    // Coupon properties
    public couponCodeInput: string = '';
    public isLoadingCoupons: boolean = false;
    public couponErrorMessage: string = '';
    public availablePromotions: any[] = [];
    public isLoadingPromotions: boolean = true;
    public promotionsLoadFailed: boolean = false;

    get availableCoupons(): any[] {
        return this.availablePromotions.filter(promo => !!promo?.coupon_code);
    }

    get availableDiscountOffers(): any[] {
        return this.availablePromotions.filter(promo =>
            promo?.promotion_type === 'percentage_discount' &&
            !promo?.coupon_code &&
            Number(promo?.discount_value) > 0
        );
    }

    constructor(
        private store: Store,
        private navPermission: NavPermissionService,
        private cartApi: CartApiService,
        private toasty: ToastrService,
        private translate: TranslateService
    ) {}

    get cart(): CartStateModel {
        return this.store.selectSnapshot(CartState.selectCart);
    }

    async ngOnInit() {
        try {
            const promotions = await this.cartApi.getPromotions();
            // Store all promotions/coupons returned from backend
            this.availablePromotions = Array.isArray(promotions) ? promotions : [];
        } catch (err) {
            console.error('Failed to load active promotions:', err);
            this.promotionsLoadFailed = true;
        } finally {
            this.isLoadingPromotions = false;
        }
    }

    ngOnDestroy(): void {}

    setDiscountActiveTab(tab: any) {
        this.discountActiveTab = tab;
    }

    applyDiscount(val: any) {
        if (!this.navPermission.canApplyDiscounts()) {
            this.showVerificationModal = true;
            return;
        }
        const numericVal = parseFloat(val) || 0;

        if (this.context === 'restaurant') {
            const order = this.store.selectSnapshot(RestaurantOrderState.selectOrder);
            if (!order?.items?.length) {
                this.toasty.warning('Please add items to the order first.');
                return;
            }
            this.store.dispatch(new ApplyRestaurantDiscount(numericVal));
        } else {
            this.store.dispatch(new ApplyDiscount(numericVal));
        }

        this.amount = '';
        this.clearActive.emit();
    }

    async applyCouponCode(code?: string) {
        if (this.context === 'restaurant') {
            this.toasty.warning('Coupons are not available for restaurant orders.');
            return;
        }

        const targetCode = (code || this.couponCodeInput || '').trim();
        if (!targetCode) {
            this.couponErrorMessage = 'Please enter a coupon code';
            return;
        }

        const cartId = this.cart?.cartId;
        if (!cartId) {
            this.toasty.warning('Please add items to the cart first.');
            return;
        }

        if (!this.navPermission.canApplyDiscounts()) {
            this.showVerificationModal = true;
            return;
        }

        this.isLoadingCoupons = true;
        this.couponErrorMessage = '';

        try {
            await this.cartApi.applyCoupon(cartId, targetCode);
            this.toasty.success(this.translate.instant('POS.TOAST.COUPON_APPLIED') || 'Coupon applied successfully!');
            this.cartApi.scheduleCartRefresh(cartId, this.store);
            this.couponCodeInput = '';
            this.clearActive.emit();
        } catch (err: any) {
            console.error('Failed to apply coupon:', err);
            this.couponErrorMessage = err?.error?.message || err?.message || 'Invalid coupon code';
            this.toasty.error(this.couponErrorMessage);
        } finally {
            this.isLoadingCoupons = false;
        }
    }

    async removeCouponCode() {
        if (this.context === 'restaurant') {
            this.toasty.warning('Coupons are not available for restaurant orders.');
            return;
        }

        const cartId = this.cart?.cartId;
        if (!cartId) return;

        this.isLoadingCoupons = true;
        try {
            await this.cartApi.applyCoupon(cartId, '');
            this.toasty.success(this.translate.instant('POS.TOAST.COUPON_REMOVED') || 'Coupon removed successfully!');
            this.cartApi.scheduleCartRefresh(cartId, this.store);
            this.couponCodeInput = '';
        } catch (err: any) {
            console.error('Failed to remove coupon:', err);
            this.toasty.error(this.translate.instant('POS.TOAST.FAIL_REMOVE_COUPON') || 'Failed to remove coupon');
        } finally {
            this.isLoadingCoupons = false;
        }
    }
}
