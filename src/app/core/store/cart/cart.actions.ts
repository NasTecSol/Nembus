// ------------------------------------------------------------
// Defines all the actions that can be dispatched to the CartState
// in the NGXS store for managing cart operations.
// ------------------------------------------------------------

import { CartItem, CustomerInfo } from './cart.model';

/**
 * Refreshes the server-authoritative totals from GET /api/carts/{id}.
 */
export class RefreshCartTotals {
  static readonly type = '[Cart] Refresh Cart Totals';
  constructor(
    public serverSubtotal: number,
    public serverTaxAmount: number,
    public serverTotal: number,
    public serverDiscountAmount: number,
    public serverCouponCode?: string | null
  ) {}
}

export class SetCouponCode {
  static readonly type = '[Cart] Set Coupon Code';
  constructor(public couponCode: string | null) {}
}

/**
 * Stores the backend cart ID returned from POST /api/carts.
 */
export class SetCartId {
  static readonly type = '[Cart] Set Cart Id';
  constructor(public cartId: string | null) {}
}

/**
 * Stores the backend order ID returned from POST /api/carts/{id}/checkout.
 */
export class SetOrderId {
  static readonly type = '[Cart] Set Order Id';
  constructor(public orderId: string | null, public receiptQrCodeBase64: string | null = null) {}
}

/**
 * Adds a new item to the cart.
 * If the item already exists, its quantity will be increased.
 */
export class AddItem {
  static readonly type = '[Cart] Add Item';
  constructor(public payload: CartItem) {}
}
export class UpdateItem {
  static readonly type = '[Cart] Update Item';
  constructor(public item: CartItem) {}
}

/**
 * Removes an item from the cart by its unique ID.
 */
export class RemoveItem {
  static readonly type = '[Cart] Remove Item';
  constructor(public itemId: any) {}
}

/**
 * Increments the quantity of a specific item in the cart by 1.
 */
export class IncrementItemQuantity {
  static readonly type = '[Cart] Increment Item Quantity';
  constructor(public itemId: any) {}
}

/**
 * Decrements the quantity of a specific item in the cart by 1.
 * If the quantity reaches zero, the item will be removed.
 */
export class DecrementItemQuantity {
  static readonly type = '[Cart] Decrement Item Quantity';
  constructor(public itemId: any) {}
}

/**
 * Clears all items from the cart and resets totals.
 */
export class ClearCart {
  static readonly type = '[Cart] Clear Cart';
}

/**
 * Applies or updates a discount percentage for the cart.
 */
export class ApplyDiscount {
  static readonly type = '[Cart] Apply Discount';
  constructor(public discount: number) {}
}

/**
 * Applies or updates a service charge for the cart.
 */
export class ApplyServiceCharge {
  static readonly type = '[Cart] Apply Service Charge';
  constructor(public serviceCharge: number) {}
}

/**
 * Updates the customer information associated with the cart.
 */
export class UpdateCustomerInfo {
  static readonly type = '[Cart] Update Customer Info';
  constructor(public customer: CustomerInfo) {}
}

/**
 * Update total and subtotal if user enter cart price manually
 */
export class UpdateSubTotalAndTotal {
  static readonly type = '[Cart] Update SubTotal and Total';
  constructor(public subTotal: number) {}
}


/**
 * Marks the current order as a draft or updates draft info.
 */
export class SaveDraft {
  static readonly type = '[Cart] Save Draft';
  constructor(
    public isDraft: boolean,
  ) {}
}

/**
 * Loads a full cart payload into the store (used when resuming carts).
 */
export class LoadCartItems {
  static readonly type = '[Cart] Load Cart Items';
  constructor(public items: CartItem[]) {}
}

/**
 * Restaurant Table & Order Type Actions
 */
export class SetCartTable {
  static readonly type = '[Cart] Set Cart Table';
  constructor(public tableId: number | null, public tableName: string | null) {}
}

export class SetCartOrderType {
  static readonly type = '[Cart] Set Cart Order Type';
  constructor(public orderType: 'dine-in' | 'takeaway') {}
}

export class SetCartNotes {
  static readonly type = '[Cart] Set Cart Notes';
  constructor(public notes: string) {}
}
