import { Injectable } from '@angular/core';
import { State, Action, StateContext, Selector, NgxsOnInit } from '@ngxs/store';
import { CartItem, CartStateModel } from './cart.model';
import {
  AddItem,
  RemoveItem,
  IncrementItemQuantity,
  DecrementItemQuantity,
  ClearCart,
  ApplyDiscount,
  ApplyServiceCharge,
  UpdateCustomerInfo,
  SaveDraft,
  UpdateSubTotalAndTotal,
  UpdateItem,
  SetCartId,
  SetOrderId,
  RefreshCartTotals,
  LoadCartItems,
  SetCartTable,
  SetCartOrderType,
  SetCouponCode,
  SetCartNotes,
} from './cart.actions';

@State<CartStateModel>({
    name: 'cart',
    defaults: {
        items: [],
        subTotal: 0,
        taxAmount: 0,
        totalAmount: 0,
        totalQuantity: 0,
        discount: 0,
        discountAmount: 0,
        couponCode: null,
        serviceCharge: 0,
        isDraft: false,
        cartId: null,
        orderId: null,
        customer: { id: '', name: '', mobileNo: '', taxNumber: '', avatar: '' },
    },
})
@Injectable()
export class CartState implements NgxsOnInit {
    ngxsOnInit(ctx: StateContext<CartStateModel>): void {
        const state = ctx.getState();
        if (state.items && state.items.length > 0) {
            this.recalculateTotals(ctx, state.items);
        }
    }
    /* ==============================
     SELECTORS
     ============================== */
    @Selector()
    static selectCart(state: CartStateModel): CartStateModel {
        return state;
    }

    /* ==============================
     PRIVATE HELPERS
     ============================== */
    private recalculateTotals(
        stateContext: StateContext<CartStateModel>,
        items: CartItem[]
    ): void {
        const state = stateContext.getState();

        const salesItems = items.filter(item => !item.isReturn);
        const returnItems = items.filter(item => item.isReturn);

        const salesSubTotal = salesItems.reduce(
            (sum, item) => sum + (item.price * item.quantity),
            0
        );
        const returnSubTotal = returnItems.reduce(
            (sum, item: any) => sum + (item.subtotal !== undefined ? item.subtotal : (item.price * item.quantity)),
            0
        );
        const returnTotal = returnItems.reduce(
            (sum, item: any) => sum + (item.totalAmount !== undefined ? item.totalAmount : (item.price * item.quantity)),
            0
        );

        // Subtotal shows net items subtotal
        const subTotal = Number((salesSubTotal - returnSubTotal).toFixed(2));
        const totalQuantity = items.reduce(
            (sum, item) => sum + item.quantity,
            0
        );

        // Apply discount and service charge only to sales
        let taxableAmount = salesSubTotal;
        let discountAmount = 0;
        if (state.discount) {
            discountAmount = (taxableAmount * state.discount) / 100;
            taxableAmount -= discountAmount;
        }
        if (state.serviceCharge) {
            taxableAmount += state.serviceCharge;
        }

        // Tax is calculated ONLY on forward sales (no tax is returned or refunded on return items)
        const taxAmount = Number((Math.max(0, taxableAmount) * 0.15).toFixed(2));
        const totalAmount = Number((taxableAmount + taxAmount - returnTotal).toFixed(2));

        stateContext.patchState({
            items,
            subTotal,
            taxAmount,
            totalAmount,
            totalQuantity,
            discountAmount,
        });
    }
@Action(UpdateItem)
updateItem(ctx: StateContext<CartStateModel>, action: UpdateItem) {
  const state = ctx.getState();
  const updatedItems = state.items.map(item =>
    item.id === action.item.id ? action.item : item
  );
  this.recalculateTotals(ctx, updatedItems);  // ✅ Use this
}
    /* ==============================
     ACTION HANDLERS
     ============================== */

