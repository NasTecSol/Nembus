export type SMEVertical = 'retail' | 'cafe' | 'general';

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

export interface RoleCapabilities {
  role_mode: 'manager' | 'operator';
  can_approve: boolean;
  can_close_shift: boolean;
  can_view_reports: boolean;
  can_switch_store: boolean;
  has_work_orders: boolean;
}

export interface SMECatalogEnvelope {
  app_name: string;
  platform: string;
  mode: string;
  business_vertical: SMEVertical | string;
  version: string;
  role_capabilities?: RoleCapabilities;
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

export interface StoreOption {
  id: number;
  name: string;
  code?: string;
}

export interface BackendCatalogConfig {
  loadedFromBackend: boolean;
  profileCode: string;
  businessVertical: SMEVertical | string;
  releaseVersion?: number;
  themePreset: string;
  theme: CatalogTheme;
  currency: string;
  textDirection: 'ltr' | 'rtl';
  featureFlags: Record<string, boolean>;
  labelOverrides: Record<string, string>;
  roleCapabilities: RoleCapabilities;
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

export interface WorkOrderStage {
  id?: string;
  code: string;
  name: string;
  sequence?: number;
  sort_order?: number;
  is_initial?: boolean;
  is_terminal?: boolean;
  allowed_next?: string[];
  notify_customer?: boolean;
}

export interface WorkOrder {
  id: string;
  wo_number?: string;
  work_order_number?: string;
  status: string;
  stage_code?: string;
  stage_name?: string;
  customer_name?: string;
  product_id?: number;
  product_name?: string;
  sales_order_id?: string;
  sales_order_number?: string;
  store_id?: number | null;
  quantity?: number;
  due_date?: string;
  assigned_partner_name?: string;
  partner_id?: number | null;
  spec_snapshot?: Record<string, any> | null;
  metadata?: Record<string, any> | null;
  notes?: string;
  updated_at?: string;
}
