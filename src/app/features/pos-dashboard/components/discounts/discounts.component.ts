import { CommonModule } from '@angular/common';
import { Component, Input, Output, EventEmitter, OnInit, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { VerificationModalComponent } from "../verification-modal/verification-modal.component";
import { NumberPadComponent } from "../numberpad/numberpad.component";
import { Store } from '@ngxs/store';
import { Inject } from '@angular/core';
import { ApplyDiscount } from '../../../../core/store/cart/cart.actions';
import { TranslateModule } from '@ngx-translate/core';
import { NavPermissionService } from '../../../../core/services/nav-permission.service';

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
    constructor(
        private store: Store,
        private navPermission: NavPermissionService
    ) {}

    ngOnInit(): void {}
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
        this.amount = ''
        this.clearActive.emit();
    }
}
