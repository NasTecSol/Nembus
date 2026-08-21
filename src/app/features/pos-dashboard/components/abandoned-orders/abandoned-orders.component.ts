import { Component, OnInit, Output, EventEmitter, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CartApiService } from '../../../../core/services/cart-api.service';
import { Store } from '@ngxs/store';
import { ToastrService } from 'ngx-toastr';
import { Subject, takeUntil } from 'rxjs';
import { RefreshCartTotals, SetCartId, LoadCartItems, UpdateCustomerInfo } from '../../../../core/store/cart/cart.actions';
import { CustomerInfo } from '../../../../core/store/cart/cart.model';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

@Component({
  selector: 'app-abandoned-orders',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  template: `
    <div class="h-full flex flex-col bg-white">
      <div *ngIf="isLoading" class="flex-1 flex justify-center items-center">
        <i class="fas fa-spinner fa-spin text-3xl text-primary"></i>
      </div>

      <div *ngIf="!isLoading && abandonedCarts.length === 0" class="flex-1 flex flex-col justify-center items-center text-gray-500">
        <i class="fas fa-box-open text-5xl mb-4 text-gray-300"></i>
        <p class="font-semibold text-lg">No abandoned orders found.</p>
      </div>

      <div *ngIf="!isLoading && abandonedCarts.length > 0" class="flex-1 overflow-y-auto p-4 space-y-3">
        <div *ngFor="let cart of abandonedCarts" 
             class="border border-gray-200 rounded-xl p-4 hover:border-primary cursor-pointer transition-colors shadow-sm bg-gray-50 hover:bg-white"
             (click)="resumeCart(cart.cart_number)">
          <div class="flex justify-between items-start mb-2">
            <div>
              <p class="font-bold text-gray-800 text-sm">#{{ cart.cart_number }}</p>
              <p class="text-xs text-gray-500">{{ getCartCustomerName(cart) }}</p>
            </div>
            <span class="bg-yellow-100 text-yellow-800 text-xs font-semibold px-2 py-1 rounded-md">{{ 'DRAFT' | translate }}</span>
          </div>
          <div class="flex justify-between items-end mt-3">
            <p class="text-xs text-gray-400"><i class="far fa-clock mr-1"></i> {{ cart.created_at | date:'short' }}</p>
            <p class="font-bold text-primary">SAR {{ cart.total_amount | number:'1.2-2' }}</p>
          </div>
          <!-- Remarks display -->
          <div *ngIf="getCartRemarks(cart.id)" class="mt-2.5 text-xs text-amber-700 bg-amber-50/50 border border-amber-200/50 rounded-lg p-2 flex items-start gap-1.5">
            <i class="fas fa-comment-alt mt-0.5 shrink-0 text-amber-500"></i>
            <span class="font-medium">Remarks: {{ getCartRemarks(cart.id) }}</span>
          </div>
        </div>
      </div>
    </div>
  `
})
export class AbandonedOrdersComponent implements OnInit, OnDestroy {
  @Output() clearActive = new EventEmitter<void>();

  abandonedCarts: any[] = [];
  isLoading = false;
  private destroy$ = new Subject<void>();

  constructor(
    private cartApi: CartApiService,
    private store: Store,
    private toasty: ToastrService,
    private translate: TranslateService
  ) {}

  getCartRemarks(cartId: any): string | null {
    if (!cartId) return null;
    return localStorage.getItem(`cart_remarks_${cartId}`);
  }

  getCartCustomerName(cart: any): string {
    return (
      cart?.metadata?.customer_name ||
      cart?.metadata?.name ||
      cart?.customer?.name ||
      cart?.customer_name ||
      cart?.guest_name ||
      (cart?.guest_phone ? `Guest (${cart.guest_phone})` : 'Guest')
    );
  }

  ngOnInit(): void {
    this.fetchAbandonedCarts();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  async fetchAbandonedCarts(): Promise<void> {
    this.isLoading = true;
    try {
      const response = await this.cartApi.getAbandonedCarts();
      this.abandonedCarts = (Array.isArray(response?.data) ? response.data : response?.data?.carts) || response?.carts || response || [];
    } catch (err: any) {
      console.error('Failed to fetch abandoned carts:', err);
      this.toasty.error(err?.error?.message ?? this.translate.instant('POS.TOAST.FAIL_LOAD_ABANDONED'));
    } finally {
      this.isLoading = false;
    }
  }

  async resumeCart(cartNumber: string): Promise<void> {
    try {
      this.toasty.info(this.translate.instant('POS.TOAST.RESUMING_CART'));
      const response = await this.cartApi.getCartByNumber(cartNumber);
      const cart = response?.data?.cart || response?.cart || response;

      if (cart && cart.id) {
        // Map backend items to frontend CartItem model
        const mappedItems: any[] = (cart.items || []).map((item: any) => ({
          id: item.product?.id || item.product_id,
          name: item.product?.name || 'Unknown Item',
          price: parseFloat(item.price) || 0,
          quantity: item.quantity,
          cartItemId: item.id, // THE UUID to use for quantity updates later
          barcode: item.product?.sku || item.product?.barcode,
          itemNo: item.product?.item_code || '',
          category: item.product?.category?.name || '',
          image: item.product?.image_url || undefined,
        }));

        // Extract customer info from cart (check metadata first, then customer/guest fields)
        const customerName = this.getCartCustomerName(cart);

        const customerInfo: CustomerInfo = {
          id: cart.customer?.id || cart.customer_id || Date.now(),
          name: customerName,
          mobileNo: cart.customer?.phone || cart.guest_phone || cart.customer_phone || '',
          email: cart.customer?.email || cart.guest_email || '',
          avatar: 'https://i.pravatar.cc/300',
          taxNumber: cart.customer?.tax_number || '',
          guestIdentifier: cart.guest_identifier || '',
        };

        this.store.dispatch(new SetCartId(cart.id));
        this.store.dispatch(new UpdateCustomerInfo(customerInfo));
        this.store.dispatch(new LoadCartItems(mappedItems));
        this.cartApi.scheduleCartRefresh(cart.id, this.store);
        
        this.toasty.success(this.translate.instant('POS.TOAST.CART_RESUMED'));
        this.clearActive.emit();
      } else {
        throw new Error('Invalid cart data received');
      }
    } catch (err: any) {
      console.error('Failed to resume cart:', err);
      this.toasty.error(err?.error?.message ?? this.translate.instant('POS.TOAST.FAIL_RESUME_CART'));
    }
  }
}
