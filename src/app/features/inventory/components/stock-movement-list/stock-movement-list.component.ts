import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { AuthService } from '../../../../core/services/auth.service';

export interface StorageLocationInfo {
  id: number;
  name: string;
  code: string;
  store_id?: number;
  location_type?: string;
  parent_location_id?: number | null;
  is_active?: boolean;
  metadata?: any;
  created_at?: string;
  [key: string]: any;
}

export interface UserInfo {
  id: number | string;
  organization_id?: number;
  username?: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  employee_code?: string;
  is_active?: boolean;
  [key: string]: any;
}

export interface ProductVariant {
  id: number;
  variant_name?: string;
  variant_sku?: string;
  name?: string;
  sku?: string;
  variant_attributes?: Record<string, string>;
  is_active?: boolean;
  metadata?: any;
  [key: string]: any;
}

export interface StockMovement {
  id: number;
  movement_type: string;
  reference_type?: string | null;
  reference_id?: number | null;
  product_id: number;
  product_name?: string;
  product_sku?: string;
  product_variant_id?: number | null;
  product_variant_name?: string | null;
  product_variant_sku?: string | null;
  from_store_id?: number | null;
  from_store_name?: string | null;
  to_store_id?: number | null;
  to_store_name?: string | null;
  from_location_id?: number | null;
  from_location_name?: string | null;
  from_location_code?: string | null;
  to_location_id?: number | null;
  to_location_name?: string | null;
  to_location_code?: string | null;
  quantity: number;
  uom_id?: number | null;
  uom_name: string;
  batch_number?: string | null;
  serial_number?: string | null;
  movement_date: string;
  posted_by?: number | null;
  posted_by_name?: string | null;
  status: string;
  cost_per_unit?: number | null;
  total_value?: number | null;
  metadata?: Record<string, any>;
  created_at: string;
  updated_at: string;
}

export interface KpiSummary {
  inboundQty: number;
  outboundQty: number;
  transferQty: number;
  totalValuation: number;
}

@Component({
  selector: 'app-stock-movement-list',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './stock-movement-list.component.html'
})
export class StockMovementListComponent implements OnInit {
  private readonly baseUrl = environment.baseUrl;

  // Data & State
  stockMovements: StockMovement[] = [];
  filteredMovements: StockMovement[] = [];
  isLoading: boolean = false;
  errorMessage: string = '';

  // KPI Metrics
  kpis: KpiSummary = {
    inboundQty: 0,
    outboundQty: 0,
    transferQty: 0,
    totalValuation: 0
  };

  // Filters
  searchQuery: string = '';
  selectedMovementType: string = 'All Types';
  selectedStatus: string = 'All Statuses';
  startDate: string = '';
  endDate: string = '';

  movementTypeOptions: string[] = [
    'All Types',
    'SALE',
    'ALLOCATION',
    'PURCHASE',
    'TRANSFER',
    'TRANSFER_IN',
    'TRANSFER_OUT',
    'ADJUSTMENT',
    'DAMAGE',
    'RETURN'
  ];

  statusOptions: string[] = [
    'All Statuses',
    'Completed',
    'In Transit',
    'Pending'
  ];

  // Pagination matching API params
  currentPage: number = 1;
  pageSize: number = 100;
  totalCount: number = 0;
  totalPages: number = 1;
  pageSizeOptions: number[] = [50, 100, 300, 500];

