export type SMEVertical = 'retail' | 'cafe';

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

export interface SMECatalogEnvelope {
  app_name: string;
  platform: string;
  mode: string;
  business_vertical: SMEVertical;
  version: string;
  opt_in_addons?: Array<{
    code: string;
    name: string;
    icon: string;
    color: string;
    default_enabled: boolean;
    effect: string;
  }>;
  microcopy_overrides?: Record<string, string>;
}

export interface BackendCatalogConfig {
  loadedFromBackend: boolean;
  profileCode: string;
  businessVertical: SMEVertical;
  releaseVersion?: number;
  themePreset: string;
  theme: CatalogTheme;
  currency: string;
  textDirection: 'ltr' | 'rtl';
  featureFlags: Record<string, boolean>;
  labelOverrides: Record<string, string>;
  smeCatalog?: SMECatalogEnvelope;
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

export interface ParkedBill {
  id: string;
  createdAt: string;
  lines: CartLine[];
  total: number;
}

export interface PastBill {
  id: string;
  number: string;
  time: string;
  method: string;
  total: number;
  itemsCount: number;
  status: 'paid' | 'voided' | 'refunded';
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