    @Action(AddItem)
    addItemToCart(ctx: StateContext<CartStateModel>, action: AddItem): void {
        const state = ctx.getState();
        const items = [...state.items];
        const existingIndex = items.findIndex(
            (i) => i.id === action.payload.id ||
            (Boolean(action.payload.menuItemId) &&
             i.menuItemId === action.payload.menuItemId &&
             JSON.stringify(i.selectedModifiers || []) === JSON.stringify(action.payload.selectedModifiers || []) &&
             JSON.stringify(i.selectedComboComponents || []) === JSON.stringify(action.payload.selectedComboComponents || []) &&
             (i.notes || '').trim() === (action.payload.notes || '').trim())
        );

        if (existingIndex > -1) {
            items[existingIndex] = {
                ...items[existingIndex],
                ...(action.payload.availableStock !== undefined
                    ? { availableStock: action.payload.availableStock }
                    : {}),
                ...(action.payload.productId !== undefined
                    ? { productId: action.payload.productId }
                    : {}),
                ...(action.payload.stockUnitsPerQuantity !== undefined
                    ? { stockUnitsPerQuantity: action.payload.stockUnitsPerQuantity }
                    : {}),
                ...(action.payload.stockUomCode !== undefined
                    ? { stockUomCode: action.payload.stockUomCode }
                    : {}),
                ...(action.payload.wholesaleQuantityStep !== undefined
                    ? { wholesaleQuantityStep: action.payload.wholesaleQuantityStep }
                    : {}),
                ...(action.payload.wholesaleMaxQuantity !== undefined
                    ? { wholesaleMaxQuantity: action.payload.wholesaleMaxQuantity }
                    : {}),
                quantity:
                    items[existingIndex].quantity + action.payload.quantity,
            };
        } else {
            items.push(action.payload);
        }

        this.recalculateTotals(ctx, items);
    }

    @Action(RemoveItem)
    removeItemFromCart(
        ctx: StateContext<CartStateModel>,
        action: RemoveItem
    ): void {
        const state = ctx.getState();
        const updatedItems = state.items.filter(
            (item) => item.id !== action.itemId
        );
        this.recalculateTotals(ctx, updatedItems);
    }

    @Action(IncrementItemQuantity)
    incrementItemQuantity(
        ctx: StateContext<CartStateModel>,
        action: IncrementItemQuantity
    ): void {
        const state = ctx.getState();
        const updatedItems = state.items.map((item) =>
            item.id === action.itemId
                ? { ...item, quantity: item.quantity + 1 }
                : item
        );
        this.recalculateTotals(ctx, updatedItems);
    }

    @Action(DecrementItemQuantity)
    decrementItemQuantity(
        ctx: StateContext<CartStateModel>,
        action: DecrementItemQuantity
    ): void {
        const state = ctx.getState();
        const updatedItems = state.items
            .map((item) =>
                item.id === action.itemId
                    ? { ...item, quantity: Math.max(item.quantity - 1, 0) }
                    : item
            )
            .filter((item) => item.quantity > 0);
        this.recalculateTotals(ctx, updatedItems);
    }

    @Action(ApplyDiscount)
    applyDiscount(
        ctx: StateContext<CartStateModel>,
        action: ApplyDiscount
    ): void {
        const state = ctx.getState();
        ctx.patchState({ discount: action.discount });
        this.recalculateTotals(ctx, state.items);
    }

    @Action(ApplyServiceCharge)
    applyServiceCharge(
        ctx: StateContext<CartStateModel>,
        action: ApplyServiceCharge
    ): void {
        const state = ctx.getState();
        ctx.patchState({ serviceCharge: action.serviceCharge });
        this.recalculateTotals(ctx, state.items);
    }

    @Action(UpdateCustomerInfo)
    updateCustomerInfo(
        ctx: StateContext<CartStateModel>,
        action: UpdateCustomerInfo
    ): void {
        ctx.patchState({ customer: action.customer });
    }

