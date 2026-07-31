import { CustomerInfo } from '../cart/cart.model';

export interface SelectedModifier {
  id: number;
  name: string;
  priceAdjustment: number;
}

export interface RestaurantCartItem {
  id: string; // client UUID or line identifier
  menuItemId: number;
  name: string;
  basePrice: number;
  quantity: number;
  unitPrice: number; // basePrice + modifiers total
  subtotal: number; // unitPrice * quantity
  selectedModifiers: SelectedModifier[];
  notes?: string;
  status?: string; // 'pending', 'confirmed', 'preparing', 'ready', 'served'
  backendLineId?: number;
  cartItemId?: string;
}

export interface RestaurantOrderStateModel {
  orderId: number | null;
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
  notes?: string;
}
