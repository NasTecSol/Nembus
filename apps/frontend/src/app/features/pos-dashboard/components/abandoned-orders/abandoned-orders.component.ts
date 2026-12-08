import { Component, OnInit, Output, EventEmitter, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CartApiService } from '../../../../core/services/cart-api.service';
import { StoreService } from '../../../../core/services/store.service';
import { Store } from '@ngxs/store';
import { ToastrService } from 'ngx-toastr';
import { Subject } from 'rxjs';
import { SetCartId, LoadCartItems, UpdateCustomerInfo } from '../../../../core/store/cart/cart.actions';
import { CustomerInfo } from '../../../../core/store/cart/cart.model';
import { CartState } from '../../../../core/store/cart/cart.state';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ExpiredOrderModalComponent } from '../expired-order-modal/expired-order-modal.component';

/**
 * Flattened, render-ready representation of a draft cart.
 *
 * Everything the template needs is computed once when the list is fetched, so
 * change detection never has to call methods / parse JSON / hit localStorage
 * per row.
 */
interface DraftOrderVM {
  cart: any;
  id: any;
  cartNumber: string;
  customerName: string;
  total: number;
  isExchange: boolean;
  isExpired: boolean;
  /** True when an exchange cart has no raw total (mirrors the previous template condition). */
  showCreditLabel: boolean;
  remarks: string | null;
  createdAtRaw: string | null;
  parsedDate: Date | null;
}

