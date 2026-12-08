import { Injectable } from '@angular/core';
import { State, Action, StateContext, Selector } from '@ngxs/store';
import { RestaurantOrderStateModel, RestaurantCartItem } from './restaurant-order.model';
import {
  SetOrderType,
  SetTable,
  AddRestaurantItem,
  RemoveRestaurantItem,
  IncrementRestaurantItemQty,
  DecrementRestaurantItemQty,
  SetRestaurantOrderId,
  SetRestaurantOrderStatus,
  SetRestaurantKitchenSentAt,
  ClearRestaurantOrder,
  ApplyRestaurantDiscount,
  UpdateRestaurantCustomer,
  LoadRestaurantOrder
} from './restaurant-order.actions';

const DEFAULT_STATE: RestaurantOrderStateModel = {
  orderId: null,
  orderNumber: null,
  orderType: 'takeaway',
  tableId: null,
  tableName: null,
  items: [],
  subTotal: 0,
  taxAmount: 0,
  totalAmount: 0,
  totalQuantity: 0,
  discountPercentage: 0,
  status: 'draft'
};

@State<RestaurantOrderStateModel>({
  name: 'restaurantOrder',
  defaults: DEFAULT_STATE
})
@Injectable()
export class RestaurantOrderState {

  @Selector()
  static selectOrder(state: RestaurantOrderStateModel): RestaurantOrderStateModel {
    return state;
  }

  @Selector()
  static selectItems(state: RestaurantOrderStateModel): RestaurantCartItem[] {
    return state.items;
  }

  @Selector()
  static selectTotalQuantity(state: RestaurantOrderStateModel): number {
    return state.totalQuantity;
  }

  @Action(SetOrderType)
  setOrderType(ctx: StateContext<RestaurantOrderStateModel>, action: SetOrderType) {
    ctx.patchState({ orderType: action.orderType });
  }

  @Action(SetTable)
  setTable(ctx: StateContext<RestaurantOrderStateModel>, action: SetTable) {
    ctx.patchState({
      tableId: action.tableId,
      tableName: action.tableName,
      orderType: action.tableId ? 'dine-in' : 'takeaway'
    });
  }

  @Action(AddRestaurantItem)
  addItem(ctx: StateContext<RestaurantOrderStateModel>, action: AddRestaurantItem) {
    const state = ctx.getState();
    const items = [...state.items];
    const existingIndex = items.findIndex(i =>
      i.id === action.payload.id ||
      (i.menuItemId === action.payload.menuItemId &&
       JSON.stringify(i.selectedModifiers || []) === JSON.stringify(action.payload.selectedModifiers || []) &&
       JSON.stringify(i.selectedComboComponents || []) === JSON.stringify(action.payload.selectedComboComponents || []) &&
       (i.notes || '').trim() === (action.payload.notes || '').trim())
    );

    if (existingIndex > -1) {
      const existing = items[existingIndex];
      const newQty = existing.quantity + action.payload.quantity;
      items[existingIndex] = {
        ...existing,
        quantity: newQty,
        subtotal: existing.unitPrice * newQty
      };
    } else {
      items.push(action.payload);
    }

    this.recalculateAndPatch(ctx, items, state.discountPercentage);
  }

  @Action(RemoveRestaurantItem)
  removeItem(ctx: StateContext<RestaurantOrderStateModel>, action: RemoveRestaurantItem) {
    const state = ctx.getState();
    const items = state.items.filter(i => i.id !== action.itemId);
    this.recalculateAndPatch(ctx, items, state.discountPercentage);
  }

  @Action(IncrementRestaurantItemQty)
  incrementQty(ctx: StateContext<RestaurantOrderStateModel>, action: IncrementRestaurantItemQty) {
    const state = ctx.getState();
    const items = state.items.map(item => {
      if (item.id === action.itemId) {
        const qty = item.quantity + 1;
        return { ...item, quantity: qty, subtotal: item.unitPrice * qty };
      }
      return item;
    });
    this.recalculateAndPatch(ctx, items, state.discountPercentage);
  }

  @Action(DecrementRestaurantItemQty)
  decrementQty(ctx: StateContext<RestaurantOrderStateModel>, action: DecrementRestaurantItemQty) {
    const state = ctx.getState();
    const items: RestaurantCartItem[] = [];
    for (const item of state.items) {
      if (item.id === action.itemId) {
        if (item.quantity > 1) {
          const qty = item.quantity - 1;
          items.push({ ...item, quantity: qty, subtotal: item.unitPrice * qty });
        }
        // Qty 1 -> 0 means remove item
      } else {
        items.push(item);
      }
    }
    this.recalculateAndPatch(ctx, items, state.discountPercentage);
  }

  @Action(SetRestaurantOrderId)
  setOrderId(ctx: StateContext<RestaurantOrderStateModel>, action: SetRestaurantOrderId) {
    ctx.patchState({ orderId: action.orderId, orderNumber: action.orderNumber });
  }

  @Action(SetRestaurantOrderStatus)
  setStatus(ctx: StateContext<RestaurantOrderStateModel>, action: SetRestaurantOrderStatus) {
    ctx.patchState({ status: action.status });
  }

  @Action(SetRestaurantKitchenSentAt)
  setKitchenSentAt(ctx: StateContext<RestaurantOrderStateModel>, action: SetRestaurantKitchenSentAt) {
    ctx.patchState({ kitchenSentAt: action.kitchenSentAt });
  }

  @Action(ApplyRestaurantDiscount)
  applyDiscount(ctx: StateContext<RestaurantOrderStateModel>, action: ApplyRestaurantDiscount) {
    const state = ctx.getState();
    this.recalculateAndPatch(ctx, state.items, action.discountPercentage);
  }

  @Action(UpdateRestaurantCustomer)
  updateCustomer(ctx: StateContext<RestaurantOrderStateModel>, action: UpdateRestaurantCustomer) {
    ctx.patchState({ customer: action.customer });
  }

  @Action(LoadRestaurantOrder)
  loadOrder(ctx: StateContext<RestaurantOrderStateModel>, action: LoadRestaurantOrder) {
    const payload = action.payload;
    ctx.setState({
      ...DEFAULT_STATE,
      ...payload,
      items: [...(payload.items || [])]
    });
  }

  @Action(ClearRestaurantOrder)
  clearOrder(ctx: StateContext<RestaurantOrderStateModel>) {
    ctx.setState(DEFAULT_STATE);
  }

  private recalculateAndPatch(
    ctx: StateContext<RestaurantOrderStateModel>,
    items: RestaurantCartItem[],
    discountPct: number
  ) {
    const subTotal = items.reduce((acc, i) => acc + i.subtotal, 0);
    const totalQuantity = items.reduce((acc, i) => acc + i.quantity, 0);
    const discountAmount = (subTotal * discountPct) / 100;
    const taxableAmount = subTotal - discountAmount;
    const taxAmount = taxableAmount * 0.15; // 15% VAT default
    const totalAmount = taxableAmount + taxAmount;

    ctx.patchState({
      items,
      subTotal: Number(subTotal.toFixed(2)),
      taxAmount: Number(taxAmount.toFixed(2)),
      totalAmount: Number(totalAmount.toFixed(2)),
      totalQuantity,
      discountPercentage: discountPct
    });
  }
}
