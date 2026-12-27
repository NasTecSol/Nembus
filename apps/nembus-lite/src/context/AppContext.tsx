import React, { createContext, useContext, useState, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest, DEFAULT_API_BASE_URL } from '../api/client';
import {
  ApprovalRequest,
  BackendCatalogConfig,
  CartLine,
  CustomerCredit,
  DiningTable,
  KdsTicket,
  ParkedBill,
  PastBill,
  ProductItem,
  RoleCapabilities,
  SMECatalogEnvelope,
  SMEVertical,
  StoreOption,
  Tenant,
  UserProfile,
  WorkOrder,
  WorkOrderStage,
} from '../types';

const DEFAULT_ROLE_CAPS: RoleCapabilities = {
  role_mode: 'manager',
  can_approve: true,
  can_close_shift: true,
  can_view_reports: true,
  can_switch_store: true,
  has_work_orders: false,
};

const RETAIL_FALLBACK_CATALOG: BackendCatalogConfig = {
  loadedFromBackend: false,
  profileCode: 'sme_retail',
  businessVertical: 'retail',
  themePreset: 'nembus-lite-retail',
  theme: {
    primary: '#009689',
    navy: '#0F172B',
    accent: '#10B981',
    canvas: '#F5F6F8',
    surface: '#FFFFFF',
    border: '#E5E7EB',
    success: '#10B981',
    warning: '#F79009',
    danger: '#EA2929',
    billPrinted: '#7C3AED',
    whatsapp: '#16A34A',
  },
  currency: 'SAR',
  textDirection: 'ltr',
  featureFlags: {
    table_service: false,
    mobile_kds: false,
    customers_tab: true,
    zatca: true,
    multi_branch: false,
    whatsapp_receipts: true,
    owner_pin_override: true,
    storefront: false,
  },
  labelOverrides: {
    inventory_products: 'My Items',
    inventory_counts: 'Check & Fix Stock',
    customers: 'Customers (Who Owes Me)',
  },
  roleCapabilities: { ...DEFAULT_ROLE_CAPS, has_work_orders: false },
  navModules: [],
};

const CAFE_FALLBACK_CATALOG: BackendCatalogConfig = {
  loadedFromBackend: false,
  profileCode: 'sme_cafe',
  businessVertical: 'cafe',
  themePreset: 'nembus-lite-cafe',
  theme: {
    primary: '#D97706',
    navy: '#18181B',
    accent: '#10B981',
    canvas: '#FAFAF9',
    surface: '#FFFFFF',
    border: '#E7E5E4',
    success: '#10B981',
    warning: '#F79009',
    danger: '#EA2929',
    billPrinted: '#7C3AED',
    whatsapp: '#16A34A',
  },
  currency: 'SAR',
  textDirection: 'ltr',
  featureFlags: {
    table_service: true,
    mobile_kds: true,
    customers_tab: false,
    zatca: true,
    multi_branch: false,
    whatsapp_receipts: true,
    owner_pin_override: true,
    storefront: false,
  },
  labelOverrides: {
    inventory_products: 'My Items',
    inventory_counts: 'Check & Fix Stock',
    restaurant_catalog: 'Menu & Modifiers',
    restaurant_dining: 'Orders & Tables',
  },
  roleCapabilities: { ...DEFAULT_ROLE_CAPS, has_work_orders: false },
  navModules: [],
};

const INITIAL_PRODUCTS: ProductItem[] = [
  { id: 1, name: 'Arabica Coffee 250g', category: 'Drinks', price: 42, stock: 3, systemStock: 5, countedStock: 3 },
  { id: 2, name: 'Fresh Milk 1L', category: 'Drinks', price: 8.5, stock: 24, systemStock: 24, countedStock: 24 },
  { id: 3, name: 'Sourdough Loaf', category: 'Bakery', price: 18, stock: 9, systemStock: 10, countedStock: 9 },
  { id: 4, name: 'Sparkling Water 6pk', category: 'Drinks', price: 12, stock: 15, systemStock: 14, countedStock: 15 },
  { id: 5, name: 'Organic Dates 500g', category: 'Snacks', price: 32, stock: 0, systemStock: 2, countedStock: 0 },
  { id: 6, name: 'Butter Croissant', category: 'Bakery', price: 11, stock: 12, systemStock: 12, countedStock: 12 },
];

const INITIAL_CUSTOMERS: CustomerCredit[] = [
  { id: 1, name: 'Tariq Grocery', phone: '+966 55 123 4567', balance: 1050, status: 'overdue', note: '12 days overdue' },
  { id: 2, name: 'Salma Bakery', phone: '+966 50 987 6543', balance: 800, status: 'due', note: 'Due today' },
  { id: 3, name: 'Omar Café', phone: '+966 54 321 7788', balance: 0, status: 'paid', note: 'All Paid' },
];