@Component({
  selector: 'app-abandoned-orders',
  standalone: true,
  imports: [CommonModule, TranslateModule, ExpiredOrderModalComponent],
  template: `
    <div class="h-full flex flex-col bg-white">
      <div *ngIf="isLoading && draftOrders.length === 0" class="flex-1 flex justify-center items-center">
        <i class="fas fa-spinner fa-spin text-3xl text-primary"></i>
      </div>

      <div *ngIf="!isLoading && draftOrders.length === 0" class="flex-1 flex flex-col justify-center items-center text-gray-500">
        <i class="fas fa-box-open text-5xl mb-4 text-gray-300"></i>
        <p class="font-semibold text-lg">No abandoned orders found.</p>
      </div>

      <div *ngIf="draftOrders.length > 0"
           class="flex-1 overflow-y-auto p-4 space-y-3"
           (scroll)="onListScroll($event)">
        <div *ngFor="let draft of visibleDrafts; trackBy: trackByCartId"
             class="border rounded-2xl p-3.5 cursor-pointer transition-all shadow-xs relative overflow-hidden bg-white space-y-2.5"
             [ngClass]="draft.isExpired ? 'border-red-200 hover:border-red-400 hover:shadow-md' : 'border-gray-200 hover:border-primary hover:shadow-md'"
             (click)="handleCartClick(draft)">

          <!-- Row 1: Order Number (left) & Status Badge (right) -->
          <div class="flex items-center justify-between gap-2">
            <span class="font-bold text-gray-900 text-sm tracking-tight truncate">
              #{{ draft.cartNumber }}
            </span>

            <div class="shrink-0 flex items-center gap-1">
              <span *ngIf="draft.isExchange" class="bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold px-2 py-0.5 rounded-full">
                {{ 'EXCHANGE' | translate }}
              </span>
              <span *ngIf="draft.isExpired" class="bg-red-50 text-red-600 border border-red-200 text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                <i class="fas fa-exclamation-circle text-red-500 text-[9px]"></i> EXPIRED
              </span>
              <span *ngIf="!draft.isExpired" class="bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold px-2 py-0.5 rounded-full">
                {{ 'DRAFT' | translate }}
              </span>
            </div>
          </div>

          <!-- Row 2: Customer Name (left) & Total Amount (right) -->
          <div class="flex items-baseline justify-between gap-2 pt-0.5">
            <div class="flex items-center gap-1.5 text-xs text-gray-600 min-w-0">
              <i class="far fa-user text-gray-400 text-[11px] shrink-0"></i>
              <span class="truncate font-medium">{{ draft.customerName }}</span>
            </div>

            <div class="shrink-0 text-right">
              <span class="text-[10px] text-gray-400 font-medium block leading-none mb-0.5">{{ draft.showCreditLabel ? 'Credit' : 'Total' }}</span>
              <span class="font-bold text-sm" [ngClass]="draft.isExpired ? 'text-red-600' : 'text-primary'">
                SAR {{ draft.total | number:'1.2-2' }}
              </span>
            </div>
          </div>

          <!-- Row 3: Timestamp (left) -->
          <div class="text-[11px] text-gray-400 flex items-center gap-1 pt-2 border-t border-gray-100">
            <i class="far fa-clock text-gray-400 text-[10px]"></i>
            <span>{{ draft.parsedDate | date:'dd/MM/yyyy h:mm a' }}</span>
          </div>

          <!-- Remarks display -->
          <div *ngIf="draft.remarks" class="text-xs text-amber-700 bg-amber-50/60 border border-amber-200/60 rounded-xl p-2 flex items-start gap-1.5">
            <i class="fas fa-comment-alt mt-0.5 shrink-0 text-amber-500 text-[11px]"></i>
            <span class="font-medium">Remarks: {{ draft.remarks }}</span>
          </div>

          <!-- Row 4: Action Buttons (Equal width grid at bottom) -->
          <div *ngIf="draft.isExpired" class="grid grid-cols-2 gap-2 pt-1">
            <button (click)="$event.stopPropagation(); resumeCart(draft.cartNumber, true)"
                    class="py-2 px-2.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                    title="Complete Order (Customer returned)">
              <i class="fas fa-check-circle text-xs"></i>
              <span>Complete</span>
            </button>

            <button (click)="$event.stopPropagation(); triggerClearExpiredCart(draft)"
                    class="py-2 px-2.5 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                    title="Clear Order (Requires Supervisor)">
              <i class="fas fa-trash-alt text-xs"></i>
              <span>Clear</span>
            </button>
          </div>

          <div *ngIf="!draft.isExpired" class="pt-1">
            <button (click)="$event.stopPropagation(); resumeCart(draft.cartNumber)"
                    class="w-full py-2 px-3 bg-primary hover:bg-primary-dark text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 shadow-xs transition-colors">
              <i class="fas fa-arrow-right text-xs"></i>
              <span>Resume Order</span>
            </button>
          </div>
        </div>

        <!-- Windowed rendering: only a chunk of the drafts is in the DOM at a time -->
        <div *ngIf="hasMore" class="flex flex-col items-center gap-1.5 pt-1 pb-2">
          <button (click)="loadMore()"
                  class="px-4 py-2 rounded-xl border border-gray-200 text-gray-600 text-xs font-semibold hover:border-primary hover:text-primary transition-colors">
            Load more
          </button>
          <span class="text-[11px] text-gray-400">
            Showing {{ visibleDrafts.length }} of {{ draftOrders.length }}
          </span>
        </div>

        <div *ngIf="!hasMore && draftOrders.length > pageSize" class="text-center text-[11px] text-gray-400 pb-2">
          Showing all {{ draftOrders.length }} orders
        </div>
      </div>
    </div>

    <!-- Expired Order Modal -->
    <app-expired-order-modal
      [isOpen]="showExpiredModal"
      [cartNumber]="selectedExpiredCart?.cartNumber || ''"
      [cartId]="selectedExpiredCart?.id"
      [expiryHours]="expiryHours"
      [customerName]="selectedExpiredCart?.customerName || ''"
      [amount]="selectedExpiredCart?.total || 0"
      [createdAt]="selectedExpiredCart?.createdAtRaw || ''"
      (confirmClearOrder)="onConfirmClearOrder($event)"
      (confirmCompleteOrder)="onConfirmCompleteOrder($event)"
      (close)="onModalClose()">
    </app-expired-order-modal>
  `
})
export class AbandonedOrdersComponent implements OnInit, OnDestroy {
  @Output() clearActive = new EventEmitter<void>();
  @Output() countChanged = new EventEmitter<number>();

