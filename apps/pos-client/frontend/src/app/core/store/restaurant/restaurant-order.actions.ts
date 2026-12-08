import { RestaurantCartItem, RestaurantOrderStateModel } from './restaurant-order.model';
import { CustomerInfo } from '../cart/cart.model';

export class SetOrderType {
  static readonly type = '[RestaurantOrder] Set Order Type';
  constructor(public orderType: 'dine-in' | 'takeaway') {}
}

export class SetTable {
  static readonly type = '[RestaurantOrder] Set Table';
  constructor(public tableId: number | null, public tableName: string | null) {}
}

export class AddRestaurantItem {
  static readonly type = '[RestaurantOrder] Add Item';
  constructor(public payload: RestaurantCartItem) {}
}

export class RemoveRestaurantItem {
  static readonly type = '[RestaurantOrder] Remove Item';
  constructor(public itemId: string) {}
}

export class IncrementRestaurantItemQty {
  static readonly type = '[RestaurantOrder] Increment Item Qty';
  constructor(public itemId: string) {}
}

export class DecrementRestaurantItemQty {
  static readonly type = '[RestaurantOrder] Decrement Item Qty';
  constructor(public itemId: string) {}
}

export class SetRestaurantOrderId {
  static readonly type = '[RestaurantOrder] Set Order Id';
  constructor(public orderId: string | null, public orderNumber: string | null) {}
}

export class LoadRestaurantOrder {
  static readonly type = '[RestaurantOrder] Load Order';
  constructor(public payload: RestaurantOrderStateModel) {}
}

export class SetRestaurantOrderStatus {
  static readonly type = '[RestaurantOrder] Set Order Status';
  constructor(public status: string) {}
}

export class SetRestaurantKitchenSentAt {
  static readonly type = '[RestaurantOrder] Set Kitchen Sent At';
  constructor(public kitchenSentAt: string | null) {}
}

export class ClearRestaurantOrder {
  static readonly type = '[RestaurantOrder] Clear Order';
}

export class ApplyRestaurantDiscount {
  static readonly type = '[RestaurantOrder] Apply Discount';
  constructor(public discountPercentage: number) {}
}

export class UpdateRestaurantCustomer {
  static readonly type = '[RestaurantOrder] Update Customer';
  constructor(public customer: CustomerInfo) {}
}
