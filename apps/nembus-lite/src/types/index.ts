export interface Tenant {
  id?: string;
  tenant_name: string;
  slug: string;
  is_active?: boolean;
}

export interface UserProfile {
  id: number;
  username: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  role?: string;
}

export interface CatalogTheme {
  primary: string;
  navy: string;
  accent: string;
  canvas: string;
  surface: string;
  border: string;
  success: string;
  warning: string;
  danger: string;
  billPrinted: string;
  whatsapp: string;
}

export interface BackendCatalogConfig {
  loadedFromBackend: boolean;
  releaseVersion?: number;
  themePreset: string;
  theme: CatalogTheme;
  currency: string;
  textDirection: 'ltr' | 'rtl';
  featureFlags: Record<string, boolean>;
  labelOverrides: Record<string, string>;
  navModules: Array<{
    code: string;
    name: string;
    menus?: Array<{ code: string; name: string; route_path?: string }>;
  }>;
}

export interface ProductItem {
  id: number;
  name: string;
  category: string;
  price: number;
  stock: number;
  systemStock: number;
  countedStock: number;
}

export interface CartLine {
  productId: number;
  name: string;
  price: number;
  qty: number;
}

export interface CustomerCredit {
  id: string | number;
  name: string;
  phone: string;
  balance: number;
  status: 'overdue' | 'due' | 'paid';
  note: string;
}

export interface DiningTable {
  id: number;
  name: string;
  seats: number;
  status: 'free' | 'occupied' | 'printed';
  total: number;
  minutes: number;
}

export interface KdsTicket {
  id: string;
  table: string;
  minutes: number;
  status: 'cooking' | 'ready';
  items: string[];
}

export interface ApprovalRequest {
  id: string | number;
  title: string;
  requestedBy: string;
  reference: string;
}
