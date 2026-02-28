import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
    CustomerService,
    Customer,
} from '../../../../core/services/customer.service';
import { Store } from '@ngxs/store';
import { Inject } from '@angular/core';
import { UpdateCustomerInfo, SetCartId } from '../../../../core/store/cart/cart.actions';
import { CustomerInfo } from '../../../../core/store/cart/cart.model';
import { ToastyService } from '../../../../core/services/toasty.service';
import { CartApiService } from '../../../../core/services/cart-api.service';

@Component({
    selector: 'app-add-customer',
    imports: [CommonModule, FormsModule],
    templateUrl: './add-customer.component.html',
})
export class AddCustomerComponent implements OnInit {
    @Input() activeTab!: string | null;
    @Output() clearActive = new EventEmitter<void>();

    public showCustomers: boolean = true;
    public isAddCustomer: boolean = false;
    public isLoading: boolean = false;         // cart creation loading
    public isCustomersLoading: boolean = false; // customer list loading

    public searchTerm: string = '';
    public customersList: Customer[] = [];
    public filteredCustomers: Customer[] = [];

    public customer: CustomerInfo = {
        id: Date.now(),
        avatar: 'https://i.pravatar.cc/300',
        name: '',
        mobileNo: '',
        taxNumber: '',
    };

    constructor(
        private customerService: CustomerService,
        private store:Store,
        private toasty: ToastyService,
        private cartApi: CartApiService
    ) {}

    ngOnInit(): void {
        this.isCustomersLoading = true;
        this.customerService.getAllCustomers().then((data) => {
            this.customersList = data;
            this.filteredCustomers = data;
            this.isCustomersLoading = false;
        });
    }

    addNewCustomer() {
        this.showCustomers = false;
        this.isAddCustomer = true;
    }

    async saveCustomer() {
        const payload = { ...this.customer };

        this.isLoading = true;
        try {
            // 1. Persist locally
            const saved = this.customerService.addCustomer(payload);

            // 2. Update NGXS customer info so the sidebar name shows
            this.store.dispatch(new UpdateCustomerInfo(saved));

            // 3. Create the backend cart for this guest
            const cartId = await this.cartApi.createCart({
                name: saved.name,
                phone: saved.mobileNo,
            });

            // 4. Store the cart ID in NGXS
            this.store.dispatch(new SetCartId(cartId));

            this.toasty.success('Customer added & cart created');
            this.showCustomers = true;
            this.isAddCustomer = false;

            // 5. Collapse the customer panel back to cart view
            this.clearActive.emit();
        } catch (err: any) {
            console.error('❌ Failed to create cart:', err);
            this.toasty.error(
                err?.error?.message ?? 'Failed to create cart. Please try again.'
            );
        } finally {
            this.isLoading = false;
        }
    }

    async onSelectCustomer(customer: any) {
        this.isLoading = true;
        try {
            // Update customer info in store
            this.store.dispatch(new UpdateCustomerInfo(customer));

            // Create cart for the selected customer
            const cartId = await this.cartApi.createCart({
                name: customer.name,
                phone: customer.mobileNo,
            });
            this.store.dispatch(new SetCartId(cartId));

            this.toasty.success('Customer selected & cart created');
            this.clearActive.emit();
        } catch (err: any) {
            console.error('❌ Failed to create cart for customer:', err);
            this.toasty.error(
                err?.error?.message ?? 'Failed to create cart. Please try again.'
            );
        } finally {
            this.isLoading = false;
        }
    }

    searchCustomers() {
        const term = this.searchTerm.toLowerCase();
        this.filteredCustomers = this.customersList.filter(
            (customer) =>
                customer.name.toLowerCase().includes(term) ||
                customer.mobileNo.toLowerCase().includes(term) ||
                (customer.taxNumber &&
                    customer.taxNumber.toLowerCase().includes(term))
        );
    }
}
