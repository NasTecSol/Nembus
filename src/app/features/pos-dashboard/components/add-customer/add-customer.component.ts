import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
    CustomerService,
    Customer,
} from '../../../../core/services/customer.service';
import { Store } from '@ngxs/store';
import { UpdateCustomerInfo, SetCartId } from '../../../../core/store/cart/cart.actions';
import { UpdateRestaurantCustomer } from '../../../../core/store/restaurant/restaurant-order.actions';
import { CustomerInfo } from '../../../../core/store/cart/cart.model';
import { CartState } from '../../../../core/store/cart/cart.state';
import { ToastyService } from '../../../../core/services/toasty.service';
import { CartApiService } from '../../../../core/services/cart-api.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { HeaderService } from '../../../../core/services/header.service';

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
        id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : '00000000-0000-4000-8000-000000000000',
        avatar: 'https://i.pravatar.cc/300',
        name: '',
        mobileNo: '',
        taxNumber: '',
    };

    constructor(
        private customerService: CustomerService,
        private store: Store,
        private toasty: ToastyService,
        private cartApi: CartApiService,
        private sessionService: CashierSessionService,
        private headerService: HeaderService,
        private translate: TranslateService
    ) {}

    ngOnInit(): void {
        if (this.canViewList) {
            this.isCustomersLoading = true;
            this.customerService.getAllCustomers().then((data) => {
                const sorted = [...data].sort((a: any, b: any) => {
                    const typeA = a.customerType?.toLowerCase() === 'guest' ? 1 : 0;
                    const typeB = b.customerType?.toLowerCase() === 'guest' ? 1 : 0;
                    return typeB - typeA;
                });
                this.customersList = sorted;
                this.filteredCustomers = sorted;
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
        if (!this.sessionService.hasActiveSession()) {
            this.toasty.warning(this.translate.instant('POS.TOAST.START_SESSION_FIRST'));
            this.headerService.requestOpenSessionModal();
            return;
        }

        if (!this.guestForm.name.trim()) {
            this.toasty.error(this.translate.instant('POS.TOAST.ENTER_GUEST_NAME'));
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
            this.store.dispatch(new UpdateRestaurantCustomer({
                id: String(guest.id || ''),
                name: guest.name || '',
                mobileNo: guest.mobileNo || '',
                avatar: guest.avatar || '',
                taxNumber: guest.taxNumber || ''
            }));

            // Check if a cart is already active (e.g. loaded draft order)
            const currentCart = this.store.selectSnapshot(CartState.selectCart);
            const existingCartId = currentCart?.cartId;

            if (!existingCartId) {
                // Create new backend cart only if no cart is currently active
                const cartId = await this.cartApi.createCart({
                    name: guest.name,
                    phone: guest.mobileNo,
                    email: guest.email,
                    customerId: guest.id ?? null,
                });
                this.store.dispatch(new SetCartId(cartId));
                await this.refreshCustomerFromCart(cartId, guest);
            }

            this.toasty.success(this.translate.instant('POS.TOAST.GUEST_CUSTOMER_ATTACHED'));
            this.showGuestForm = false;
            this.clearActive.emit();
        } catch (err: any) {
            console.error('❌ Failed to attach guest customer:', err);
            this.toasty.error(
                err?.error?.message ?? this.translate.instant('POS.TOAST.FAIL_SYNC')
            );
        } finally {
            this.isGuestLoading = false;
        }
    }

    async saveCustomer() {
        if (!this.sessionService.hasActiveSession()) {
            this.toasty.warning(this.translate.instant('POS.TOAST.START_SESSION_FIRST'));
            this.headerService.requestOpenSessionModal();
            return;
        }
        const payload = { ...this.customer };

        this.isLoading = true;
        try {
            // 1. Persist locally
            const saved = this.customerService.addCustomer(payload);

            // 2. Update NGXS customer info
            this.store.dispatch(new UpdateCustomerInfo(saved));
            this.store.dispatch(new UpdateRestaurantCustomer({
                id: String(saved.id || ''),
                name: saved.name || '',
                mobileNo: saved.mobileNo || '',
                avatar: saved.avatar || '',
                taxNumber: saved.taxNumber || ''
            }));

            const currentCart = this.store.selectSnapshot(CartState.selectCart);
            const existingCartId = currentCart?.cartId;

            if (!existingCartId) {
                const cartId = await this.cartApi.createCart({
                    name: saved.name,
                    phone: saved.mobileNo,
                    email: saved.email,
                });
                this.store.dispatch(new SetCartId(cartId));
                await this.refreshCustomerFromCart(cartId, saved);
            }

            this.toasty.success(this.translate.instant('POS.TOAST.CUSTOMER_ATTACHED'));
            this.showCustomers = true;
            this.isAddCustomer = false;

            // 6. Collapse the customer panel back to cart view
            this.clearActive.emit();
        } catch (err: any) {
            console.error('❌ Failed to attach customer:', err);
            this.toasty.error(
                err?.error?.message ?? this.translate.instant('POS.TOAST.FAIL_SYNC')
            );
        } finally {
            this.isLoading = false;
        }
    }

    async onSelectCustomer(customer: any) {
        if (!this.sessionService.hasActiveSession()) {
            this.toasty.warning(this.translate.instant('POS.TOAST.START_SESSION_FIRST'));
            this.headerService.requestOpenSessionModal();
            return;
        }
        this.isLoading = true;
        try {
            // Update customer info in store
            this.store.dispatch(new UpdateCustomerInfo(customer));
            this.store.dispatch(new UpdateRestaurantCustomer({
                id: String(customer.id || ''),
                name: customer.name || '',
                mobileNo: customer.mobileNo || customer.phone || '',
                avatar: customer.avatar || '',
                taxNumber: customer.taxNumber || ''
            }));

            const currentCart = this.store.selectSnapshot(CartState.selectCart);
            const existingCartId = currentCart?.cartId;

            if (!existingCartId) {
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
            }

            this.toasty.success(this.translate.instant('POS.TOAST.CUSTOMER_ATTACHED'));
            this.clearActive.emit();
        } catch (err: any) {
            console.error('❌ Failed to attach customer:', err);
            this.toasty.error(
                err?.error?.message ?? this.translate.instant('POS.TOAST.FAIL_SYNC')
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
        const filtered = this.customersList.filter(
            (customer) =>
                customer.name.toLowerCase().includes(term) ||
                customer.mobileNo.toLowerCase().includes(term) ||
                (customer.taxNumber &&
                    customer.taxNumber.toLowerCase().includes(term))
        );
        this.filteredCustomers = filtered.sort((a: any, b: any) => {
            const typeA = a.customerType?.toLowerCase() === 'guest' ? 1 : 0;
            const typeB = b.customerType?.toLowerCase() === 'guest' ? 1 : 0;
            return typeB - typeA;
        });
    }
}
