// Single item structure
export interface CartItem {
    id: any;
    name: string;
    price: number;
    quantity: number;

    barcode?: any;
    itemNo?: string;
    size?: string;
    category?: string;
     image?: string;
}

// Optional: customer info structure
export interface CustomerInfo {
    id: any;
    name: string;
    mobileNo: string;
    avatar: string;
    taxNumber: string;
}

// Cart state structure
export interface CartStateModel {
    items: CartItem[]; // Array of cart items
    subTotal: number; // Total price before discount and service charges
    totalAmount: number; // Total price after discount and service charges
    totalQuantity: number; // Total number of items

    discount?: number; // Discount percentage (e.g., 10 for 10%)
    serviceCharge?: number; // Extra charges (fixed or percentage)
    customer?: CustomerInfo; // Optional customer info

    isDraft?: boolean; // Whether this order is saved as a draft
    cartId?: number | null; // Backend cart ID from POST /api/carts
    orderId?: number | null; // Backend order ID returned from POST /api/carts/{id}/checkout
}