  /** Full, render-ready list (kept in memory; only `visibleDrafts` hits the DOM). */
  draftOrders: DraftOrderVM[] = [];
  /** The window currently rendered by *ngFor. */
  visibleDrafts: DraftOrderVM[] = [];
  /** Number of cards appended per scroll/page. */
  readonly pageSize = 40;
  hasMore = false;
  private renderedCount = 0;

  isLoading = false;

  showExpiredModal = false;
  selectedExpiredCart: DraftOrderVM | null = null;
  expiryHours: number = 2;

  private hasAutoTriggeredModal = false;
  private destroy$ = new Subject<void>();

  constructor(
    private cartApi: CartApiService,
    private storeService: StoreService,
    private store: Store,
    private toasty: ToastrService,
    private translate: TranslateService
  ) {}

  onModalClose(): void {
    this.showExpiredModal = false;
    this.hasAutoTriggeredModal = true;
  }

  private parseMetadata(cart: any): any {
    let meta = cart?.metadata;
    if (typeof meta === 'string') {
      try { meta = JSON.parse(meta); } catch { meta = {}; }
    }
    return meta ?? {};
  }

  private getCartRemarks(cartId: any): string | null {
    if (!cartId) return null;
    return localStorage.getItem(`cart_remarks_${cartId}`);
  }

  private getCartCustomerName(cart: any): string {
    if (!cart) return '';
    const meta = this.parseMetadata(cart);
    return (
      meta?.customer_name ||
      meta?.name ||
      cart?.customer?.name ||
      cart?.customer_name ||
      cart?.guest_name ||
      (cart?.guest_phone ? `Guest (${cart.guest_phone})` : 'Guest')
    );
  }

  private isExchangeCart(cart: any): boolean {
    if (!cart) return false;
    const meta = this.parseMetadata(cart);
    return !!meta?.is_exchange || (typeof cart?.notes === 'string' && cart.notes.includes('[EXCHANGE]'));
  }

  private getCartTotal(cart: any): number {
    if (!cart) return 0;
    const meta = this.parseMetadata(cart);
    const rawTotal = this.toNumber(cart?.total_amount);
    const returnTotal = this.toNumber(meta?.return_total);

    if (this.isExchangeCart(cart)) {
      if (rawTotal > 0 && returnTotal > 0) {
        return Math.max(0, Number((rawTotal - returnTotal).toFixed(2)));
      }
      if (returnTotal > 0) {
        return returnTotal;
      }
    }
    return rawTotal;
  }