    @Action(LoadCartItems)
    loadCartItems(
        ctx: StateContext<CartStateModel>,
        action: LoadCartItems
    ): void {
        const state = ctx.getState();
        this.recalculateTotals(ctx, action.items);
    }

    @Action(SetCartId)
    setCartId(ctx: StateContext<CartStateModel>, action: SetCartId): void {
        ctx.patchState({ cartId: action.cartId });
    }

    @Action(SetOrderId)
    setOrderId(ctx: StateContext<CartStateModel>, action: SetOrderId): void {
        ctx.patchState({
            orderId: action.orderId,
            receiptQrCodeBase64: action.orderId ? action.receiptQrCodeBase64 : null,
        });
    }

    @Action(SaveDraft)
    saveDraft(ctx: StateContext<CartStateModel>, action: SaveDraft): void {
        ctx.patchState({ isDraft: action.isDraft });
    }

    @Action(UpdateSubTotalAndTotal)
    updateSubTotalAndTotal(
        ctx: StateContext<CartStateModel>,
        action: UpdateSubTotalAndTotal
    ) {
        const state = ctx.getState();
        const serviceCharge = state.serviceCharge ?? 0;
        const discountPercent = state.discount ?? 0;
        const totalBeforeDiscount = action.subTotal + serviceCharge;
        const discountAmount = (totalBeforeDiscount * discountPercent) / 100;
        const taxableAmount = totalBeforeDiscount - discountAmount;

        // Calculate optimistic taxAmount (15% exclusive VAT)
        const taxAmount = Number((taxableAmount * 0.15).toFixed(2));
        const totalAmount = Number((taxableAmount + taxAmount).toFixed(2));

        ctx.patchState({
            subTotal: action.subTotal,
            taxAmount,
            totalAmount,
            discountAmount,
        });
    }

    @Action(RefreshCartTotals)
    refreshCartTotals(ctx: StateContext<CartStateModel>, action: RefreshCartTotals): void {
        // Write server-computed values directly into the authoritative state fields.
        // This avoids the parallel server* fields approach which was broken by NGXS
        // storage-plugin rehydration when those fields were absent from the persisted object.
        ctx.patchState({
            subTotal: action.serverSubtotal,
            taxAmount: Math.max(0, action.serverTaxAmount),
            totalAmount: action.serverTotal,
            discountAmount: action.serverDiscountAmount,
            couponCode: action.serverCouponCode !== undefined ? action.serverCouponCode : ctx.getState().couponCode
        });
    }

    @Action(SetCouponCode)
    setCouponCode(ctx: StateContext<CartStateModel>, action: SetCouponCode): void {
        ctx.patchState({
            couponCode: action.couponCode
        });
    }

    @Action(SetCartTable)
    setCartTable(ctx: StateContext<CartStateModel>, action: SetCartTable): void {
        ctx.patchState({
            tableId: action.tableId,
            tableName: action.tableName,
            orderType: action.tableId ? 'dine-in' : 'takeaway'
        });
    }

    @Action(SetCartOrderType)
    setCartOrderType(ctx: StateContext<CartStateModel>, action: SetCartOrderType): void {
        ctx.patchState({ orderType: action.orderType });
    }

    @Action(SetCartNotes)
    setCartNotes(ctx: StateContext<CartStateModel>, action: SetCartNotes): void {
        // Update the notes in the cart state model
        ctx.patchState({ notes: action.notes });
    }

    @Action(ClearCart)
    clearCart(ctx: StateContext<CartStateModel>): void {
        ctx.setState({
            items: [],
            subTotal: 0,
            taxAmount: 0,
            totalAmount: 0,
            totalQuantity: 0,
            discount: 0,
            serviceCharge: 0,
            isDraft: false,
            cartId: null,
            orderId: null,
            notes: '',
            customer: {
                id: '',
                name: '',
                mobileNo: '',
                taxNumber: '',
                avatar: '',
            },
        });
    }
}