const INITIAL_TABLES: DiningTable[] = [
  { id: 1, name: 'Table 1', seats: 4, status: 'free', total: 0, minutes: 0 },
  { id: 2, name: 'Table 2', seats: 4, status: 'occupied', total: 145, minutes: 22 },
  { id: 3, name: 'Table 3', seats: 2, status: 'printed', total: 88, minutes: 34 },
  { id: 4, name: 'Table 4', seats: 6, status: 'free', total: 0, minutes: 0 },
  { id: 5, name: 'Table 5', seats: 4, status: 'occupied', total: 64, minutes: 8 },
  { id: 6, name: 'Table 6', seats: 2, status: 'free', total: 0, minutes: 0 },
];

const INITIAL_KDS: KdsTicket[] = [
  { id: 'ORD-82', table: 'Table 5', minutes: 4, status: 'cooking', items: ['2x Chicken Shawarma (+ Extra Garlic)', '1x Mint Lemonade'] },
  { id: 'ORD-79', table: 'Table 2', minutes: 16, status: 'cooking', items: ['1x Beef Burger Meal (No Onions)', '2x Iced Latte'] },
  { id: 'ORD-78', table: 'Takeaway', minutes: 9, status: 'ready', items: ['2x Club Sandwich'] },
];

const INITIAL_APPROVALS: ApprovalRequest[] = [
  { id: 1, title: '15% Discount (SAR 45)', requestedBy: 'Cashier Ali', reference: '#B-1043' },
  { id: 2, title: 'Void Bill (SAR 120)', requestedBy: 'Cashier Sara', reference: '#B-1041' },
];

const INITIAL_PAST_BILLS: PastBill[] = [
  { id: 'b-1044', number: '#B-1044', time: '14:22', method: 'Card', total: 124, itemsCount: 4, status: 'paid' },
  { id: 'b-1043', number: '#B-1043', time: '13:55', method: 'Cash', total: 78, itemsCount: 3, status: 'paid' },
];

function decodeJwtPayload(jwt: string): Record<string, any> | null {
  try {
    const parts = jwt.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const decoded =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

function inferVertical(
  profileCode?: string,
  smeCat?: SMECatalogEnvelope,
  featureFlags?: Record<string, boolean>
): SMEVertical {
  const v = (smeCat?.business_vertical || '').toLowerCase();
  if (v === 'cafe' || v === 'retail') return v;
  const code = (profileCode || '').toLowerCase();
  if (code.includes('cafe') || code.includes('restaurant') || code.includes('coffee')) return 'cafe';
  if (code.includes('retail')) return 'retail';
  if (featureFlags?.table_service) return 'cafe';
  // clothing_garment, apparel_bespoke_atelier, wholesale, enterprise, etc. use general operator shell
  return 'general';
}

function extractWorkOrdersList(res: any): any[] {
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.data?.work_orders)) return res.data.work_orders;
  if (Array.isArray(res?.work_orders)) return res.work_orders;
  if (Array.isArray(res?.data)) return res.data;
  return [];
}

function mapWorkOrder(w: any): WorkOrder {
  const id = String(w?.id ?? '');
  const woNo = w?.work_order_number || w?.wo_number || w?.number || `WO-${id.slice(0, 8)}`;
  const meta = w?.metadata && typeof w.metadata === 'object' ? w.metadata : {};
  return {
    id,
    wo_number: woNo,
    work_order_number: woNo,
    status: w?.status || 'open',
    stage_code: w?.stage_code || w?.current_stage_code || '',
    stage_name: w?.stage_name || w?.current_stage_name || w?.stage_code || '',
    customer_name: w?.customer_name || w?.customer?.name || '',
    product_id: w?.product_id != null ? Number(w.product_id) : undefined,
    product_name: w?.product_name || w?.item_name || (w?.product_id ? `Product #${w.product_id}` : 'Product'),
    sales_order_id: w?.sales_order_id ? String(w.sales_order_id) : undefined,
    sales_order_number: w?.sales_order_number || meta?.sales_order_number || '',
    quantity: w?.quantity != null ? Number(w.quantity) : undefined,
    due_date: w?.due_date || w?.promised_date || '',
    assigned_partner_name: w?.assigned_partner_name || w?.partner_name || '',
    partner_id: w?.partner_id != null ? Number(w.partner_id) : (meta?.partner_id != null ? Number(meta.partner_id) : undefined),
    spec_snapshot: w?.spec_snapshot || w?.customization_details || null,
    metadata: meta,
    notes: w?.notes || '',
    updated_at: w?.updated_at || w?.created_at || '',
  };
}

