import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, forkJoin, of } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';
import { CurrencyService } from './currency.service';
import { UiProfileService } from './ui-profile.service';

/** Standard backend envelope: { statusCode, message, data }. */
interface ApiEnvelope<T> {
  statusCode: number;
  message: string;
  data: T;
}

export interface StoreSummary {
  id: number;
  name: string;
  code: string;
  store_type: string;
  is_active: boolean;
  is_pos_enabled: boolean;
  is_warehouse: boolean;
  timezone?: string | null;
}

export interface InvoiceStats {
  total_invoices: number;
  draft_count: number;
  sent_count: number;
  overdue_count: number;
  paid_count: number;
  total_billed: number;
  total_paid: number;
  total_outstanding: number;
}

export interface InvoiceSummary {
  id: string;
  invoice_number: string;
  store_id: number | null;
  customer_name: string | null;
  invoice_status: string;
  invoice_type: string;
  invoice_date: string | null;
  total_amount: number | string | null;
  paid_amount?: number | string | null;
  balance_due?: number | string | null;
  currency_code?: string | null;
}

export interface InvoiceLineItem {
  product_id: number | null;
  product_sku: string | null;
  description: string;
  quantity: number | string | null;
  unit_price: number | string | null;
  line_total: number | string | null;
}

export interface OrderSummary {
  id: string;
  order_number: string;
  store_id: number | null;
  customer_name: string | null;
  order_status: string;
  payment_status: string;
  sales_channel: string | null;
  order_date: string | null;
  total_amount: number | string | null;
}

export interface StockCatalogItem {
  product_id: number;
  sku: string;
  name: string;
  category_name: string | null;
  base_uom_code: string | null;
  base_uom_name: string | null;
  available_stock: number | string | null;
  is_low_stock: boolean;
  is_active?: boolean;
}

export interface StockCatalogPage {
  total_count: number;
  total_pages: number;
  page: number;
  limit: number;
  data: StockCatalogItem[];
}

export interface StockMovementItem {
  id: string;
  movement_type: string;
  reference_type: string | null;
  product_id: number;
  quantity: number | string | null;
  movement_date: string | null;
  status: string | null;
}

export interface CashierSessionItem {
  id: string;
  cashier_id: number;
  session_number: string;
  opening_time: string | null;
  closing_time: string | null;
  opening_balance: number | string | null;
  closing_balance: number | string | null;
  expected_balance: number | string | null;
  variance: number | string | null;
  status: string | null;
  cashier_code: string | null;
  cashier_name: string | null;
  terminal_name?: string | null;
  store_id?: number;
  store_name?: string;
}

export interface ZatcaStatus {
  enabled: boolean | null;
  enabled_source?: string;
  environment_source?: string;
  organization_id?: number;
  vat_id?: string;
}

export interface ZatcaDocumentSummary {
  id?: string;
  document_type?: string;
  status?: string | null;
  invoice_number?: string | null;
  created_at?: string | null;
}

export interface ZatcaDocumentPage {
  documents: ZatcaDocumentSummary[];
  total: number;
}

export interface UserSummary {
  id: number;
  username: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  is_active: boolean;
  roles?: Array<{ id: number; code: string; name: string }>;
}

export interface RoleSummary {
  id: number;
  name: string;
  code: string;
  is_active: boolean;
  is_system_role?: boolean;
}

export interface OrganizationSummary {
  id: number;
  name: string;
  code: string;
  currency_code: string | null;
  tax_id: string | null;
  is_active: boolean;
}

export interface TopProductRow {
  key: string;
  label: string;
  quantity: number;
  revenue: number;
}

export interface DailySalesPoint {
  date: string;
  total: number;
  invoiceCount: number;
}

export interface BranchSalesRow {
  storeId: number;
  storeName: string;
  total: number;
  invoiceCount: number;
}

