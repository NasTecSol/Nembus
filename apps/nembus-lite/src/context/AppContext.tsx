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
  ProductItem,
  Tenant,
  UserProfile,
} from '../types';

const FALLBACK_CATALOG: BackendCatalogConfig = {
  loadedFromBackend: false,
  themePreset: 'nembus-lite-sme',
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
    table_service: true,
    mobile_kds: true,
    zatca: true,
    multi_branch: false,
    whatsapp_receipts: true,
    owner_pin_override: true,
  },
  labelOverrides: {},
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
  catalog: BackendCatalogConfig;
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
  completeSale: (method: string, total: number) => void;
  customers: CustomerCredit[];
  setCustomers: React.Dispatch<React.SetStateAction<CustomerCredit[]>>;
  tables: DiningTable[];
  setTables: React.Dispatch<React.SetStateAction<DiningTable[]>>;
  kdsOrders: KdsTicket[];
  setKdsOrders: React.Dispatch<React.SetStateAction<KdsTicket[]>>;
  approvals: ApprovalRequest[];
  setApprovals: React.Dispatch<React.SetStateAction<ApprovalRequest[]>>;
  openShift: (floatAmt: number) => Promise<void>;
  closeShift: (countedCash: number) => Promise<void>;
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
  const [catalog, setCatalog] = useState<BackendCatalogConfig>(FALLBACK_CATALOG);
  const [isSyncing, setIsSyncing] = useState(false);

  const [shiftOpen, setShiftOpen] = useState(true);
  const [openingFloat, setOpeningFloat] = useState(500);
  const [todaySales, setTodaySales] = useState(8450);
  const [cashInHand, setCashInHand] = useState(3120);
  const [products, setProducts] = useState<ProductItem[]>(INITIAL_PRODUCTS);
  const [cart, setCart] = useState<CartLine[]>([
    { productId: 1, name: 'Arabica Coffee 250g', price: 42, qty: 1 },
    { productId: 3, name: 'Sourdough Loaf', price: 18, qty: 2 },
  ]);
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

  // Pure consumer of backend SME Golden Catalog + live tenant operational data
  const syncBackendCatalogAndData = useCallback(
    async (overrideToken?: string, overrideSlug?: string, overrideUserId?: number) => {
      const authToken = overrideToken ?? token;
      const slug = overrideSlug ?? selectedTenant?.slug;
      const uid = overrideUserId ?? user?.id;
      if (!authToken || !slug) return;

      setIsSyncing(true);
      try {
        // 1. Fetch live `sme` Golden Catalog profile from backend
        try {
          const res = await apiRequest<any>('/api/onboarding/catalog/profiles/sme', {
            baseUrl: apiBaseUrl,
            tenantSlug: slug,
            token: authToken,
          });
          const detail = res?.data || res;
          const ui = detail?.ui_config;
          if (ui) {
            const tokens = ui.theme_tokens || {};
            setCatalog((prev) => ({
              ...prev,
              loadedFromBackend: true,
              releaseVersion: detail.release_version,
              themePreset: ui.theme_preset || prev.themePreset,
              currency: ui.default_currency || prev.currency,
              textDirection: ui.text_direction === 'rtl' ? 'rtl' : 'ltr',
              featureFlags: { ...prev.featureFlags, ...(ui.feature_flags || {}) },
              labelOverrides: { ...(ui.label_overrides || {}) },
              theme: {
                ...prev.theme,
                primary: tokens['--brand-primary'] || prev.theme.primary,
                navy: tokens['--sidebar-bg'] || prev.theme.navy,
                accent: tokens['--brand-accent'] || prev.theme.accent,
                canvas: tokens['--surface-tint'] || prev.theme.canvas,
                success: tokens['--color-success'] || prev.theme.success,
                warning: tokens['--color-warning'] || prev.theme.warning,
                danger: tokens['--color-danger'] || prev.theme.danger,
                billPrinted: tokens['--color-bill-printed'] || prev.theme.billPrinted,
                whatsapp: tokens['--color-whatsapp'] || prev.theme.whatsapp,
              },
            }));
          }
        } catch {
          // If tenant user doesn't have master-catalog endpoint permission, fall back to user nav
        }

        // 2. Fetch tenant's seeded navigation tree from backend
        if (uid) {
          try {
            const navRes = await apiRequest<any>(`/api/navigation/user/${uid}`, {
              baseUrl: apiBaseUrl,
              tenantSlug: slug,
              token: authToken,
            });
            const mods = Array.isArray(navRes) ? navRes : navRes?.data || navRes?.modules || [];
            if (mods.length > 0) {
              setCatalog((prev) => ({ ...prev, loadedFromBackend: true, navModules: mods }));
            }
          } catch {
            // Keep existing navModules
          }
        }

        // 3. Fetch active store, products, transactions, and customers
        let storeId = activeStoreId;
        try {
          const storesRes = await apiRequest<any>('/api/stores', {
            baseUrl: apiBaseUrl,
            tenantSlug: slug,
            token: authToken,
          });
          const list = Array.isArray(storesRes) ? storesRes : storesRes?.data || [];
          if (list[0]?.id) {
            storeId = list[0].id;
            setActiveStoreId(storeId);
          }
        } catch {}

        try {
          const prodRes = await apiRequest<any>(`/api/pos/stores/${storeId}/products`, {
            baseUrl: apiBaseUrl,
            tenantSlug: slug,
            token: authToken,
          });
          const list = Array.isArray(prodRes) ? prodRes : prodRes?.data || [];
          if (list.length > 0) {
            setProducts(
              list.slice(0, 30).map((p: any) => {
                const qty = Number(p.quantity_available ?? p.quantity_on_hand ?? p.stock ?? 10);
                return {
                  id: p.id || p.product_id,
                  name: p.name || p.product_name || 'Item',
                  category: p.category_name || 'All',
                  price: Number(p.price || p.unit_price || p.retail_price || 0),
                  stock: qty,
                  systemStock: qty,
                  countedStock: qty,
                };
              })
            );
          }
        } catch {}

        try {
          const txRes = await apiRequest<any>(`/api/pos/stores/${storeId}/transactions`, {
            baseUrl: apiBaseUrl,
            tenantSlug: slug,
            token: authToken,
          });
          const list = Array.isArray(txRes) ? txRes : txRes?.data || [];
          if (list.length > 0) {
            const sum = list.reduce((acc: number, t: any) => acc + Number(t.total_amount || 0), 0);
            setTodaySales(sum);
          }
        } catch {}

        try {
          const custRes = await apiRequest<any>('/api/customers', {
            baseUrl: apiBaseUrl,
            tenantSlug: slug,
            token: authToken,
          });
          const list = Array.isArray(custRes) ? custRes : custRes?.data || [];
          if (list.length > 0) {
            setCustomers(
              list.slice(0, 20).map((c: any) => {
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
      } finally {
        setIsSyncing(false);
      }
    },
    [apiBaseUrl, token, selectedTenant, user, activeStoreId]
  );

  const login = useCallback(
    async (slug: string, userLogin: string, password: string) => {
      const res = await apiRequest<any>('/api/auth/login', {
        method: 'POST',
        baseUrl: apiBaseUrl,
        tenantSlug: slug,
        body: { user_login: userLogin, password },
      });
      const payload = res?.data || res;
      const jwt = payload?.token || payload?.access_token || '';
      const profile: UserProfile = payload?.user || {
        id: payload?.user_id || 1,
        username: userLogin,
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

  const completeSale = useCallback(
    (method: string, total: number) => {
      setTodaySales((s) => s + total);
      if (method === 'Cash') setCashInHand((c) => c + total);
      setCart([]);
      showSnackbar(`Bill paid (${catalog.currency} ${total.toFixed(2)}) via ${method}`);
    },
    [catalog.currency, showSnackbar]
  );

  const openShift = useCallback(
    async (floatAmt: number) => {
      setOpeningFloat(floatAmt);
      setShiftOpen(true);
      showSnackbar(`Day started with ${catalog.currency} ${floatAmt.toFixed(2)}`);
    },
    [catalog.currency, showSnackbar]
  );

  const closeShift = useCallback(
    async (countedCash: number) => {
      setShiftOpen(false);
      showSnackbar(`Day closed • Counted ${catalog.currency} ${countedCash.toFixed(2)}`);
    },
    [catalog.currency, showSnackbar]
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
        catalog,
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
        completeSale,
        customers,
        setCustomers,
        tables,
        setTables,
        kdsOrders,
        setKdsOrders,
        approvals,
        setApprovals,
        openShift,
        closeShift,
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
