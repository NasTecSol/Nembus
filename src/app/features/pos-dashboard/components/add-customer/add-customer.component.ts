import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
    CustomerService,
    Customer,
} from '../../../../core/services/customer.service';
import { Store } from '@ngxs/store';
import { UpdateCustomerInfo, SetCartId } from '../../../../core/store/cart/cart.actions';
import { CustomerInfo } from '../../../../core/store/cart/cart.model';
import { ToastyService } from '../../../../core/services/toasty.service';
import { CartApiService } from '../../../../core/services/cart-api.service';
import { TranslateModule } from '@ngx-translate/core';

@Component({
    selector: 'app-add-customer',
    imports: [CommonModule, FormsModule, TranslateModule],
    templateUrl: './add-customer.component.html',
})
export class AddCustomerComponent implements OnInit {
    @Input() activeTab!: string | null;
    /** Show the "New Guest Customer" button — controlled by NavPermissionService */
    @Input() canCreateGuest: boolean = false;
    @Input() canViewList: boolean = false;
    @Output() clearActive = new EventEmitter<void>();

    public showCustomers: boolean = true;
    public isAddCustomer: boolean = false;
    public showGuestForm: boolean = false;
    public isLoading: boolean = false;         // cart creation loading
    public isCustomersLoading: boolean = false; // customer list loading
    public isGuestLoading: boolean = false;

    public searchTerm: string = '';
    public customersList: Customer[] = [];
    public filteredCustomers: Customer[] = [];

    /** Minimal form for creating a guest customer via API */
    public guestForm = { name: '', phone: '', email: '', address: '' };

    public customer: CustomerInfo = {
        id: Date.now(),
        avatar: 'https://i.pravatar.cc/300',
        name: '',
        mobileNo: '',
        taxNumber: '',
    };

    constructor(
        private customerService: CustomerService,
        private store: Store,
        private toasty: ToastyService,
        private cartApi: CartApiService
    ) {}

    ngOnInit(): void {
        if (this.canViewList) {
            this.isCustomersLoading = true;
            this.customerService.getAllCustomers().then((data) => {
                this.customersList = data;
                this.filteredCustomers = data;
                this.isCustomersLoading = false;
            });
        } else {
            this.showCustomers = false;
            if (this.canCreateGuest) {
                this.showGuestForm = true;
            }
        }
    }

    addNewCustomer() {
        this.showCustomers = false;
        this.isAddCustomer = true;
    }

    openGuestForm() {
        this.showGuestForm = true;
        this.showCustomers = false;
        this.isAddCustomer = false;
        this.guestForm = { name: '', phone: '', email: '', address: '' };
    }

    cancelGuestForm() {
        this.showGuestForm = false;
        this.showCustomers = true;
    }

    /**
     * Creates a guest customer via POST /api/customers,
     * then creates a backend cart and links it to the guest.
     */
    async saveGuestCustomer(): Promise<void> {
        if (!this.guestForm.name.trim()) {
            this.toasty.error('Please enter a name for the guest customer');
            return;
        }

        this.isGuestLoading = true;
        try {
            // 1. Create guest customer via API
            const guest = await this.customerService.createGuestCustomer(
                this.guestForm.name.trim(),
                this.guestForm.phone.trim(),
                this.guestForm.email.trim(),
                this.guestForm.address.trim()
            );

            // 2. Update NGXS customer info
            this.store.dispatch(new UpdateCustomerInfo(guest));

            // 3. Create cart for this guest (pass their API ID as customerId)
            const cartId = await this.cartApi.createCart({
                name: guest.name,
                phone: guest.mobileNo,
                email: guest.email,
                customerId: guest.id ?? null,
            });

            // 4. Store cart ID in NGXS
            this.store.dispatch(new SetCartId(cartId));

            // 5. Refresh cart totals from server
            await this.refreshCustomerFromCart(cartId, guest);

            this.toasty.success('Guest customer created & cart ready');
            this.showGuestForm = false;
            this.clearActive.emit();
        } catch (err: any) {
            console.error('❌ Failed to create guest customer:', err);
            this.toasty.error(
                err?.error?.message ?? 'Failed to create guest customer. Please try again.'
            );
        } finally {
            this.isGuestLoading = false;
        }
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
                email: saved.email,
            });

            // 4. Store the cart ID in NGXS
            this.store.dispatch(new SetCartId(cartId));

            // 5. Fetch the created cart to read back guest fields and initial totals
            await this.refreshCustomerFromCart(cartId, saved);

            this.toasty.success('Customer added & cart created');
            this.showCustomers = true;
            this.isAddCustomer = false;

            // 6. Collapse the customer panel back to cart view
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
            // Pass customer.id as customer_id — registered customers have a backend ID
            const cartId = await this.cartApi.createCart({
                name: customer.name,
                phone: customer.mobileNo,
                email: customer.email,
                customerId: customer.id ?? null,
            });
            this.store.dispatch(new SetCartId(cartId));

            // Fetch the created cart to read back guest fields and initial totals
            await this.refreshCustomerFromCart(cartId, customer);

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

    /**
     * Fetches the freshly-created cart from the server and maps guest fields
     * (guest_email, guest_phone, guest_identifier) back into NGXS customer info.
     * Also fires an initial scheduleCartRefresh so server totals are populated.
     */
    private async refreshCustomerFromCart(cartId: string | number, baseCustomer: CustomerInfo): Promise<void> {
        try {
            const res = await this.cartApi.getCart(cartId);
            const serverCart = res?.data?.cart ?? res?.cart ?? res;

            if (serverCart) {
                const updatedCustomer: CustomerInfo = {
                    ...baseCustomer,
                    // Map guest_email -> email
                    email: serverCart.guest_email || baseCustomer.email || '',
                    // Map guest_phone -> mobileNo if not already set
                    mobileNo: baseCustomer.mobileNo || serverCart.guest_phone || '',
                    // Map guest_identifier as the code / id
                    guestIdentifier: serverCart.guest_identifier || '',
                };
                this.store.dispatch(new UpdateCustomerInfo(updatedCustomer));
                console.log('✅ Customer info synced from cart:', updatedCustomer);
            }

            // Schedule totals refresh (debounced, but fire immediately here)
            this.cartApi.scheduleCartRefresh(cartId, this.store);
        } catch (err) {
            console.warn('⚠️ Could not fetch cart after creation:', err);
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