export interface HomeSnapshot {
  todayIso: string;
  rangeFromIso: string;
  stores: StoreSummary[];
  todaySales: number;
  todayInvoiceCount: number;
  todayClosedSessions: number;
  todayClosingsTotal: number;
  openSessions: number;
  lowStockItems: StockCatalogItem[];
  lowStockTotal: number;
  lowStockThreshold: number;
  topProducts: TopProductRow[];
  dailySales: DailySalesPoint[];
  branchSales: BranchSalesRow[];
  ordersTotal: number;
  ordersOpen: number;
  ordersValue: number;
}

export interface AdminSnapshot {
  organization: OrganizationSummary | null;
  stores: StoreSummary[];
  users: UserSummary[];
  roles: RoleSummary[];
  zatcaStatus: ZatcaStatus | null;
  zatcaDocumentsTotal: number;
  zatcaDocuments: ZatcaDocumentSummary[];
  invoiceStats: InvoiceStats;
  ordersTotal: number;
  ordersOpen: number;
  ordersValue: number;
  lowStockTotal: number;
  openSessions: number;
  totalSessions: number;
  customersTotal: number;
  customersActive: number;
}

export interface StoreSnapshot {
  storeId: number;
  dateIso: string;
  invoiceStats: InvoiceStats;
  invoices: InvoiceSummary[];
  openSessions: CashierSessionItem[];
  todayClosedSessions: CashierSessionItem[];
  todayClosingsTotal: number;
  orders: OrderSummary[];
  ordersValue: number;
  lowStockItems: StockCatalogItem[];
  lowStockTotal: number;
  trackedStockTotal: number;
}

export interface SalesAnalyticsSnapshot {
  fromIso: string;
  toIso: string;
  storeId: number | null;
  stats: InvoiceStats;
  dailySales: DailySalesPoint[];
  invoiceCount: number;
  ordersTotal: number;
  ordersValue: number;
  ordersOpen: number;
  statusBreakdown: Array<{ label: string; count: number }>;
  channelBreakdown: Array<{ label: string; count: number; value: number }>;
  topProducts: TopProductRow[];
  currencyCode: string;
}

export interface InventoryAnalyticsSnapshot {
  storeId: number | null;
  lowStockThreshold: number;
  trackedProducts: number;
  totalAvailableUnits: number;
  lowStockCount: number;
  outOfStockCount: number;
  lowStockItems: StockCatalogItem[];
  stockLevels: StockCatalogItem[];
  movementTotal: number;
  movementsByType: Array<{ type: string; count: number; quantity: number }>;
  recentMovements: StockMovementItem[];
}

const DEFAULT_LOW_STOCK_THRESHOLD = 20;
const MAX_INVOICE_PAGES = 5;
const MAX_LINES_INVOICES = 12;

function toNumber(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (rec['Valid'] === false) {
      return 0;
    }
    const intPart = rec['Int'];
    const expPart = rec['Exp'];
    if (typeof intPart === 'number' && typeof expPart === 'number') {
      return intPart * Math.pow(10, expPart);
    }
  }
  return 0;
}

function isoDay(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  return value.slice(0, 10);
}

