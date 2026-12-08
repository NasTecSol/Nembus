import { CustomerInfo } from '../cart/cart.model';

export interface SelectedModifier {
  id: number;
  name: string;
  priceAdjustment: number;
  groupName?: string;
  groupId?: number;
}

export interface SelectedComboComponent {
  componentId: number;
  menuItemId: number;
  name: string;
  groupName: string;
  priceAdjustment: number;
  selectedModifiers?: SelectedModifier[];
}

export interface RestaurantCartItem {
  id: string; // client UUID or line identifier
  menuItemId: number;
  /** Restaurant menu item kind, used to distinguish bundles from stock items. */
  itemType?: 'standard' | 'combo' | string;
  /**
   * Inventory product linked to the menu item. Required to create the POS
   * transaction line at checkout (POST /api/pos/transactions).
   */
  productId?: number;
  name: string;
  basePrice: number;
  priceListId?: number;
  isPromotional?: boolean;
  preparationTimeMin?: number;
  promotionName?: string | null;
  discountPercent?: string | number | null;
  quantity: number;
  unitPrice: number; // basePrice + modifiers total
  subtotal: number; // unitPrice * quantity
  selectedModifiers: SelectedModifier[];
  selectedComboComponents?: SelectedComboComponent[];
  notes?: string;
  status?: string; // 'pending', 'confirmed', 'preparing', 'ready', 'served'
  backendLineId?: string;
  cartItemId?: string;
}

export interface RestaurantOrderStateModel {
  orderId: string | null;
  orderNumber: string | null;
  orderType: 'dine-in' | 'takeaway';
  tableId: number | null;
  tableName: string | null;
  items: RestaurantCartItem[];
  subTotal: number;
  taxAmount: number;
  totalAmount: number;
  totalQuantity: number;
  discountPercentage: number;
  customer?: CustomerInfo;
  status: string; // 'draft', 'pending', 'confirmed', 'preparing', 'settled'
  paymentStatus?: string;
  paidAt?: string | null;
  /** Timestamp recorded when this order was first successfully sent to the kitchen. */
  kitchenSentAt?: string | null;
  /** Server's canonical order timestamp, when available. */
  orderedAt?: string | null;
  metadata?: Record<string, any>;
  notes?: string;
}
