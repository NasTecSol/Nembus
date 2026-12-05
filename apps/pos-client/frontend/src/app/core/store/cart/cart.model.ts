// Single item structure
export interface CartItem {
    id: any;
    name: string;
    price: number;
    quantity: number;
    /** UUID of this line in the backend cart (from POST /api/carts/{id}/items response) */
    cartItemId?: string;

    barcode?: any;
    itemNo?: string;
    size?: string;
    category?: string;
    image?: string;
    /** Available product stock, used as the quantity cap in wholesale mode. */
    availableStock?: number;
    /** Inventory base units consumed by one quantity of this cart line's UOM. */
    stockUnitsPerQuantity?: number;
    stockUomCode?: string;
    /** Wholesale quantity increment/minimum for this package, e.g. 12 pieces. */
    wholesaleQuantityStep?: number;
    wholesaleMaxQuantity?: number | null;

    // Optional restaurant metadata
    selectedModifiers?: Array<{ id: number; name: string; priceAdjustment: number }>;
    selectedComboComponents?: any[];
    notes?: string;
    menuItemId?: number;
    priceListId?: number;
    isPromotional?: boolean;
    promotionName?: string | null;
    discountPercent?: string | number | null;
    preparationTimeMin?: number;

    // Optional return/refund metadata
    isReturn?: boolean;
    returnReason?: string;
    originalBillNumber?: string;
    originalTransactionId?: number;
    original_transaction_id?: number;
    productId?: number;
    product_id?: number;
    product_variant_id?: number;
    line_id?: number;
    condition?: string;
    restock?: boolean;
    subtotal?: number;
    taxAmount?: number;
    totalAmount?: number;
}

// Optional: customer info structure
export interface CustomerInfo {
    id: string;
    name: string;
    mobileNo: string;
    avatar: string;
    taxNumber: string;
    /** guest_email from the API cart response */
    email?: string;
    /** guest_identifier from the API cart response */
    guestIdentifier?: string;
}

// Cart state structure
export interface CartStateModel {
    items: CartItem[];
    subTotal: number;      // Subtotal (server-accurate after refresh, optimistic before)
    taxAmount: number;     // Tax amount — set from server on every cart refresh
    totalAmount: number;   // Grand total (server-accurate after refresh, optimistic before)
    totalQuantity: number;

    discount?: number;
    discountAmount?: number;
    couponCode?: string | null;
    serviceCharge?: number;
    customer?: CustomerInfo;

    isDraft?: boolean;
    /** Backend cart UUID from POST /api/carts */
    cartId?: string | null;
    /** Backend order UUID returned from POST /api/carts/{id}/checkout */
    orderId?: string | null;
    orderNumber?: string | null;
    /** QR returned by ZATCA after successful reporting of this order. */
    receiptQrCodeBase64?: string | null;
    notes?: string;

    // Optional restaurant order metadata
    orderType?: 'dine-in' | 'takeaway';
    tableId?: number | null;
    tableName?: string | null;
    restaurantStatus?: string;
    /** Kitchen submission timestamp for restaurant orders, used by public prep tracking. */
    kitchenSentAt?: string | null;
    orderedAt?: string | null;
}