function formatLocalIso(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDaysIso(iso: string, delta: number): string {
  const base = new Date(`${iso}T00:00:00`);
  base.setDate(base.getDate() + delta);
  return formatLocalIso(base);
}

function eachDayIso(fromIso: string, toIso: string): string[] {
  const days: string[] = [];
  if (!fromIso || !toIso || fromIso > toIso) {
    return days;
  }
  let cursor = fromIso;
  let guard = 0;
  while (cursor <= toIso && guard < 400) {
    days.push(cursor);
    cursor = addDaysIso(cursor, 1);
    guard += 1;
  }
  return days;
}

function normalizeInvoiceStats(raw: Partial<Record<keyof InvoiceStats, unknown>> | null | undefined): InvoiceStats {
  const src = raw ?? {};
  return {
    total_invoices: toNumber(src.total_invoices),
    draft_count: toNumber(src.draft_count),
    sent_count: toNumber(src.sent_count),
    overdue_count: toNumber(src.overdue_count),
    paid_count: toNumber(src.paid_count),
    total_billed: toNumber(src.total_billed),
    total_paid: toNumber(src.total_paid),
    total_outstanding: toNumber(src.total_outstanding),
  };
}

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly baseUrl = environment.baseUrl;
  private readonly uiProfile = inject(UiProfileService);

  constructor(
    private readonly http: HttpClient,
    private readonly auth: AuthService,
    private readonly currency: CurrencyService
  ) {}

  todayIso(): string {
    return formatLocalIso(new Date());
  }

  daysAgoIso(days: number): string {
    return addDaysIso(this.todayIso(), -days);
  }

  // ---------------------------------------------------------------------------
  // Raw API accessors (real backend endpoints, errors propagate to the caller)
  // ---------------------------------------------------------------------------

  getStores(): Observable<StoreSummary[]> {
    const params = new HttpParams().set('limit', '100');
    return this.http
      .get<ApiEnvelope<StoreSummary[]>>(`${this.baseUrl}/api/stores`, { params })
      .pipe(map((res) => res?.data ?? []));
  }

  private fetchInvoiceStats(query: {
    fromDate?: string;
    toDate?: string;
    storeId?: number | null;
  }): Observable<InvoiceStats> {
    let params = new HttpParams().set('organization_id', String(this.auth.getOrganizationId()));
    if (query.storeId) {
      params = params.set('store_id', String(query.storeId));
    }
    if (query.fromDate) {
      params = params.set('from_date', query.fromDate);
    }
    if (query.toDate) {
      params = params.set('to_date', query.toDate);
    }
    return this.http
      .get<ApiEnvelope<Partial<Record<keyof InvoiceStats, unknown>>>>(
        `${this.baseUrl}/api/invoices/stats`,
        { params }
      )
      .pipe(map((res) => normalizeInvoiceStats(res?.data)));
  }

  private fetchInvoices(query: {
    fromDate?: string;
    toDate?: string;
    storeId?: number | null;
    page?: number;
    limit?: number;
  }): Observable<{ data: InvoiceSummary[]; total_count: number; total_pages: number }> {
    let params = new HttpParams()
      .set('organization_id', String(this.auth.getOrganizationId()))
      .set('page', String(query.page ?? 1))
      .set('limit', String(query.limit ?? 100));
    if (query.storeId) {
      params = params.set('store_id', String(query.storeId));
    }
    if (query.fromDate) {
      params = params.set('from_date', query.fromDate);
    }
    if (query.toDate) {
      params = params.set('to_date', query.toDate);
    }
    return this.http
      .get<ApiEnvelope<{ data?: InvoiceSummary[]; total_count?: number; total_pages?: number }>>(
        `${this.baseUrl}/api/invoices`,
        { params }
      )
      .pipe(
        map((res) => {
          const payload = res?.data;
          return {
            data: payload?.data ?? [],
            total_count: payload?.total_count ?? 0,
            total_pages: payload?.total_pages ?? 0,
          };
        })
      );
  }

  /** Fetches up to MAX_INVOICE_PAGES pages (100 rows each) for the filtered range. */
  private fetchAllInvoices(query: {
    fromDate?: string;
    toDate?: string;
    storeId?: number | null;
  }): Observable<InvoiceSummary[]> {
    return this.fetchInvoices({ ...query, page: 1, limit: 100 }).pipe(
      switchMap((first) => {
        const pages = Math.min(first.total_pages || 1, MAX_INVOICE_PAGES);
        if (pages <= 1) {
          return of(first.data);
        }
        const rest$ = Array.from({ length: pages - 1 }, (_, idx) =>
          this.fetchInvoices({ ...query, page: idx + 2, limit: 100 })
        );
        return forkJoin(rest$).pipe(
          map((restPages) => [
            ...first.data,
            ...restPages.reduce<InvoiceSummary[]>((acc, p) => acc.concat(p.data), []),
          ])
        );
      })
    );
  }

  private fetchInvoiceLines(invoiceId: string): Observable<InvoiceLineItem[]> {
    return this.http
      .get<ApiEnvelope<InvoiceLineItem[]>>(
        `${this.baseUrl}/api/invoices/${encodeURIComponent(invoiceId)}/lines`
      )
      .pipe(map((res) => res?.data ?? []));
  }

  private fetchOrders(): Observable<OrderSummary[]> {
    const params = new HttpParams().set('organization_id', String(this.auth.getOrganizationId()));
    return this.http
      .get<ApiEnvelope<OrderSummary[] | null>>(`${this.baseUrl}/api/orders`, { params })
      .pipe(map((res) => res?.data ?? []));
  }

  private fetchStockCatalog(query: {
    stockStatus: 'low' | 'non_low' | 'all';
    storeId?: number | null;
    limit?: number;
    lowStockThreshold?: number;
  }): Observable<StockCatalogPage> {
    let params = new HttpParams()
      .set('organization_id', String(this.auth.getOrganizationId()))
      .set('stock_status', query.stockStatus)
      .set('limit', String(query.limit ?? 100))
      .set('low_stock_threshold', String(query.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD));
    if (query.storeId) {
      params = params.set('store_id', String(query.storeId));
    }
    return this.http
      .get<ApiEnvelope<StockCatalogPage>>(`${this.baseUrl}/api/products/master-catalog/stock`, { params })
      .pipe(
        map((res) => {
          const payload = res?.data;
          return {
            total_count: payload?.total_count ?? 0,
            total_pages: payload?.total_pages ?? 0,
            page: payload?.page ?? 1,
            limit: payload?.limit ?? query.limit ?? 100,
            data: payload?.data ?? [],
          };
        })
      );
  }

  private fetchStockMovements(): Observable<{ data: StockMovementItem[]; total_count: number }> {
    const params = new HttpParams().set('page', '1').set('limit', '100');
    return this.http
      .get<ApiEnvelope<{ data?: StockMovementItem[]; total_count?: number }>>(
        `${this.baseUrl}/api/stock-movements`,
        { params }
      )
      .pipe(
        map((res) => ({
          data: res?.data?.data ?? [],
          total_count: res?.data?.total_count ?? 0,
        }))
      );
  }

  private fetchStoreSessions(storeId: number): Observable<CashierSessionItem[]> {
    return this.http
      .get<ApiEnvelope<CashierSessionItem[]>>(
        `${this.baseUrl}/api/cashier-sessions/store/${storeId}`
      )
      .pipe(map((res) => res?.data ?? []));
  }

  private fetchAllStoreSessions(stores: StoreSummary[]): Observable<CashierSessionItem[]> {
    if (!stores.length) {
      return of<CashierSessionItem[]>([]);
    }
    const calls = stores.map((store) =>
      this.fetchStoreSessions(store.id).pipe(
        map((sessions) =>
          sessions.map((session) => ({
            ...session,
            store_id: store.id,
            store_name: store.name,
          }))
        )
      )
    );
    return forkJoin(calls).pipe(
      map((grouped) => grouped.reduce<CashierSessionItem[]>((acc, rows) => acc.concat(rows), []))
    );
  }

  private fetchZatcaStatus(): Observable<ZatcaStatus> {
    if (!this.uiProfile.isIntegrationEnabled('zatca')) {
      return of(null as unknown as ZatcaStatus);
    }
    return this.http
      .get<ApiEnvelope<ZatcaStatus>>(`${this.baseUrl}/api/zatca/status`)
      .pipe(map((res) => res?.data));
  }

  private fetchZatcaDocuments(): Observable<ZatcaDocumentPage> {
    if (!this.uiProfile.isIntegrationEnabled('zatca')) {
      return of({ documents: [], total: 0 });
    }
    const params = new HttpParams().set('page', '1').set('limit', '10');
    return this.http
      .get<ApiEnvelope<ZatcaDocumentPage>>(`${this.baseUrl}/api/zatca/documents`, { params })
      .pipe(
        map((res) => ({
          documents: res?.data?.documents ?? [],
          total: res?.data?.total ?? 0,
        }))
      );
  }

  private fetchUsers(): Observable<UserSummary[]> {
    const params = new HttpParams().set('limit', '100');
    return this.http
      .get<ApiEnvelope<UserSummary[]>>(`${this.baseUrl}/api/users/details`, { params })
      .pipe(map((res) => res?.data ?? []));
  }

  private fetchRoles(): Observable<RoleSummary[]> {
    return this.http
      .get<ApiEnvelope<RoleSummary[]>>(`${this.baseUrl}/api/roles`)
      .pipe(map((res) => res?.data ?? []));
  }

  private fetchOrganizations(): Observable<OrganizationSummary[]> {
    const params = new HttpParams().set('limit', '100');
    return this.http
      .get<ApiEnvelope<OrganizationSummary[]>>(`${this.baseUrl}/api/organizations`, { params })
      .pipe(map((res) => res?.data ?? []));
  }

  private fetchActiveCustomers(): Observable<Array<{ id: string; is_active?: boolean }>> {
    const params = new HttpParams().set('organization_id', String(this.auth.getOrganizationId()));
    return this.http
      .get<ApiEnvelope<Array<{ id: string; is_active?: boolean }>>>(
        `${this.baseUrl}/api/customers/active`,
        { params }
      )
      .pipe(map((res) => res?.data ?? []));
  }

  // ---------------------------------------------------------------------------
  // Aggregations
  // ---------------------------------------------------------------------------

  getHomeSnapshot(): Observable<HomeSnapshot> {
    const todayIso = this.todayIso();
    const rangeFromIso = addDaysIso(todayIso, -29);
    const threshold = DEFAULT_LOW_STOCK_THRESHOLD;

    return forkJoin({
      stores: this.getStores(),
      todayStats: this.fetchInvoiceStats({ fromDate: todayIso, toDate: todayIso }),
      invoices: this.fetchAllInvoices({ fromDate: rangeFromIso, toDate: todayIso }),
      lowStock: this.fetchStockCatalog({ stockStatus: 'low', limit: 10, lowStockThreshold: threshold }),
      orders: this.fetchOrders(),
    }).pipe(
      switchMap((base) => {
        const sessions$ = this.fetchAllStoreSessions(base.stores);
        const recentInvoiceIds = base.invoices.slice(0, MAX_LINES_INVOICES).map((inv) => inv.id);
        const lines$ = recentInvoiceIds.length
          ? forkJoin(recentInvoiceIds.map((id) => this.fetchInvoiceLines(id)))
          : of<InvoiceLineItem[][]>([]);
        return forkJoin({ sessions: sessions$, lines: lines$ }).pipe(
          map(({ sessions, lines }) => {
            const invoiceStoreNames = new Map<number, string>();
            base.stores.forEach((s) => invoiceStoreNames.set(s.id, s.name));
            const todaySessionsClosed = sessions.filter(
              (s) =>
                (s.status ?? '').toLowerCase() === 'closed' &&
                isoDay(s.closing_time) === todayIso
            );
            const openSessions = sessions.filter((s) => (s.status ?? '').toLowerCase() === 'open');

            const dailyMap = new Map<string, DailySalesPoint>();
            eachDayIso(addDaysIso(todayIso, -6), todayIso).forEach((day) =>
              dailyMap.set(day, { date: day, total: 0, invoiceCount: 0 })
            );
            const branchMap = new Map<number, BranchSalesRow>();
            base.invoices.forEach((inv) => {
              const day = isoDay(inv.invoice_date);
              const point = dailyMap.get(day);
              const amount = toNumber(inv.total_amount);
              if (point) {
                point.total += amount;
                point.invoiceCount += 1;
              }
              const storeId = inv.store_id ?? 0;
              const existing = branchMap.get(storeId);
              branchMap.set(storeId, {
                storeId,
                storeName: invoiceStoreNames.get(storeId) ?? (storeId ? `Store #${storeId}` : 'Unassigned'),
                total: (existing?.total ?? 0) + amount,
                invoiceCount: (existing?.invoiceCount ?? 0) + 1,
              });
            });

            const flatLines = lines.reduce<InvoiceLineItem[]>((acc, invLines) => acc.concat(invLines), []);
            const productMap = new Map<string, TopProductRow>();
            flatLines.forEach((line) => {
              const key = line.product_sku || (line.product_id ? `#${line.product_id}` : line.description);
              const label = line.product_sku ? `${line.product_sku} · ${line.description}` : line.description;
              const existing = productMap.get(key);
              productMap.set(key, {
                key,
                label,
                quantity: (existing?.quantity ?? 0) + toNumber(line.quantity),
                revenue: (existing?.revenue ?? 0) + toNumber(line.line_total),
              });
            });
            const topProducts = Array.from(productMap.values())
              .sort((a, b) => b.revenue - a.revenue)
              .slice(0, 5);

            const openOrders = base.orders.filter((o) => {
              const status = (o.order_status ?? '').toLowerCase();
              return status !== 'cancelled' && status !== 'delivered' && status !== 'completed';
            });

            return {
              todayIso,
              rangeFromIso,
              stores: base.stores,
              todaySales: base.todayStats.total_billed,
              todayInvoiceCount: base.todayStats.total_invoices,
              todayClosedSessions: todaySessionsClosed.length,
              todayClosingsTotal: todaySessionsClosed.reduce(
                (sum, s) => sum + toNumber(s.closing_balance ?? s.expected_balance),
                0
              ),
              openSessions: openSessions.length,
              lowStockItems: base.lowStock.data.slice(0, 6),
              lowStockTotal: base.lowStock.total_count,
              lowStockThreshold: threshold,
              topProducts,
              dailySales: Array.from(dailyMap.values()),
              branchSales: Array.from(branchMap.values()).sort((a, b) => b.total - a.total),
              ordersTotal: base.orders.length,
              ordersOpen: openOrders.length,
              ordersValue: base.orders.reduce((sum, o) => sum + toNumber(o.total_amount), 0),
            } satisfies HomeSnapshot;
          })
        );
      })
    );
  }

  getAdminSnapshot(): Observable<AdminSnapshot> {
    return forkJoin({
      organizations: this.fetchOrganizations(),
      stores: this.getStores(),
      users: this.fetchUsers(),
      roles: this.fetchRoles(),
      zatcaStatus: this.fetchZatcaStatus(),
      zatcaDocuments: this.fetchZatcaDocuments(),
      invoiceStats: this.fetchInvoiceStats({}),
      orders: this.fetchOrders(),
      lowStock: this.fetchStockCatalog({ stockStatus: 'low', limit: 1 }),
      customers: this.fetchActiveCustomers(),
    }).pipe(
      switchMap((base) =>
        this.fetchAllStoreSessions(base.stores).pipe(
          map((sessions) => {
            const openOrders = base.orders.filter((o) => {
              const status = (o.order_status ?? '').toLowerCase();
              return status !== 'cancelled' && status !== 'delivered' && status !== 'completed';
            });
            return {
              organization: base.organizations[0] ?? null,
              stores: base.stores,
              users: base.users,
              roles: base.roles,
              zatcaStatus: base.zatcaStatus ?? null,
              zatcaDocumentsTotal: base.zatcaDocuments.total,
              zatcaDocuments: base.zatcaDocuments.documents,
              invoiceStats: base.invoiceStats,
              ordersTotal: base.orders.length,
              ordersOpen: openOrders.length,
              ordersValue: base.orders.reduce((sum, o) => sum + toNumber(o.total_amount), 0),
              lowStockTotal: base.lowStock.total_count,
              openSessions: sessions.filter((s) => (s.status ?? '').toLowerCase() === 'open').length,
              totalSessions: sessions.length,
              customersTotal: base.customers.length,
              customersActive: base.customers.filter((c) => c.is_active !== false).length,
            } satisfies AdminSnapshot;
          })
        )
      )
    );
  }

  getStoreSnapshot(storeId: number, dateIso: string): Observable<StoreSnapshot> {
    const threshold = DEFAULT_LOW_STOCK_THRESHOLD;
    return forkJoin({
      invoiceStats: this.fetchInvoiceStats({ storeId, fromDate: dateIso, toDate: dateIso }),
      invoices: this.fetchInvoices({ storeId, fromDate: dateIso, toDate: dateIso, page: 1, limit: 100 }),
      sessions: this.fetchStoreSessions(storeId),
      orders: this.fetchOrders(),
      lowStock: this.fetchStockCatalog({ stockStatus: 'low', storeId, limit: 10, lowStockThreshold: threshold }),
      tracked: this.fetchStockCatalog({ stockStatus: 'all', storeId, limit: 1, lowStockThreshold: threshold }),
    }).pipe(
      map((base) => {
        const storeOrders = base.orders.filter((o) => o.store_id === storeId);
        const openSessions = base.sessions.filter((s) => (s.status ?? '').toLowerCase() === 'open');
        const todayClosed = base.sessions.filter(
          (s) => (s.status ?? '').toLowerCase() === 'closed' && isoDay(s.closing_time) === dateIso
        );
        return {
          storeId,
          dateIso,
          invoiceStats: base.invoiceStats,
          invoices: base.invoices.data,
          openSessions,
          todayClosedSessions: todayClosed,
          todayClosingsTotal: todayClosed.reduce(
            (sum, s) => sum + toNumber(s.closing_balance ?? s.expected_balance),
            0
          ),
          orders: storeOrders,
          ordersValue: storeOrders.reduce((sum, o) => sum + toNumber(o.total_amount), 0),
          lowStockItems: base.lowStock.data,
          lowStockTotal: base.lowStock.total_count,
          trackedStockTotal: base.tracked.total_count,
        } satisfies StoreSnapshot;
      })
    );
  }

  getSalesAnalytics(fromIso: string, toIso: string, storeId: number | null): Observable<SalesAnalyticsSnapshot> {
    return forkJoin({
      stats: this.fetchInvoiceStats({ storeId, fromDate: fromIso, toDate: toIso }),
      invoices: this.fetchAllInvoices({ storeId, fromDate: fromIso, toDate: toIso }),
      orders: this.fetchOrders(),
    }).pipe(
      switchMap((base) => {
        const topInvoiceIds = [...base.invoices]
          .sort((a, b) => toNumber(b.total_amount) - toNumber(a.total_amount))
          .slice(0, MAX_LINES_INVOICES)
          .map((inv) => inv.id);
        const lines$ = topInvoiceIds.length
          ? forkJoin(topInvoiceIds.map((id) => this.fetchInvoiceLines(id)))
          : of<InvoiceLineItem[][]>([]);
        return lines$.pipe(
          map((lines) => {
            const days = eachDayIso(fromIso, toIso);
            const dailyMap = new Map<string, DailySalesPoint>();
            days.forEach((day) => dailyMap.set(day, { date: day, total: 0, invoiceCount: 0 }));
            const statusMap = new Map<string, number>();
            base.invoices.forEach((inv) => {
              const day = isoDay(inv.invoice_date);
              const point = dailyMap.get(day);
              const amount = toNumber(inv.total_amount);
              if (point) {
                point.total += amount;
                point.invoiceCount += 1;
              }
              const status = inv.invoice_status || 'unknown';
              statusMap.set(status, (statusMap.get(status) ?? 0) + 1);
            });

            const scopedOrders = base.orders.filter((o) => {
              if (storeId && o.store_id !== storeId) {
                return false;
              }
              const day = isoDay(o.order_date);
              return !day || (day >= fromIso && day <= toIso);
            });
            const channelMap = new Map<string, { label: string; count: number; value: number }>();
            scopedOrders.forEach((o) => {
              const label = o.sales_channel || 'unspecified';
              const existing = channelMap.get(label);
              channelMap.set(label, {
                label,
                count: (existing?.count ?? 0) + 1,
                value: (existing?.value ?? 0) + toNumber(o.total_amount),
              });
            });
            const openOrders = scopedOrders.filter((o) => {
              const status = (o.order_status ?? '').toLowerCase();
              return status !== 'cancelled' && status !== 'delivered' && status !== 'completed';
            });

            const flatLines = lines.reduce<InvoiceLineItem[]>((acc, invLines) => acc.concat(invLines), []);
            const productMap = new Map<string, TopProductRow>();
            flatLines.forEach((line) => {
              const key = line.product_sku || (line.product_id ? `#${line.product_id}` : line.description);
              const label = line.product_sku ? `${line.product_sku} · ${line.description}` : line.description;
              const existing = productMap.get(key);
              productMap.set(key, {
                key,
                label,
                quantity: (existing?.quantity ?? 0) + toNumber(line.quantity),
                revenue: (existing?.revenue ?? 0) + toNumber(line.line_total),
              });
            });

            return {
              fromIso,
              toIso,
              storeId,
              stats: base.stats,
              dailySales: Array.from(dailyMap.values()),
              invoiceCount: base.invoices.length,
              ordersTotal: scopedOrders.length,
              ordersValue: scopedOrders.reduce((sum, o) => sum + toNumber(o.total_amount), 0),
              ordersOpen: openOrders.length,
              statusBreakdown: Array.from(statusMap.entries())
                .map(([label, count]) => ({ label, count }))
                .sort((a, b) => b.count - a.count),
              channelBreakdown: Array.from(channelMap.values()).sort((a, b) => b.value - a.value),
              topProducts: Array.from(productMap.values())
                .sort((a, b) => b.revenue - a.revenue)
                .slice(0, 8),
              currencyCode: this.currency.code,
            } satisfies SalesAnalyticsSnapshot;
          })
        );
      })
    );
  }

  getInventoryAnalytics(storeId: number | null): Observable<InventoryAnalyticsSnapshot> {
    const threshold = DEFAULT_LOW_STOCK_THRESHOLD;
    return forkJoin({
      all: this.fetchStockCatalog({ stockStatus: 'all', storeId, limit: 500, lowStockThreshold: threshold }),
      low: this.fetchStockCatalog({ stockStatus: 'low', storeId, limit: 50, lowStockThreshold: threshold }),
      movements: this.fetchStockMovements(),
    }).pipe(
      map((base) => {
        const levels = base.all.data;
        const outOfStock = levels.filter((item) => toNumber(item.available_stock) <= 0);
        const totalUnits = levels.reduce((sum, item) => sum + toNumber(item.available_stock), 0);
        const movementMap = new Map<string, { type: string; count: number; quantity: number }>();
        base.movements.data.forEach((mv) => {
          const type = mv.movement_type || 'unknown';
          const existing = movementMap.get(type);
          movementMap.set(type, {
            type,
            count: (existing?.count ?? 0) + 1,
            quantity: (existing?.quantity ?? 0) + toNumber(mv.quantity),
          });
        });
        return {
          storeId,
          lowStockThreshold: threshold,
          trackedProducts: base.all.total_count,
          totalAvailableUnits: totalUnits,
          lowStockCount: base.low.total_count,
          outOfStockCount: outOfStock.length,
          lowStockItems: base.low.data,
          stockLevels: [...levels].sort((a, b) => toNumber(a.available_stock) - toNumber(b.available_stock)),
          movementTotal: base.movements.total_count,
          movementsByType: Array.from(movementMap.values()).sort((a, b) => b.count - a.count),
          recentMovements: base.movements.data.slice(0, 10),
        } satisfies InventoryAnalyticsSnapshot;
      })
    );
  }
}