  private toNumber(value: any): number {
    const parsed = typeof value === 'number' ? value : parseFloat(String(value ?? 0));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private parseUtcDate(dateStr: string | null | undefined): Date | null {
    if (!dateStr) return null;
    const hasOffset = /[Zz]|[+-]\d{2}:\d{2}$/.test(dateStr);
    return new Date(hasOffset ? dateStr : dateStr + 'Z');
  }

  private isCartExpired(cart: any): boolean {
    if (!cart) return false;
    return this.storeService.isCartExpired(cart.created_at || cart.converted_at);
  }

  /** Precompute everything the template binds to. */
  private toDraftVm(cart: any): DraftOrderVM {
    const isExchange = this.isExchangeCart(cart);
    const rawTotal = cart?.total_amount;
    return {
      cart,
      id: cart?.id,
      cartNumber: String(cart?.cart_number ?? ''),
      customerName: this.getCartCustomerName(cart),
      total: this.getCartTotal(cart),
      isExchange,
      isExpired: this.isCartExpired(cart),
      // Same condition the template used before: exchange cart with no/zero raw total.
      showCreditLabel: isExchange && (!rawTotal || rawTotal == 0),
      remarks: this.getCartRemarks(cart?.id),
      createdAtRaw: cart?.created_at ?? null,
      parsedDate: this.parseUtcDate(cart?.created_at),
    };
  }

  /** Defensive normaliser — the API may return an array or a wrapped object. */
  private extractDrafts(response: any): any[] {
    if (Array.isArray(response)) return response;
    const data = response?.data;
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.data)) return data.data;
    if (Array.isArray(data?.carts)) return data.carts;
    if (Array.isArray(response?.carts)) return response.carts;
    return [];
  }

  trackByCartId(_index: number, draft: DraftOrderVM): any {
    return draft?.id ?? draft?.cartNumber;
  }

  onListScroll(event: Event): void {
    if (!this.hasMore) return;
    const el = event.target as HTMLElement;
    if (!el) return;
    // Append the next chunk when the user gets close to the bottom.
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 240) {
      this.loadMore();
    }
  }

  loadMore(): void {
    if (!this.hasMore) return;
    this.renderedCount = Math.min(this.renderedCount + this.pageSize, this.draftOrders.length);
    this.updateVisibleDrafts();
  }

  private updateVisibleDrafts(): void {
    this.visibleDrafts = this.draftOrders.slice(0, this.renderedCount);
    this.hasMore = this.renderedCount < this.draftOrders.length;
  }

  handleCartClick(draft: DraftOrderVM): void {
    if (draft.isExpired) {
      this.triggerClearExpiredCart(draft);
    } else {
      this.resumeCart(draft.cartNumber);
    }
  }

  triggerClearExpiredCart(draft: DraftOrderVM): void {
    this.selectedExpiredCart = draft;
    const settings = this.storeService.getDraftSettings();
    this.expiryHours = settings?.expiry_hours || 2;
    this.showExpiredModal = true;
  }

  async onConfirmClearOrder(event: { cartId: any, cartNumber: string }): Promise<void> {
    if (!event.cartId) return;

    try {
      this.toasty.info(this.translate.instant('POS.TOAST.VOIDING_EXPIRED_ORDER') || 'Voiding expired order...');
      await this.cartApi.deleteCart(event.cartId);
      this.toasty.success(this.translate.instant('POS.TOAST.EXPIRED_ORDER_VOIDED') || `Expired order #${event.cartNumber} voided successfully with Supervisor Authorization.`);
      this.showExpiredModal = false;
      this.hasAutoTriggeredModal = false;
      this.fetchAbandonedCarts();
    } catch (err: any) {
      console.error('Failed to void expired cart:', err);
      this.toasty.error(err?.error?.message ?? (this.translate.instant('POS.TOAST.FAIL_VOID_EXPIRED_ORDER') || 'Failed to void expired order'));
    }
  }

  async onConfirmCompleteOrder(event: { cartId: any, cartNumber: string }): Promise<void> {
    this.showExpiredModal = false;
    this.hasAutoTriggeredModal = true;
    await this.resumeCart(event.cartNumber, true);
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
      const response = await this.cartApi.getDraftsByCashier();
      this.draftOrders = this.extractDrafts(response).map(cart => this.toDraftVm(cart));

      // Keep the already-rendered window on refresh (e.g. after clearing one
      // order) so the list does not jump back to the top.
      this.renderedCount = Math.min(
        Math.max(this.renderedCount, this.pageSize),
        this.draftOrders.length
      );
      this.updateVisibleDrafts();
      this.countChanged.emit(this.draftOrders.length);

      // Auto-trigger popup for the first expired order found ONLY if no active cart is loaded and modal wasn't dismissed
      const currentCart = this.store.selectSnapshot(CartState.selectCart) as any;
      const currentCartId = currentCart?.cartId;
      if (!currentCartId && !this.hasAutoTriggeredModal) {
        const firstExpired = this.draftOrders.find(draft => draft.isExpired);
        if (firstExpired) {
          this.hasAutoTriggeredModal = true;
          this.triggerClearExpiredCart(firstExpired);
        }
      }
    } catch (err: any) {
      console.error('Failed to fetch cashier draft carts:', err);
      this.toasty.error(err?.error?.message ?? this.translate.instant('POS.TOAST.FAIL_LOAD_ABANDONED'));
    } finally {
      this.isLoading = false;
    }
  }

  async resumeCart(cartNumber: string, allowExpired = false): Promise<void> {
    this.showExpiredModal = false;
    this.hasAutoTriggeredModal = true;
    try {
      this.toasty.info(this.translate.instant('POS.TOAST.RESUMING_CART'));
      const response = await this.cartApi.getCartByNumber(cartNumber);
      const cart = response?.data?.cart || response?.cart || response;

      if (cart && cart.id) {
        if (this.isCartExpired(cart) && !allowExpired) {
          const vm = this.draftOrders.find(draft => draft.cartNumber === String(cart.cart_number));
          if (vm) {
            this.triggerClearExpiredCart(vm);
          } else {
            this.triggerClearExpiredCart(this.toDraftVm(cart));
          }
          return;
        }

        const mappedItems: any[] = (cart.items || []).map((item: any) => {
          const prodId = item.product?.id || item.product_id;
          const priceListId = item.price_list_id || item.price_list?.id || 0;
          const uomId = item.uom_id || item.product_package?.uom_id || item.product_package?.id || 0;
          const variantId = item.product_variant_id || item.product_variant?.id || 0;
          const uniqueId = `${prodId}_${priceListId}_${uomId}_${variantId}`;

          return {
            id: uniqueId,
            name: item.product?.name || 'Unknown Item',
            price: parseFloat(item.price) || 0,
            quantity: item.quantity,
            cartItemId: item.id,
            barcode: item.product?.sku || item.product?.barcode,
            itemNo: item.product?.item_code || '',
            category: item.product?.category?.name || '',
            image: item.product?.image_url || undefined,
            size: item.product_package ? `${item.product_package.uom_name} (${item.product_package.uom_code})` : (item.uom_name || ''),
          };
        });

        const customerName = this.getCartCustomerName(cart);

        const customerInfo: CustomerInfo = {
          id: String(
            cart.customer?.id ||
              cart.customer_id ||
              (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : '')
          ),
          name: customerName,
          mobileNo: cart.customer?.phone || cart.guest_phone || cart.customer_phone || '',
          email: cart.customer?.email || cart.guest_email || '',
          avatar: 'https://i.pravatar.cc/300',
          taxNumber: cart.customer?.tax_number || '',
          guestIdentifier: cart.guest_identifier || '',
        };

        const meta = this.parseMetadata(cart);

        let returnItems: any[] = [];
        if (meta?.return_items && Array.isArray(meta.return_items)) {
          returnItems = meta.return_items.map((ritem: any) => ({
            id: `return_${ritem.product_id}_${Date.now()}_${Math.random()}`,
            productId: ritem.product_id,
            product_id: ritem.product_id,
            product_variant_id: ritem.product_variant_id || null,
            line_id: ritem.line_id,
            name: ritem.product_name,
            price: ritem.unit_price,
            quantity: ritem.quantity,
            barcode: ritem.product_sku || '',
            itemNo: ritem.product_sku || '',
            isReturn: true,
            condition: ritem.condition,
            restock: ritem.restock,
            returnReason: ritem.reason,
            originalBillNumber: meta.original_bill_number,
            originalTransactionId: meta.original_transaction_id,
            original_transaction_id: meta.original_transaction_id,
            subtotal: ritem.subtotal,
            taxAmount: ritem.tax_amount,
            totalAmount: ritem.total
          }));
        }

        this.store.dispatch(new SetCartId(cart.id));
        this.store.dispatch(new UpdateCustomerInfo(customerInfo));
        this.store.dispatch(new LoadCartItems([...mappedItems, ...returnItems]));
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
