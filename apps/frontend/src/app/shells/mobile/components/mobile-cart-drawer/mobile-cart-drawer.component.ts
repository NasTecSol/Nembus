import { CommonModule } from '@angular/common';
import { Component, computed, input, output, signal } from '@angular/core';
import { CartItem } from '../../../../core/store/cart/cart.model';

export interface MobileCartPaymentMethod {
  id: string;
  label: string;
}

export interface MobileCartQuantityChangeEvent {
  item: CartItem;
  quantity: number;
}

export interface MobileCartCheckoutEvent {
  paymentMethod: string;
}

const DEFAULT_PAYMENT_METHODS: readonly MobileCartPaymentMethod[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'card', label: 'Card' },
  { id: 'split', label: 'Split' },
];

@Component({
  selector: 'app-mobile-cart-drawer',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './mobile-cart-drawer.component.html',
  styleUrls: ['./mobile-cart-drawer.component.scss'],
})
export class MobileCartDrawerComponent {
  readonly items = input<readonly CartItem[]>([]);
  readonly subtotal = input<number>(0);
  readonly taxAmount = input<number>(0);
  readonly totalAmount = input<number>(0);
  readonly currencyCode = input<string>('SAR');
  readonly paymentMethods = input<readonly MobileCartPaymentMethod[]>(DEFAULT_PAYMENT_METHODS);
  readonly selectedPaymentMethod = input<string>('cash');
  readonly isCheckingOut = input<boolean>(false);
  readonly disabled = input<boolean>(false);

  readonly quantityChange = output<MobileCartQuantityChangeEvent>();
  readonly removeItem = output<CartItem>();
  readonly clearCart = output<void>();
  readonly paymentMethodChange = output<string>();
  readonly checkout = output<MobileCartCheckoutEvent>();

  readonly expanded = signal<boolean>(false);
  private readonly localPaymentMethod = signal<string | null>(null);

  readonly activePaymentMethod = computed<string>(
    () => this.localPaymentMethod() ?? this.selectedPaymentMethod() ?? 'cash'
  );

  readonly totalItemCount = computed<number>(() =>
    this.items().reduce((acc, item) => acc + Math.max(0, Number(item.quantity) || 0), 0)
  );

  readonly computedTotal = computed<number>(() => {
    const provided = this.totalAmount();
    if (provided > 0) {
      return provided;
    }
    return this.items().reduce(
      (acc, item) => acc + (Number(item.price) || 0) * (Number(item.quantity) || 0),
      0
    );
  });

  readonly canCheckout = computed<boolean>(
    () => this.items().length > 0 && !this.isCheckingOut() && !this.disabled()
  );

  toggleExpanded(): void {
    this.expanded.update((open) => !open);
  }

  open(): void {
    this.expanded.set(true);
  }

  close(): void {
    this.expanded.set(false);
  }

  increment(item: CartItem): void {
    const step = item.wholesaleQuantityStep && item.wholesaleQuantityStep > 0 ? item.wholesaleQuantityStep : 1;
    const nextQty = (Number(item.quantity) || 0) + step;
    this.quantityChange.emit({ item, quantity: nextQty });
  }

  decrement(item: CartItem): void {
    const step = item.wholesaleQuantityStep && item.wholesaleQuantityStep > 0 ? item.wholesaleQuantityStep : 1;
    const nextQty = (Number(item.quantity) || 0) - step;
    if (nextQty <= 0) {
      this.removeItem.emit(item);
      return;
    }
    this.quantityChange.emit({ item, quantity: nextQty });
  }

  onRemove(item: CartItem): void {
    this.removeItem.emit(item);
  }

  onClearCart(): void {
    this.clearCart.emit();
  }

  selectPaymentMethod(methodId: string): void {
    this.localPaymentMethod.set(methodId);
    this.paymentMethodChange.emit(methodId);
  }

  onCheckout(): void {
    if (!this.canCheckout()) {
      return;
    }
    this.checkout.emit({ paymentMethod: this.activePaymentMethod() });
  }

  trackItem(index: number, item: CartItem): string | number {
    return item.cartItemId ?? item.id ?? index;
  }
}