function extractWorkOrderStagesList(res: any): WorkOrderStage[] {
  const raw = Array.isArray(res)
    ? res
    : Array.isArray(res?.data?.stages)
    ? res.data.stages
    : Array.isArray(res?.data)
    ? res.data
    : [];
  return raw
    .map((st: any) => ({
      id: st?.id ? String(st.id) : undefined,
      code: st?.code || '',
      name: st?.name || st?.code || '',
      sequence: st?.sort_order ?? st?.sequence ?? 0,
      sort_order: st?.sort_order ?? st?.sequence ?? 0,
      is_initial: !!st?.is_initial,
      is_terminal: !!st?.is_terminal,
      allowed_next: Array.isArray(st?.allowed_next) ? st.allowed_next : undefined,
      notify_customer: !!(st?.default_notify_customer ?? st?.notify_customer),
    }))
    .filter((st: WorkOrderStage) => !!st.code)
    .sort((a: WorkOrderStage, b: WorkOrderStage) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
}

function inferRoleCapabilities(
  smeCat?: SMECatalogEnvelope,
  ui?: any,
  profileCode?: string
): RoleCapabilities {
  const fromSme = smeCat?.role_capabilities;
  const fromUi = ui?.role_capabilities;
  const src = fromSme || fromUi;
  const code = (profileCode || '').toLowerCase();
  const hasWorkOrders =
    src?.has_work_orders ??
    (code.includes('clothing') || code.includes('atelier') || code.includes('garment'));
  return {
    role_mode: (src?.role_mode as any) || 'manager',
    can_approve: src?.can_approve ?? true,
    can_close_shift: src?.can_close_shift ?? true,
    can_view_reports: src?.can_view_reports ?? true,
    can_switch_store: src?.can_switch_store ?? true,
    has_work_orders: !!hasWorkOrders,
  };
}

interface SnackbarState {
  visible: boolean;
  message: string;
  onUndo?: () => void;
}

interface AppContextValue {
  apiBaseUrl: string;
  setApiBaseUrl: (url: string) => void;
  selectedTenant: Tenant | null;
  setSelectedTenant: (t: Tenant | null) => void;
  token: string;
  user: UserProfile | null;
  activeStoreId: number;
  stores: StoreOption[];
  switchStore: (storeId: number) => Promise<void>;
  catalog: BackendCatalogConfig;
  setPreviewVertical: (v: SMEVertical) => void;
  isSyncing: boolean;
  // Operational state
  shiftOpen: boolean;
  openingFloat: number;
  todaySales: number;
  cashInHand: number;
  products: ProductItem[];
  setProducts: React.Dispatch<React.SetStateAction<ProductItem[]>>;
  cart: CartLine[];
  addToCart: (p: ProductItem) => void;
  stepCart: (productId: number, delta: number) => void;
  clearCart: () => void;
  parkedBills: ParkedBill[];
  parkCurrentBill: () => void;
  resumeParkedBill: (billId: string) => void;
  pastBills: PastBill[];
  voidPastBill: (billId: string) => void;
  completeSale: (method: string, total: number) => Promise<void>;
  customers: CustomerCredit[];
  setCustomers: React.Dispatch<React.SetStateAction<CustomerCredit[]>>;
  addCustomer: (name: string, phone: string) => Promise<void>;
  tables: DiningTable[];
  setTables: React.Dispatch<React.SetStateAction<DiningTable[]>>;
  kdsOrders: KdsTicket[];
  setKdsOrders: React.Dispatch<React.SetStateAction<KdsTicket[]>>;
  approvals: ApprovalRequest[];
  setApprovals: React.Dispatch<React.SetStateAction<ApprovalRequest[]>>;
  decideApproval: (id: string | number, decision: 'approve' | 'reject') => Promise<void>;
  openShift: (floatAmt: number) => Promise<void>;
  closeShift: (countedCash: number) => Promise<void>;
  // Work Orders (clothing/atelier)
  workOrders: WorkOrder[];
  workOrderStages: WorkOrderStage[];
  refreshWorkOrders: () => Promise<void>;
  transitionWorkOrder: (id: string, toStageCode: string, notes?: string, notifyCustomer?: boolean) => Promise<void>;
  // Auth & Backend Catalog Sync
  login: (slug: string, userLogin: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  syncBackendCatalogAndData: (overrideToken?: string, overrideSlug?: string, overrideUserId?: number) => Promise<void>;
  // Snackbar
  snackbar: SnackbarState;
  showSnackbar: (message: string, onUndo?: () => void) => void;
  hideSnackbar: () => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [apiBaseUrl, setApiBaseUrl] = useState(DEFAULT_API_BASE_URL);
  const [selectedTenant, setSelectedTenant] = useState<Tenant | null>(null);
  const [token, setToken] = useState('');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [activeStoreId, setActiveStoreId] = useState(1);
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [activeTerminalId, setActiveTerminalId] = useState<number | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<BackendCatalogConfig>(RETAIL_FALLBACK_CATALOG);
  const [isSyncing, setIsSyncing] = useState(false);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [workOrderStages, setWorkOrderStages] = useState<WorkOrderStage[]>([]);

  const [shiftOpen, setShiftOpen] = useState(true);
  const [openingFloat, setOpeningFloat] = useState(500);
  const [todaySales, setTodaySales] = useState(8450);
  const [cashInHand, setCashInHand] = useState(3120);
  const [products, setProducts] = useState<ProductItem[]>(INITIAL_PRODUCTS);
  const [cart, setCart] = useState<CartLine[]>([
    { productId: 1, name: 'Arabica Coffee 250g', price: 42, qty: 1 },
    { productId: 3, name: 'Sourdough Loaf', price: 18, qty: 2 },
  ]);
  const [parkedBills, setParkedBills] = useState<ParkedBill[]>([]);
  const [pastBills, setPastBills] = useState<PastBill[]>(INITIAL_PAST_BILLS);
  const [customers, setCustomers] = useState<CustomerCredit[]>(INITIAL_CUSTOMERS);
  const [tables, setTables] = useState<DiningTable[]>(INITIAL_TABLES);
  const [kdsOrders, setKdsOrders] = useState<KdsTicket[]>(INITIAL_KDS);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>(INITIAL_APPROVALS);
  const [snackbar, setSnackbar] = useState<SnackbarState>({ visible: false, message: '' });

  const hideSnackbar = useCallback(() => {
    setSnackbar({ visible: false, message: '' });
  }, []);

  const showSnackbar = useCallback((message: string, onUndo?: () => void) => {
    setSnackbar({ visible: true, message, onUndo });
  }, []);

  const setPreviewVertical = useCallback((v: SMEVertical) => {
    setCatalog(v === 'cafe' ? CAFE_FALLBACK_CATALOG : RETAIL_FALLBACK_CATALOG);
  }, []);

  // Pure consumer of tenant's live backend profile (`sme_retail` or `sme_cafe`)
  // via GET /api/navigation/user/:id?surface=mobile + operational APIs.
  const syncBackendCatalogAndData = useCallback(
    async (overrideToken?: string, overrideSlug?: string, overrideUserId?: number) => {
      const authToken = overrideToken ?? token;
      const slug = overrideSlug ?? selectedTenant?.slug;
      const uid = overrideUserId ?? user?.id;
      if (!authToken || !slug) return;

      setIsSyncing(true);
      let resolvedVertical: SMEVertical | string = catalog.businessVertical;

      try {
        // 1. Fetch tenant's live mobile navigation + metadata (profile_code, ui_config, sme_catalog)
        if (uid) {
          try {
            const navRes = await apiRequest<any>(`/api/navigation/user/${uid}?surface=mobile`, {
              baseUrl: apiBaseUrl,
              tenantSlug: slug,
              token: authToken,
            });
            const mods = Array.isArray(navRes) ? navRes : navRes?.data || navRes?.modules || [];
            const meta = navRes?.metadata || {};
            const ui = meta?.ui_config || {};
            const smeCat: SMECatalogEnvelope | undefined = meta?.sme_catalog;
            const profileCode: string = meta?.profile_code || ui?.profile_code || 'sme_retail';
            const flags: Record<string, boolean> = ui?.feature_flags || {};
            const vertical = inferVertical(profileCode, smeCat, flags);
            resolvedVertical = vertical;
            const roleCaps = inferRoleCapabilities(smeCat, ui, profileCode);

            const baseFallback = vertical === 'cafe' ? CAFE_FALLBACK_CATALOG : RETAIL_FALLBACK_CATALOG;
            const tokens = ui?.theme_tokens || {};

            setCatalog({
              loadedFromBackend: true,
              profileCode,
              businessVertical: vertical,
              themePreset: ui?.theme_preset || baseFallback.themePreset,
              currency: ui?.default_currency || baseFallback.currency,
              textDirection: ui?.text_direction === 'rtl' ? 'rtl' : 'ltr',
              featureFlags: { ...baseFallback.featureFlags, ...flags },
              labelOverrides: { ...baseFallback.labelOverrides, ...(ui?.label_overrides || {}) },
              roleCapabilities: roleCaps,
              smeCatalog: smeCat,
              navModules: mods,
              theme: {
                ...baseFallback.theme,
                primary: tokens['--brand-primary'] || baseFallback.theme.primary,
                navy: tokens['--sidebar-bg'] || baseFallback.theme.navy,
                accent: tokens['--brand-accent'] || baseFallback.theme.accent,
                canvas: tokens['--surface-tint'] || baseFallback.theme.canvas,
                surface: tokens['--color-surface'] || baseFallback.theme.surface,
                border: tokens['--color-border'] || baseFallback.theme.border,
                success: tokens['--color-success'] || baseFallback.theme.success,
                warning: tokens['--color-warning'] || baseFallback.theme.warning,
                danger: tokens['--color-danger'] || baseFallback.theme.danger,
                billPrinted: tokens['--color-bill-printed'] || baseFallback.theme.billPrinted,
                whatsapp: tokens['--color-whatsapp'] || baseFallback.theme.whatsapp,
              },
            });
          } catch {
            // Keep existing catalog if navigation call fails
          }
        }

        // 2. Fetch active store & default POS terminal
        let storeId = activeStoreId;
        try {
          const storesRes = await apiRequest<any>('/api/stores', {
            baseUrl: apiBaseUrl,
            tenantSlug: slug,
            token: authToken,
          });
          const list = Array.isArray(storesRes) ? storesRes : storesRes?.data || [];
          if (list.length > 0) {
            const mapped: StoreOption[] = list.map((st: any) => ({ id: Number(st.id), name: st.name || st.store_name || `Store ${st.id}`, code: st.code }));
            setStores(mapped);
            const exists = mapped.find((m) => m.id === storeId);
            if (!exists) {
              storeId = mapped[0].id;
              setActiveStoreId(storeId);
            }
          }
        } catch {}

        try {
          const termRes = await apiRequest<any>(`/api/pos/stores/${storeId}/terminals/active`, {
            baseUrl: apiBaseUrl,
            tenantSlug: slug,
            token: authToken,
          });
          const tList = Array.isArray(termRes) ? termRes : termRes?.data || [];
          if (tList[0]?.id) {
            setActiveTerminalId(Number(tList[0].id));
          }
        } catch {}

        // 3. Fetch store products (including out-of-stock so newly seeded SME items always appear)
        try {
          const prodRes = await apiRequest<any>(
            `/api/pos/stores/${storeId}/products?include_out_of_stock=true&page=1&limit=40`,
            {
              baseUrl: apiBaseUrl,
              tenantSlug: slug,
              token: authToken,
            }
          );
          const list = Array.isArray(prodRes) ? prodRes : prodRes?.data || [];
          if (list.length > 0) {
            setProducts(
              list.map((p: any) => {
                const qty = Number(p.quantity_available ?? p.quantity_on_hand ?? p.stock ?? 0);
                return {
                  id: Number(p.id || p.product_id),
                  name: p.name || p.product_name || 'Item',
                  category: p.category_name || 'All',
                  price: Number(p.price || p.unit_price || p.retail_price || 0),
                  stock: qty,
                  systemStock: qty,
                  countedStock: qty,
                };
              })
            );
            setCart([]);
          }
        } catch {}

        // 4. Fetch today's transactions & past bills
        try {
          const txRes = await apiRequest<any>(
            `/api/pos/stores/${storeId}/transactions?page=1&limit=20`,
            {
              baseUrl: apiBaseUrl,
              tenantSlug: slug,
              token: authToken,
            }
          );
          const list = Array.isArray(txRes) ? txRes : txRes?.data || [];
          const sum = list.reduce((acc: number, t: any) => acc + Number(t.total_amount || 0), 0);
          setTodaySales(sum);
          if (list.length > 0) {
            setPastBills(
              list.map((t: any) => ({
                id: String(t.id),
                number: t.transaction_number || `#${t.id}`,
                time: t.transaction_date ? String(t.transaction_date).slice(11, 16) : 'Today',
                method: t.payment_method || 'POS',
                total: Number(t.total_amount || 0),
                itemsCount: Number(t.items_count || 1),
                status: t.status === 'voided' ? 'voided' : 'paid',
              }))
            );
          } else {
            setPastBills([]);
          }
        } catch {}

        // 5. Fetch customers
        try {
          const custRes = await apiRequest<any>('/api/customers?page=1&limit=30', {
            baseUrl: apiBaseUrl,
            tenantSlug: slug,
            token: authToken,
          });
          const list = Array.isArray(custRes) ? custRes : custRes?.data || [];
          if (list.length > 0) {
            setCustomers(
              list.map((c: any) => {
                const bal = Number(c.balance_due ?? c.outstanding_balance ?? 0);
                return {
                  id: c.id,
                  name: c.name || c.customer_name || 'Customer',
                  phone: c.phone || c.mobile || '-',
                  balance: bal,
                  status: bal > 0 ? 'overdue' : 'paid',
                  note: bal > 0 ? 'Balance due' : 'All Paid',
                };
              })
            );
          }
        } catch {}

        // 6. Fetch pending approvals
        try {
          const appRes = await apiRequest<any>('/api/approvals?page=1&limit=20', {
            baseUrl: apiBaseUrl,
            tenantSlug: slug,
            token: authToken,
          });
          const list = Array.isArray(appRes) ? appRes : appRes?.data || [];
          setApprovals(
            list
              .filter((a: any) => !a.status || a.status === 'pending')
              .map((a: any) => ({
                id: a.id,
                title: a.action || a.domain || 'Approval Request',
                requestedBy: a.requester_name || `User #${a.requested_by || 1}`,
                reference: a.reference_code || `#${a.id}`,
              }))
          );
        } catch {}

        // 7. Cafe SME only: hydrate live restaurant tables & KDS orders
        if (resolvedVertical === 'cafe') {
          try {
            const tblRes = await apiRequest<any>(
                `/api/restaurant/tables?page=1&limit=20`,
                {
                  baseUrl: apiBaseUrl,
                  tenantSlug: slug,
                  token: authToken,
                }
              );
              const tList = Array.isArray(tblRes) ? tblRes : tblRes?.data || [];
              if (tList.length > 0) {
                setTables(
                  tList.map((t: any) => ({
                    id: Number(t.id),
                    name: t.name || t.table_number || `Table ${t.id}`,
                    seats: Number(t.capacity || t.seats || 4),
                    status: t.status === 'occupied' ? 'occupied' : t.status === 'bill_printed' ? 'printed' : 'free',
                    total: Number(t.current_total || 0),
                    minutes: Number(t.elapsed_minutes || 0),
                  }))
                );
              }
            } catch {}

          try {
            const kdsRes = await apiRequest<any>(
                `/api/kitchen/orders?page=1&limit=20`,
                {
                  baseUrl: apiBaseUrl,
                  tenantSlug: slug,
                  token: authToken,
                }
              );
              const kList = Array.isArray(kdsRes) ? kdsRes : kdsRes?.data || [];
              if (kList.length > 0) {
                setKdsOrders(
                  kList.map((o: any) => ({
                    id: String(o.order_number || o.id),
                    table: o.table_name || 'Takeaway',
                    minutes: Number(o.elapsed_minutes || 1),
                    status: o.status === 'ready' ? 'ready' : 'cooking',
                    items: Array.isArray(o.items)
                      ? o.items.map((it: any) => `${it.quantity || 1}x ${it.name || it.product_name || 'Item'}`)
                      : ['Order items'],
                  }))
                );
              }
            } catch {}
        }

        // 8. Work Orders (clothing/atelier/manufacturing profiles)
        const shouldLoadWorkOrders = (() => {
          const code = (catalog.profileCode || '').toLowerCase();
          return (
            catalog.roleCapabilities?.has_work_orders ||
            code.includes('clothing') || code.includes('atelier') || code.includes('garment')
          );
        })();
        // Ensure catalog is current: read from state explicitly to avoid stale closure
        const catalogSnapshot = catalog;
        if (shouldLoadWorkOrders || resolvedVertical === 'general') {
          try {
            const woRes = await apiRequest<any>(
                `/api/v1/work-orders?page=1&limit=50`,
                {
                  baseUrl: apiBaseUrl,
                  tenantSlug: slug,
                  token: authToken,
                }
              );
            const list = extractWorkOrdersList(woRes);
            setWorkOrders(list.map(mapWorkOrder));
          } catch {
            // keep existing work orders if endpoint unavailable for this profile
          }
          try {
            const stRes = await apiRequest<any>('/api/v1/work-order-stages', {
              baseUrl: apiBaseUrl,
              tenantSlug: slug,
              token: authToken,
            });
            const sList = extractWorkOrderStagesList(stRes);
            if (sList.length > 0) {
              setWorkOrderStages(sList);
            }
          } catch {}
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [apiBaseUrl, token, selectedTenant, user, activeStoreId, catalog.businessVertical, catalog.profileCode, catalog.roleCapabilities?.has_work_orders]
  );

  const refreshWorkOrders = useCallback(async () => {
    if (!token || !selectedTenant?.slug) return;
    try {
      const woRes = await apiRequest<any>(
                `/api/v1/work-orders?page=1&limit=50`,
                {
                  baseUrl: apiBaseUrl,
                  tenantSlug: selectedTenant.slug,
                  token,
                }
              );
            const list = extractWorkOrdersList(woRes);
            setWorkOrders(list.map(mapWorkOrder));
    } catch (e: any) {
      showSnackbar(e?.message || 'Could not load work orders');
    }
  }, [apiBaseUrl, token, selectedTenant, showSnackbar]);

  const transitionWorkOrder = useCallback(async (id: string, toStageCode: string, notes?: string, notifyCustomer?: boolean) => {
    if (!token || !selectedTenant?.slug || !id) return;
    try {
      await apiRequest(`/api/v1/work-orders/${encodeURIComponent(id)}/transition`, {
        method: 'POST',
        baseUrl: apiBaseUrl,
        tenantSlug: selectedTenant.slug,
        token,
        body: { to_stage_code: toStageCode, notes: notes || 'Updated from Nembus Lite', notify_customer: !!notifyCustomer },
      });
      showSnackbar(`Work order moved to ${toStageCode}`);
      await refreshWorkOrders();
    } catch (e: any) {
      showSnackbar(e?.message || 'Failed to transition work order');
      throw e;
    }
  }, [apiBaseUrl, token, selectedTenant, refreshWorkOrders, showSnackbar]);

  const switchStore = useCallback(async (storeId: number) => {
    setActiveStoreId(storeId);
    showSnackbar('Switched store');
    // Re-sync data for the new store
    if (token && selectedTenant?.slug) {
      try {
        const prodRes = await apiRequest<any>(
                `/api/pos/stores/${storeId}/products?include_out_of_stock=true&page=1&limit=40`,
                {
                  baseUrl: apiBaseUrl, tenantSlug: selectedTenant.slug, token,
                }
              );
            const list = Array.isArray(prodRes) ? prodRes : prodRes?.data || [];
            if (list.length > 0) {
              setProducts(
                list.map((p: any) => {
                  const qty = Number(p.quantity_available ?? p.quantity_on_hand ?? p.stock ?? 0);
                  return { id: Number(p.id || p.product_id), name: p.name || p.product_name || 'Item', category: p.category_name || 'All', price: Number(p.price || p.unit_price || p.retail_price || 0), stock: qty, systemStock: qty, countedStock: qty };
                })
              );
              setCart([]);
            } else {
              setProducts([]);
              setCart([]);
            }
      } catch {}
    }
  }, [apiBaseUrl, token, selectedTenant, showSnackbar]);

  const login = useCallback(
    async (slug: string, userLogin: string, password: string) => {
      const res = await apiRequest<any>('/api/auth/login', {
        method: 'POST',
        baseUrl: apiBaseUrl,
        tenantSlug: slug,
        body: { user_login: userLogin, password },
      });
      const payload = res?.data ?? res;
      const jwt =
        typeof payload === 'string'
          ? payload
          : payload?.token || payload?.access_token || '';
      const claims = jwt ? decodeJwtPayload(jwt) : null;
      const decodedUserId = Number(
        claims?.user_id ?? claims?.sub ?? payload?.user?.id ?? payload?.user_id ?? 1
      );
      const profile: UserProfile =
        typeof payload === 'object' && payload?.user
          ? payload.user
          : {
              id: Number.isFinite(decodedUserId) && decodedUserId > 0 ? decodedUserId : 1,
              username: claims?.username || userLogin,
            };
      setToken(jwt);
      setUser(profile);
      await AsyncStorage.setItem('nembus_lite_token', jwt);
      await AsyncStorage.setItem('nembus_lite_tenant', slug);
      await syncBackendCatalogAndData(jwt, slug, profile.id);
    },
    [apiBaseUrl, syncBackendCatalogAndData]
  );

  const logout = useCallback(async () => {
    setToken('');
    setUser(null);
    setActiveSessionId(null);
    await AsyncStorage.removeItem('nembus_lite_token');
  }, []);

  const addToCart = useCallback((p: ProductItem) => {
    setCart((prev) => {
      const ex = prev.find((c) => c.productId === p.id);
      if (ex) {
        return prev.map((c) => (c.productId === p.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { productId: p.id, name: p.name, price: p.price, qty: 1 }];
    });
  }, []);

  const stepCart = useCallback(
    (productId: number, delta: number) => {
      setCart((prev) => {
        const target = prev.find((c) => c.productId === productId);
        if (!target) return prev;
        const nextQty = target.qty + delta;
        if (nextQty <= 0) {
          showSnackbar(`Removed ${target.name}`, () => {
            setCart((curr) => [...curr, { ...target, qty: 1 }]);
          });
          return prev.filter((c) => c.productId !== productId);
        }
        return prev.map((c) => (c.productId === productId ? { ...c, qty: nextQty } : c));
      });
    },
    [showSnackbar]
  );

  const clearCart = useCallback(() => setCart([]), []);

  const parkCurrentBill = useCallback(() => {
    if (cart.length === 0) return;
    const total = cart.reduce((s, c) => s + c.price * c.qty, 0);
    const now = new Date();
    const parked: ParkedBill = {
      id: `hold-${Date.now()}`,
      createdAt: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      lines: [...cart],
      total,
    };
    setParkedBills((prev) => [parked, ...prev]);
    setCart([]);
    showSnackbar('Bill parked! Tap Held to resume');
  }, [cart, showSnackbar]);

  const resumeParkedBill = useCallback(
    (billId: string) => {
      const found = parkedBills.find((b) => b.id === billId);
      if (!found) return;
      setCart(found.lines);
      setParkedBills((prev) => prev.filter((b) => b.id !== billId));
      showSnackbar('Resumed parked bill');
    },
    [parkedBills, showSnackbar]
  );

  const voidPastBill = useCallback(
    (billId: string) => {
      setPastBills((prev) =>
        prev.map((b) => (b.id === billId ? { ...b, status: 'voided' } : b))
      );
      showSnackbar('Bill voided with Owner PIN');
    },
    [showSnackbar]
  );

  const completeSale = useCallback(
    async (method: string, total: number) => {
      const itemsCount = cart.reduce((s, c) => s + c.qty, 0);
      const now = new Date();
      let txNumber: string | undefined;

      if (token && selectedTenant?.slug && activeSessionId && activeTerminalId && user?.id) {
        try {
          const res = await apiRequest<any>('/api/pos/transactions', {
            method: 'POST',
            baseUrl: apiBaseUrl,
            tenantSlug: selectedTenant.slug,
            token,
            body: {
              store_id: activeStoreId,
              pos_terminal_id: activeTerminalId,
              cashier_session_id: activeSessionId,
              cashier_id: user.id,
              subtotal: total.toFixed(2),
              tax_amount: '0.00',
              discount_amount: '0.00',
              total_amount: total.toFixed(2),
              lines: cart.map((c) => ({
                product_id: c.productId,
                quantity: String(c.qty),
                unit_price: c.price.toFixed(2),
                line_total: (c.price * c.qty).toFixed(2),
              })),
            },
          });
          const created = res?.data || res;
          txNumber = created?.transaction_number;
        } catch {
          // Do not fabricate `#B-XXXX` paid bills; surface error for retry/offline-queue
          showSnackbar('Failed to record sale on backend; bill not saved');
          return;
        }
      } else {
        showSnackbar('Backend not configured; sale not recorded');
        return;
      }

      setTodaySales((s) => s + total);
      if (method === 'Cash') setCashInHand((c) => c + total);
      setPastBills((prev) => [
        {
          id: `bill-${Date.now()}`,
          number: txNumber ?? '',
          time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
          method,
          total,
          itemsCount,
          status: 'paid',
        },
        ...prev,
      ]);
      setCart([]);
      showSnackbar(`Bill ${txNumber ?? 'local'} paid (${catalog.currency} ${total.toFixed(2)}) via ${method}`);
    },
    [
      cart,
      token,
      selectedTenant,
      activeSessionId,
      activeTerminalId,
      user,
      apiBaseUrl,
      activeStoreId,
      catalog.currency,
      showSnackbar,
    ]
  );

  const addCustomer = useCallback(
    async (name: string, phone: string) => {
      const trimmedName = name.trim();
      const trimmedPhone = phone.trim() || '-';
      if (!trimmedName) return;

      let createdId: string | number = Date.now();
      if (token && selectedTenant?.slug) {
        try {
          const res = await apiRequest<any>('/api/customers', {
            method: 'POST',
            baseUrl: apiBaseUrl,
            tenantSlug: selectedTenant.slug,
            token,
            body: { name: trimmedName, phone: trimmedPhone },
          });
          const data = res?.data || res;
          if (data?.id) createdId = data.id;
        } catch {
          // Graceful local fallback
        }
      }
      setCustomers((prev) => [
        { id: createdId, name: trimmedName, phone: trimmedPhone, balance: 0, status: 'paid', note: 'All Paid' },
        ...prev,
      ]);
      showSnackbar(`Added customer "${trimmedName}"`);
    },
    [token, selectedTenant, apiBaseUrl, showSnackbar]
  );

  const decideApproval = useCallback(
    async (id: string | number, decision: 'approve' | 'reject') => {
      if (token && selectedTenant?.slug) {
        try {
          await apiRequest(`/api/approvals/${id}/${decision}`, {
            method: 'POST',
            baseUrl: apiBaseUrl,
            tenantSlug: selectedTenant.slug,
            token,
            body: { comment: decision === 'approve' ? 'Approved in Nembus Lite' : 'Rejected in Nembus Lite' },
          });
        } catch {
          // Graceful local fallback
        }
      }
      setApprovals((prev) => prev.filter((a) => a.id !== id));
      showSnackbar(decision === 'approve' ? 'Request Approved' : 'Request Rejected');
    },
    [token, selectedTenant, apiBaseUrl, showSnackbar]
  );

  const openShift = useCallback(
    async (floatAmt: number) => {
      if (token && selectedTenant?.slug && activeTerminalId && user?.id) {
        try {
          const res = await apiRequest<any>('/api/cashier-sessions', {
            method: 'POST',
            baseUrl: apiBaseUrl,
            tenantSlug: selectedTenant.slug,
            token,
            body: {
              cashier_id: user.id,
              pos_terminal_id: activeTerminalId,
              session_number: `SME-${Date.now()}`,
              opening_balance: floatAmt.toFixed(2),
            },
          });
          const data = res?.data || res;
          if (data?.id) setActiveSessionId(String(data.id));
        } catch {}
      }
      setOpeningFloat(floatAmt);
      setShiftOpen(true);
      showSnackbar(`Day started with ${catalog.currency} ${floatAmt.toFixed(2)}`);
    },
    [token, selectedTenant, activeTerminalId, user, apiBaseUrl, catalog.currency, showSnackbar]
  );

  const closeShift = useCallback(
    async (countedCash: number) => {
      if (token && selectedTenant?.slug && activeSessionId) {
        try {
          await apiRequest(`/api/cashier-sessions/${activeSessionId}/close`, {
            method: 'PUT',
            baseUrl: apiBaseUrl,
            tenantSlug: selectedTenant.slug,
            token,
            body: {
              closing_balance: countedCash.toFixed(2),
              expected_balance: (openingFloat + cashInHand).toFixed(2),
              variance: (countedCash - (openingFloat + cashInHand)).toFixed(2),
              closing_note: 'Closed from Nembus Lite',
            },
          });
          setActiveSessionId(null);
        } catch {}
      }
      setShiftOpen(false);
      showSnackbar(`Day closed • Counted ${catalog.currency} ${countedCash.toFixed(2)}`);
    },
    [token, selectedTenant, activeSessionId, apiBaseUrl, openingFloat, cashInHand, catalog.currency, showSnackbar]
  );

  return (
    <AppContext.Provider
      value={{
        apiBaseUrl,
        setApiBaseUrl,
        selectedTenant,
        setSelectedTenant,
        token,
        user,
        activeStoreId,
        stores,
        switchStore,
        catalog,
        setPreviewVertical,
        isSyncing,
        shiftOpen,
        openingFloat,
        todaySales,
        cashInHand,
        products,
        setProducts,
        cart,
        addToCart,
        stepCart,
        clearCart,
        parkedBills,
        parkCurrentBill,
        resumeParkedBill,
        pastBills,
        voidPastBill,
        completeSale,
        customers,
        setCustomers,
        addCustomer,
        tables,
        setTables,
        kdsOrders,
        setKdsOrders,
        approvals,
        setApprovals,
        decideApproval,
        openShift,
        closeShift,
        workOrders,
        workOrderStages,
        refreshWorkOrders,
        transitionWorkOrder,
        login,
        logout,
        syncBackendCatalogAndData,
        snackbar,
        showSnackbar,
        hideSnackbar,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