  get showingFrom(): number {
    if (this.totalCount === 0 || this.filteredMovements.length === 0) {
      return 0;
    }
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  get showingTo(): number {
    if (this.totalCount === 0 || this.filteredMovements.length === 0) {
      return 0;
    }
    return Math.min(this.currentPage * this.pageSize, this.totalCount);
  }

  get pageTokens(): Array<number | '...'> {
    const total = this.totalPages;
    if (total <= 7) {
      return Array.from({ length: total }, (_, index) => index + 1);
    }

    const tokens: Array<number | '...'> = [1];
    const start = Math.max(2, this.currentPage - 1);
    const end = Math.min(total - 1, this.currentPage + 1);

    if (start > 2) {
      tokens.push('...');
    }

    for (let page = start; page <= end; page += 1) {
      tokens.push(page);
    }

    if (end < total - 1) {
      tokens.push('...');
    }

    tokens.push(total);
    return tokens;
  }

  // Detail Modal / Drawer state for inspection
  selectedMovement: StockMovement | null = null;
  isDetailOpen: boolean = false;

  // Product Details Cache & State (GET /api/products/master-catalog/product/{productID})
  productCache: Record<
    number,
    {
      name: string;
      sku?: string;
      category_name?: string;
      brand_name?: string;
      variants?: ProductVariant[];
      [key: string]: any;
    }
  > = {};
  loadingProductIds: Set<number> = new Set();

  // Storage Locations Cache & State (GET /api/storage-locations/{id})
  locationCache: Record<number, StorageLocationInfo> = {};
  loadingLocationIds: Set<number> = new Set();

  // Users Cache & State (GET /api/users/{id})
  userCache: Record<string | number, UserInfo> = {};
  loadingUserIds: Set<string | number> = new Set();

  constructor(
    private http: HttpClient,
    private authService: AuthService
  ) {}

  ngOnInit(): void {
    this.startDate = this.getInitialStartDate();
    this.endDate = this.getInitialEndDate();
    this.fetchStockMovements();
  }

  getInitialStartDate(): string {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  }

  getInitialEndDate(): string {
    const d = new Date();
    return d.toISOString().split('T')[0];
  }

  onDateRangeChange(): void {
    if (this.startDate && this.endDate) {
      this.fetchStockMovements(1);
    }
  }

  fetchStockMovements(page: number = this.currentPage): void {
    this.isLoading = true;
    this.errorMessage = '';
    this.currentPage = page;

    const startIso = this.startDate ? `${this.startDate}T00:00:00Z` : `${this.getInitialStartDate()}T00:00:00Z`;
    const endIso = this.endDate ? `${this.endDate}T23:59:59Z` : `${this.getInitialEndDate()}T23:59:59Z`;

    // Query parameters matching Swagger GET /api/stock-movements/daterange specification
    const params = new HttpParams()
      .set('start', startIso)
      .set('end', endIso)
      .set('page', this.currentPage.toString())
      .set('limit', this.pageSize.toString());

    this.http
      .get<any>(`${this.baseUrl}/api/stock-movements/daterange`, { params })
      .subscribe({
        next: (res) => {
          this.isLoading = false;
          let items: any[] = [];
          if (Array.isArray(res?.data?.data)) {
            items = res.data.data;
            this.totalCount = res.data.total_count ?? items.length;
            this.currentPage = res.data.page ?? this.currentPage;
            this.pageSize = res.data.limit ?? this.pageSize;
            this.totalPages = res.data.total_pages ?? (Math.ceil(this.totalCount / this.pageSize) || 1);
          } else if (Array.isArray(res?.data)) {
            items = res.data;
            this.totalCount = res.total_count ?? items.length;
            this.currentPage = res.page ?? this.currentPage;
            this.pageSize = res.limit ?? this.pageSize;
            this.totalPages = res.total_pages ?? (Math.ceil(this.totalCount / this.pageSize) || 1);
          } else if (Array.isArray(res)) {
            items = res;
            this.totalCount = items.length;
            this.totalPages = Math.ceil(items.length / this.pageSize) || 1;
          } else {
            this.stockMovements = [];
            this.totalCount = 0;
            this.totalPages = 1;
          }

          this.stockMovements = items.map((item: any) => this.mapStockMovement(item));
          this.applyFilters();

          // Prefetch product names for distinct products on the current page via GET /api/products/master-catalog/product/{productID}
          const uniqueProductIds = Array.from(
            new Set(this.stockMovements.map((m) => m.product_id).filter((id) => !!id))
          );
          uniqueProductIds.forEach((id: number) => this.fetchProductDetails(id));

          // Prefetch storage locations for distinct locations on the current page via GET /api/storage-locations/{id}
          const uniqueLocationIds = Array.from(
            new Set(
              this.stockMovements
                .flatMap((m) => [m.from_location_id, m.to_location_id])
                .filter((id): id is number => typeof id === 'number' && id > 0)
            )
          );
          uniqueLocationIds.forEach((id: number) => this.fetchLocationDetails(id));

          // Prefetch users for distinct posted_by on current page via GET /api/users/{id}
          const uniqueUserIds = Array.from(
            new Set(
              this.stockMovements
                .map((m) => m.posted_by)
                .filter((id): id is number => typeof id === 'number' && id > 0)
            )
          );
          uniqueUserIds.forEach((id: number) => this.fetchUserDetails(id));
        },
        error: (err) => {
          this.isLoading = false;
          console.warn('GET /api/stock-movements/daterange request failed:', err);
          this.errorMessage = err?.message || 'Failed to fetch movements for selected date range.';
          this.stockMovements = [];
          this.filteredMovements = [];
          this.totalCount = 0;
          this.totalPages = 1;
        }
      });
  }

  /**
   * Normalize and map incoming database row to UI StockMovement object
   */
  private mapStockMovement(item: any): StockMovement {
    const qty = Number(item.quantity) || 0;
    const cost = item.cost_per_unit != null ? Number(item.cost_per_unit) : null;
    const val = item.total_value != null ? Number(item.total_value) : (cost != null ? Math.abs(qty) * cost : null);

    const d = item.movement_date ? new Date(item.movement_date) : new Date();
    const compactDate = !isNaN(d.getTime())
      ? d.toLocaleDateString('en-US', { month: 'short', day: '2-digit' }) +
        ', ' +
        d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
      : (item.movement_date || '—');

    const cachedProd = this.productCache[item.product_id];
    let variantName: string | undefined = undefined;
    let variantSku: string | undefined = undefined;
    if (cachedProd && Array.isArray(cachedProd.variants) && item.product_variant_id) {
      const v = cachedProd.variants.find((vr: any) => vr.id === item.product_variant_id);
      if (v) {
        variantName = v.variant_name || v.name;
        variantSku = v.variant_sku || v.sku;
      }
    }

    const cachedFromLoc = item.from_location_id ? this.locationCache[item.from_location_id] : null;
    const cachedToLoc = item.to_location_id ? this.locationCache[item.to_location_id] : null;

    const cachedUser = item.posted_by ? this.userCache[item.posted_by] : null;
    const userFullName = cachedUser
      ? [cachedUser.first_name, cachedUser.last_name].filter(Boolean).join(' ') || cachedUser.username || `User #${item.posted_by}`
      : null;

    return {
      id: item.id,
      movement_type: String(item.movement_type || item.type || 'MOVEMENT').toUpperCase(),
      reference_type: item.reference_type || item.ref_type || null,
      reference_id: item.reference_id,
      product_id: item.product_id,
      product_name: cachedProd?.name || item.product_name || undefined,
      product_sku: cachedProd?.sku || item.product_sku || undefined,
      product_variant_id: item.product_variant_id ?? null,
      product_variant_name: variantName || item.product_variant_name || undefined,
      product_variant_sku: variantSku || item.product_variant_sku || undefined,
      from_store_id: item.from_store_id ?? null,
      from_store_name:
        item.from_store_name ??
        (item.from_store_id ? `Store #${item.from_store_id}` : null),
      to_store_id: item.to_store_id ?? null,
      to_store_name:
        item.to_store_name ??
        (item.to_store_id ? `Store #${item.to_store_id}` : null),
      from_location_id: item.from_location_id ?? null,
      from_location_name:
        cachedFromLoc?.name ??
        item.from_location_name ??
        (item.from_location_id ? `Location #${item.from_location_id}` : null),
      from_location_code: cachedFromLoc?.code ?? item.from_location_code ?? null,
      to_location_id: item.to_location_id ?? null,
      to_location_name:
        cachedToLoc?.name ??
        item.to_location_name ??
        (item.to_location_id ? `Location #${item.to_location_id}` : null),
      to_location_code: cachedToLoc?.code ?? item.to_location_code ?? null,
      quantity: qty,
      uom_id: item.uom_id ?? null,
      uom_name: item.uom_name ?? (item.uom_id ? `UOM #${item.uom_id}` : '-'),
      batch_number: item.batch_number || item.metadata?.batch_number || null,
      serial_number: item.serial_number || null,
      movement_date: item.movement_date
        ? new Date(item.movement_date).toLocaleString('en-US', {
            month: 'short',
            day: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          })
        : new Date().toLocaleString(),
      posted_by: item.posted_by ?? null,
      posted_by_name: userFullName || undefined,
      status: String(item.status || 'completed').toLowerCase(),
      cost_per_unit: cost,
      total_value: val,
      metadata: item.metadata && typeof item.metadata === 'object' ? item.metadata : {},
      created_at: item.created_at || item.movement_date,
      updated_at: item.updated_at || item.movement_date
    };
  }

  /**
    Search and filtering
   */
  applyFilters(): void {
    this.filteredMovements = this.stockMovements.filter((m) => {
      // Search keyword match (Reference, ID, Product ID, Product Name, SKU, Variant, Location Name, Location Code, User)
      const q = this.searchQuery.trim().toLowerCase();
      const prodName = (m.product_name || this.productCache[m.product_id]?.name || '').toLowerCase();
      const prodSku = (m.product_sku || this.productCache[m.product_id]?.sku || '').toLowerCase();
      const variantName = (
        m.product_variant_name ||
        (m.product_variant_id ? this.getVariantName(m.product_id, m.product_variant_id) : '')
      ).toLowerCase();
      const variantSku = (
        m.product_variant_sku ||
        (m.product_variant_id ? this.getVariantSku(m.product_id, m.product_variant_id) : '')
      ).toLowerCase();
      const variantMatch = (variantName && variantName.includes(q)) || (variantSku && variantSku.includes(q));

      const fromLoc = m.from_location_id ? this.locationCache[m.from_location_id] : null;
      const toLoc = m.to_location_id ? this.locationCache[m.to_location_id] : null;
      const locMatch =
        (m.from_location_name && m.from_location_name.toLowerCase().includes(q)) ||
        (m.to_location_name && m.to_location_name.toLowerCase().includes(q)) ||
        (m.from_location_code && m.from_location_code.toLowerCase().includes(q)) ||
        (m.to_location_code && m.to_location_code.toLowerCase().includes(q)) ||
        (fromLoc?.name && fromLoc.name.toLowerCase().includes(q)) ||
        (fromLoc?.code && fromLoc.code.toLowerCase().includes(q)) ||
        (toLoc?.name && toLoc.name.toLowerCase().includes(q)) ||
        (toLoc?.code && toLoc.code.toLowerCase().includes(q));

      const cachedUser = m.posted_by ? this.userCache[m.posted_by] : null;
      const userName = (
        m.posted_by_name ||
        (cachedUser ? [cachedUser.first_name, cachedUser.last_name].filter(Boolean).join(' ') : '')
      ).toLowerCase();
      const userMatch = userName && userName.includes(q);

      const matchesSearch =
        !q ||
        (m.reference_type && m.reference_type.toLowerCase().includes(q)) ||
        String(m.id).includes(q) ||
        String(m.product_id).includes(q) ||
        prodName.includes(q) ||
        prodSku.includes(q) ||
        variantMatch ||
        locMatch ||
        userMatch;

      // Movement Type match
      const matchesType =
        this.selectedMovementType === 'All Types' ||
        m.movement_type.toUpperCase() === this.selectedMovementType.toUpperCase();

      // Status match
      const matchesStatus =
        this.selectedStatus === 'All Statuses' ||
        m.status.toLowerCase() === this.selectedStatus.toLowerCase();

      return matchesSearch && matchesType && matchesStatus;
    });
  }

  clearFilters(): void {
    this.searchQuery = '';
    this.selectedMovementType = 'All Types';
    this.selectedStatus = 'All Statuses';
    this.startDate = this.getInitialStartDate();
    this.endDate = this.getInitialEndDate();
    this.fetchStockMovements(1);
  }

  onPageSizeChange(): void {
    this.fetchStockMovements(1);
  }

  goToFirstPage(): void {
    if (this.currentPage > 1) {
      this.fetchStockMovements(1);
    }
  }

  goToPreviousPage(): void {
    if (this.currentPage > 1) {
      this.fetchStockMovements(this.currentPage - 1);
    }
  }

  goToNextPage(): void {
    if (this.currentPage < this.totalPages) {
      this.fetchStockMovements(this.currentPage + 1);
    }
  }

  goToLastPage(): void {
    if (this.currentPage < this.totalPages) {
      this.fetchStockMovements(this.totalPages);
    }
  }

  setPage(page: number): void {
    if (page >= 1 && page <= this.totalPages && page !== this.currentPage) {
      this.fetchStockMovements(page);
    }
  }

  viewDetail(item: StockMovement): void {
    this.selectedMovement = item;
    this.isDetailOpen = true;
    if (item.product_id) {
      this.fetchProductDetails(item.product_id);
    }
    if (item.from_location_id) {
      this.fetchLocationDetails(item.from_location_id);
    }
    if (item.to_location_id) {
      this.fetchLocationDetails(item.to_location_id);
    }
    if (item.posted_by) {
      this.fetchUserDetails(item.posted_by);
    }
  }

  closeDetail(): void {
    this.isDetailOpen = false;
    this.selectedMovement = null;
  }

  /**
   * Fetch product details by ID using master-catalog endpoint:
   * GET /api/products/master-catalog/product/{productID}?organization_id={orgId}
   */
  fetchProductDetails(productId: number): void {
    if (!productId || this.productCache[productId] || this.loadingProductIds.has(productId)) {
      return;
    }

    const orgId = this.authService.getOrganizationId() || 1;
    const params = new HttpParams().set('organization_id', orgId.toString());

    this.loadingProductIds.add(productId);
    this.http
      .get<any>(`${this.baseUrl}/api/products/master-catalog/product/${productId}`, { params })
      .subscribe({
        next: (res) => {
          this.loadingProductIds.delete(productId);
          const p = res?.data || res;
          const name = (p?.name || p?.product_name || `Product #${productId}`).trim();
          const sku = (p?.sku || p?.code || p?.product_sku || '').trim();
          const categoryName = p?.category_name || p?.category?.name || '';
          const variants: ProductVariant[] = Array.isArray(p?.variants) ? p.variants : [];

          this.productCache[productId] = {
            name,
            sku,
            category_name: categoryName,
            variants,
            ...p
          };

          // Update product name and variant info in loaded stock movement records
          this.stockMovements.forEach((m) => {
            if (m.product_id === productId) {
              m.product_name = name;
              m.product_sku = sku;
              if (m.product_variant_id && variants.length > 0) {
                const v = variants.find((vr: any) => vr.id === m.product_variant_id);
                if (v) {
                  m.product_variant_name = v.variant_name || v.name;
                  m.product_variant_sku = v.variant_sku || v.sku;
                }
              }
            }
          });

          if (this.searchQuery) {
            this.applyFilters();
          }
        },
        error: (err) => {
          this.loadingProductIds.delete(productId);
          console.warn(`Failed to fetch product details for #${productId}:`, err);
          this.productCache[productId] = {
            name: `Product #${productId}`,
            sku: '',
            variants: []
          };
        }
      });
  }

  getProductName(productId?: number | null): string {
    if (!productId) return '—';
    if (this.productCache[productId]) {
      return this.productCache[productId].name;
    }
    if (!this.loadingProductIds.has(productId)) {
      this.fetchProductDetails(productId);
    }
    return `Product #${productId}`;
  }

  getProductSku(productId?: number | null): string {
    if (!productId) return '';
    return this.productCache[productId]?.sku || '';
  }

  getVariantName(productId?: number | null, variantId?: number | null): string {
    if (!variantId) return 'Default';
    if (!productId) return `Variant #${variantId}`;
    const p = this.productCache[productId];
    if (p && Array.isArray(p.variants)) {
      const v = p.variants.find((vr: any) => vr.id === variantId);
      if (v) {
        return v.variant_name || v.name || `Variant #${variantId}`;
      }
    }
    if (!this.loadingProductIds.has(productId)) {
      this.fetchProductDetails(productId);
    }
    return `Variant #${variantId}`;
  }

  getVariantSku(productId?: number | null, variantId?: number | null): string {
    if (!variantId || !productId) return '';
    const p = this.productCache[productId];
    if (p && Array.isArray(p.variants)) {
      const v = p.variants.find((vr: any) => vr.id === variantId);
      if (v) {
        return v.variant_sku || v.sku || '';
      }
    }
    return '';
  }

  isProductLoading(productId?: number | null): boolean {
    if (!productId) return false;
    return this.loadingProductIds.has(productId);
  }

  /**
   * Fetch storage location details by ID:
   * GET /api/storage-locations/{id}
   */
  fetchLocationDetails(locationId: number): void {
    if (!locationId || this.locationCache[locationId] || this.loadingLocationIds.has(locationId)) {
      return;
    }

    this.loadingLocationIds.add(locationId);
    this.http
      .get<any>(`${this.baseUrl}/api/storage-locations/${locationId}`)
      .subscribe({
        next: (res) => {
          this.loadingLocationIds.delete(locationId);
          const loc = res?.data || res;
          const name = (loc?.name || '').trim();
          const code = (loc?.code || '').trim();

          this.locationCache[locationId] = {
            id: locationId,
            name: name || `Location #${locationId}`,
            code: code || '',
            ...loc
          };

          // Update movement records currently loaded
          this.stockMovements.forEach((m) => {
            if (m.from_location_id === locationId) {
              m.from_location_name = name || m.from_location_name;
              m.from_location_code = code || m.from_location_code;
            }
            if (m.to_location_id === locationId) {
              m.to_location_name = name || m.to_location_name;
              m.to_location_code = code || m.to_location_code;
            }
          });

          if (this.searchQuery) {
            this.applyFilters();
          }
        },
        error: (err) => {
          this.loadingLocationIds.delete(locationId);
          console.warn(`Failed to fetch storage location #${locationId}:`, err);
          this.locationCache[locationId] = {
            id: locationId,
            name: `Location #${locationId}`,
            code: ''
          };
        }
      });
  }

  getLocationName(locationId?: number | null): string {
    if (!locationId) return '—';
    if (this.locationCache[locationId]) {
      return this.locationCache[locationId].name;
    }
    if (!this.loadingLocationIds.has(locationId)) {
      this.fetchLocationDetails(locationId);
    }
    return `Location #${locationId}`;
  }

  getLocationCode(locationId?: number | null): string {
    if (!locationId) return '';
    if (this.locationCache[locationId]) {
      return this.locationCache[locationId].code;
    }
    if (!this.loadingLocationIds.has(locationId)) {
      this.fetchLocationDetails(locationId);
    }
    return '';
  }

  isLocationLoading(locationId?: number | null): boolean {
    if (!locationId) return false;
    return this.loadingLocationIds.has(locationId);
  }

  /**
   * Fetch user details by ID:
   * GET /api/users/{id}
   */
  fetchUserDetails(userId: number | string): void {
    if (!userId || this.userCache[userId] || this.loadingUserIds.has(userId)) {
      return;
    }

    this.loadingUserIds.add(userId);
    this.http
      .get<any>(`${this.baseUrl}/api/users/${userId}`)
      .subscribe({
        next: (res) => {
          this.loadingUserIds.delete(userId);
          const u = res?.data || res;
          const firstName = (u?.first_name || '').trim();
          const lastName = (u?.last_name || '').trim();
          const fullName = [firstName, lastName].filter(Boolean).join(' ') || u?.username || `User #${userId}`;

          this.userCache[userId] = {
            id: userId,
            first_name: firstName,
            last_name: lastName,
            ...u
          };

          // Update movement records currently loaded
          this.stockMovements.forEach((m) => {
            if (m.posted_by === Number(userId) || String(m.posted_by) === String(userId)) {
              m.posted_by_name = fullName;
            }
          });

          if (this.searchQuery) {
            this.applyFilters();
          }
        },
        error: (err) => {
          this.loadingUserIds.delete(userId);
          console.warn(`Failed to fetch user #${userId}:`, err);
          this.userCache[userId] = {
            id: userId,
            first_name: '',
            last_name: ''
          };
        }
      });
  }

  getPostedByName(userId?: number | string | null): string {
    if (!userId) return 'System';
    const cached = this.userCache[userId];
    if (cached) {
      const name = [cached.first_name, cached.last_name].filter(Boolean).join(' ');
      return name || cached.username || `User #${userId}`;
    }
    if (!this.loadingUserIds.has(userId)) {
      this.fetchUserDetails(userId);
    }
    return `User #${userId}`;
  }

  isUserLoading(userId?: number | string | null): boolean {
    if (!userId) return false;
    return this.loadingUserIds.has(userId);
  }
}
