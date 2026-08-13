import { CommonModule } from '@angular/common';
import { Component, Input, Output, EventEmitter, OnInit, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { VerificationModalComponent } from "../verification-modal/verification-modal.component";
import { NumberPadComponent } from "../numberpad/numberpad.component";
import { Store } from '@ngxs/store';
import { ApplyDiscount } from '../../../../core/store/cart/cart.actions';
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

    public dummyData = [
        {
            id: 3535,
            discountPercent: 10,
            description: '10% above 3000',
        },
    ];

    // Coupon properties
    public couponCodeInput: string = '';
    public isLoadingCoupons: boolean = false;
    public couponErrorMessage: string = '';
    public availablePromotions: any[] = [];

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
            this.availablePromotions = promotions || [];
        } catch (err) {
            console.error('Failed to load active promotions:', err);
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
        this.store.dispatch(new ApplyDiscount(numericVal));
        this.amount = '';
        this.clearActive.emit();
    }

    async applyCouponCode(code?: string) {
        const targetCode = code || this.couponCodeInput;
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
