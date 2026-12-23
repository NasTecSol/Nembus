import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { catchError, forkJoin, map, of } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { ToastyService } from '../../../../core/services/toasty.service';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import * as XLSX from 'xlsx';

export interface StoreApiItem {
  id: number;
  name: string;
  code?: string;
  currency_code?: string;
  currency?: string;
  is_active?: boolean;
}

export interface StoreApiResponse {
  data?: StoreApiItem[];
}

export interface LowStockProductRow {
  rowId: string;
  productId: number;
  productVariantId: number | null;
  uomId: number | null;
  sku: string;
  name: string;
  category: string;
  storeId: number;
  storeName: string;
  location: string;
  inStock: number;
  reorderLevel: number;
  reorderQuantity: number;
  shortage: number;
  unitCost: number;
  estimatedRestockCost: number;
  status: 'Out of Stock' | 'Critical' | 'Low Stock';
  severity: 'critical' | 'warning';
  currencyCode?: string;
}

@Component({
  selector: 'app-low-stock',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: './low-stock.component.html',
  styleUrl: './low-stock.component.scss'
})
export class LowStockComponent implements OnInit {
  private readonly apiUrl = environment.baseUrl;
  public submenuId = 35;
  public submenuName = 'Low Stock Alert';
  public submenuCode = 'low_stock';

  public stores: StoreApiItem[] = [];
  public selectedStoreId: number | 'all' = 'all';
  public searchTerm = '';
  public selectedCategory = 'All Categories';
  public selectedSeverity: 'all' | 'critical' | 'warning' = 'all';

  public stockRows: LowStockProductRow[] = [];
  public currentPage = 1;
  public pageSize = 100;
  public readonly pageSizeOptions: number[] = [100, 200, 300, 400, 500];
  public totalProducts = 0;
  private totalFromApi: number | null = null;
  private hasNextPage = false;

  public isLoadingStores = false;
  public isLoadingProducts = false;
  public errorMessage = '';

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
    private readonly translate: TranslateService,
    private readonly toasty: ToastyService
  ) {}

  ngOnInit(): void {
    this.fetchStores();
  }

  public get offset(): number {
    return (this.currentPage - 1) * this.pageSize;
  }

  public get storeTabs(): Array<{ id: number | 'all'; name: string; fullName: string }> {
    return [
      { id: 'all', name: 'STOCK_LEVELS.TABS.ALL_STORES', fullName: 'All Stores' },
      ...this.stores.map((store) => ({
        id: store.id,
        name: this.truncateText(store.name, 16),
        fullName: store.name,
      })),
    ];
  }

  public get categoryOptions(): string[] {
    const categories = Array.from(new Set(this.stockRows.map((r) => r.category))).sort();
    return ['All Categories', ...categories];
  }

  public get filteredRows(): LowStockProductRow[] {
    const term = this.searchTerm.trim().toLowerCase();
    return this.stockRows.filter((row) => {
      const matchesSearch =
        !term ||
        row.sku.toLowerCase().includes(term) ||
        row.name.toLowerCase().includes(term) ||
        row.category.toLowerCase().includes(term) ||
        row.storeName.toLowerCase().includes(term);

      const matchesCategory =
        this.selectedCategory === 'All Categories' || row.category === this.selectedCategory;

      const matchesSeverity =
        this.selectedSeverity === 'all' || row.severity === this.selectedSeverity;

      return matchesSearch && matchesCategory && matchesSeverity;
    });
  }

  public get totalPages(): number {
    if (this.totalFromApi !== null) {
      return Math.max(1, Math.ceil(this.totalFromApi / this.pageSize));
    }
    return this.hasNextPage ? this.currentPage + 1 : this.currentPage;
  }

  public get canGoNext(): boolean {
    if (this.totalFromApi !== null) {
      return this.currentPage < this.totalPages;
    }
    return this.hasNextPage;
  }

  public get showingFrom(): number {
    if (this.filteredRows.length === 0) {
      return 0;
    }
    return this.offset + 1;
  }

  public get showingTo(): number {
    return this.offset + this.filteredRows.length;
  }

  public get pageTokens(): Array<number | '...'> {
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

  public get kpiTotalAlerts(): number {
    return this.stockRows.length;
  }

  public get kpiOutOfStockCount(): number {
    return this.stockRows.filter((r) => r.inStock <= 0).length;
  }

  public get kpiTotalRestockCost(): number {
    return this.stockRows.reduce((sum, r) => sum + r.estimatedRestockCost, 0);
  }

  public get kpiStoresAffectedCount(): number {
    return new Set(this.stockRows.map((r) => r.storeId)).size;
  }

  public setStoreTab(storeId: number | 'all'): void {
    if (this.selectedStoreId === storeId) {
      return;
    }
    this.selectedStoreId = storeId;
    this.currentPage = 1;
    this.fetchLowStockProducts();
  }

  public onSearchChange(): void {
    this.currentPage = 1;
  }

  public onFilterChange(): void {
    this.currentPage = 1;
  }

  public onPageSizeChange(): void {
    this.currentPage = 1;
    this.fetchLowStockProducts();
  }

  public goToPreviousPage(): void {
    if (this.currentPage > 1) {
      this.currentPage -= 1;
      this.fetchLowStockProducts();
    }
  }

  public goToNextPage(): void {
    if (this.canGoNext) {
      this.currentPage += 1;
      this.fetchLowStockProducts();
    }
  }

  public setPage(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.currentPage) {
      return;
    }
    this.currentPage = page;
    this.fetchLowStockProducts();
  }

  public clearFilters(): void {
    this.searchTerm = '';
    this.selectedCategory = 'All Categories';
    this.selectedSeverity = 'all';
    this.currentPage = 1;
  }

  public fetchStores(): void {
    this.isLoadingStores = true;
    this.errorMessage = '';

    this.http.get<StoreApiResponse>(`${this.apiUrl}/api/stores`).subscribe({
      next: (response) => {
        const stores = Array.isArray(response?.data) ? response.data : [];
        this.stores = stores.filter(
          (store) => store?.id && store?.name && store.is_active !== false
        );
        this.isLoadingStores = false;
        if (this.stores.length === 0) {
          this.errorMessage = 'No active stores found.';
          this.stockRows = [];
          return;
        }
        this.fetchLowStockProducts();
      },
      error: (error) => {
        console.error('Failed to fetch stores:', error);
        this.stores = [];
        this.stockRows = [];
        this.isLoadingStores = false;
        this.errorMessage = 'Unable to load stores.';
      },
    });
  }

  private extractTotal(response: any): number | null {
    const candidates = [
      response?.total,
      response?.total_count,
      response?.count,
      response?.meta?.total,
      response?.pagination?.total,
      response?.data?.total_count,
      response?.data?.total,
      response?.data?.count,
    ];

    for (const candidate of candidates) {
      const parsed = Number(candidate);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
    return null;
  }

  private extractHasNext(response: any, currentLength: number): boolean {
    const totalPages = response?.data?.total_pages || response?.total_pages;
    if (totalPages) {
      return this.currentPage < totalPages;
    }

    const explicitCandidates = [
      response?.has_next,
      response?.hasNext,
      response?.meta?.has_next,
      response?.meta?.hasNext,
      response?.pagination?.has_next,
      response?.pagination?.hasNext,
      response?.data?.has_next,
      response?.data?.hasNext,
    ];

    for (const candidate of explicitCandidates) {
      if (typeof candidate === 'boolean') {
        return candidate;
      }
    }

    if (this.totalFromApi !== null) {
      return this.offset + currentLength < this.totalFromApi;
    }

    return currentLength >= this.pageSize;
  }

  public fetchLowStockProducts(): void {
    if (this.stores.length === 0) {
      this.stockRows = [];
      this.totalProducts = 0;
      return;
    }

    this.isLoadingProducts = true;
    this.errorMessage = '';

    const params = new HttpParams()
      .set('limit', String(this.pageSize))
      .set('offset', String(this.offset));

    if (this.selectedStoreId === 'all') {
      const requests = this.stores.map((store) =>
        this.http
          .get<any>(`${this.apiUrl}/api/pos/stores/${store.id}/products`, { params })
          .pipe(
            map((response) => ({
              rows: this.mapLowStockProducts(response, store),
              total: this.extractTotal(response),
              hasNext: this.extractHasNext(
                response,
                Array.isArray(response?.data) ? response.data.length : 0
              ),
            })),
            catchError((error) => {
              console.error(`Failed to fetch products for store ${store.id}:`, error);
              return of({ rows: [] as LowStockProductRow[], total: null, hasNext: false });
            })
          )
      );

      forkJoin(requests).subscribe({
        next: (responses) => {
          this.stockRows = responses.map((r) => r.rows).flat();
          const aggregatedTotal = responses.reduce(
            (sum, r) => (r.total !== null ? sum + r.total : sum),
            0
          );
          const hasAnyTotal = responses.some((r) => r.total !== null);
          this.totalFromApi = hasAnyTotal ? aggregatedTotal : null;
          this.hasNextPage = responses.some((r) => r.hasNext);
          this.totalProducts =
            this.totalFromApi ??
            (this.offset + this.stockRows.length + (this.hasNextPage ? this.pageSize : 0));

          this.isLoadingProducts = false;
        },
        error: () => {
          this.stockRows = [];
          this.totalProducts = 0;
          this.totalFromApi = null;
          this.hasNextPage = false;
          this.isLoadingProducts = false;
          this.errorMessage = 'Unable to load low stock products.';
        },
      });
      return;
    }

    const selectedStore = this.stores.find((s) => s.id === this.selectedStoreId);
    if (!selectedStore) {
      this.stockRows = [];
      this.isLoadingProducts = false;
      return;
    }

    this.http
      .get<any>(`${this.apiUrl}/api/pos/stores/${selectedStore.id}/products`, { params })
      .subscribe({
        next: (response) => {
          this.stockRows = this.mapLowStockProducts(response, selectedStore);
          this.totalFromApi = this.extractTotal(response);
          this.hasNextPage = this.extractHasNext(response, this.stockRows.length);
          this.totalProducts =
            this.totalFromApi ??
            (this.offset + this.stockRows.length + (this.hasNextPage ? this.pageSize : 0));

          this.isLoadingProducts = false;
        },
        error: (error) => {
          console.error('Failed to fetch store products:', error);
          this.stockRows = [];
          this.totalProducts = 0;
          this.totalFromApi = null;
          this.hasNextPage = false;
          this.isLoadingProducts = false;
          this.errorMessage = 'Unable to load low stock products for selected store.';
        },
      });
  }

  private mapLowStockProducts(response: any, store: StoreApiItem): LowStockProductRow[] {
    const products = Array.isArray(response?.data) ? response.data : [];
    const lowStockRows: LowStockProductRow[] = [];

    products.forEach((product: any, index: number) => {
      const productId = this.extractNumber([
        product['product_id'],
        product['productId'],
        product['id'],
      ]);
      const variantIdRaw = this.extractNumber([
        product['product_variant_id'],
        product['productVariantId'],
        product['variant_id'],
        product['variantId'],
      ]);
      const uomIdRaw = this.extractNumber([
        product['uom_id'],
        product['uomId'],
        product['unit_id'],
        product['unitId'],
        product.package_n_price?.[0]?.['uom_id'],
        product.package_n_price?.[0]?.['uomId'],
      ]);
      const inStock = this.extractNumber([
        product.quantity_on_hand,
        product.quantity_available,
        product.stock,
        product.current_stock,
      ]);
      const unitValue = this.extractNumber([
        product.effective_price,
        product.package_n_price?.[0]?.price,
      ]);
      const nameCandidate =
        product.name ||
        product.package_n_price?.[0]?.product_name ||
        'Unnamed Product';
      const skuCandidate =
        product.sku ||
        product.barcode ||
        product.package_n_price?.[0]?.barcodes?.[0] ||
        `SKU-${store.id}-${index + 1}`;

      const reorderLevel = this.extractNumber([
        product.reorder_level,
        product.reorder_point,
        product.reorderLevel,
        product.min_stock_level,
        product.min_stock,
        product.minStockLevel,
      ]);
      const reorderQuantity = this.extractNumber([
        product.reorder_quantity,
        product.reorderQuantity,
        product.restock_quantity,
      ]) || Math.max(1, reorderLevel ? reorderLevel * 2 : 20);

      // Determine if product is low stock
      const isLowStock =
        product.is_low_stock === true ||
        product.is_in_stock === false ||
        inStock <= 0 ||
        (reorderLevel > 0 && inStock <= reorderLevel) ||
        inStock <= 10;

      if (!isLowStock) {
        return;
      }

      let status: 'Out of Stock' | 'Critical' | 'Low Stock' = 'Low Stock';
      let severity: 'critical' | 'warning' = 'warning';

      if (product.is_in_stock === false || inStock <= 0) {
        status = 'Out of Stock';
        severity = 'critical';
      } else if (reorderLevel > 0 && inStock <= reorderLevel * 0.4) {
        status = 'Critical';
        severity = 'critical';
      } else {
        status = 'Low Stock';
        severity = 'warning';
      }

      const effectiveReorderThreshold = reorderLevel > 0 ? reorderLevel : 10;
      const shortage = Math.max(0, effectiveReorderThreshold - inStock);
      const estimatedRestockCost = shortage * (unitValue || 0);

      const currencyCandidate =
        product['currency_code'] ||
        product['currency'] ||
        product.package_n_price?.[0]?.['currency_code'] ||
        product.package_n_price?.[0]?.['currency'] ||
        product.packages?.[0]?.['currency_code'] ||
        product.packages?.[0]?.['currency'] ||
        store.currency_code ||
        store.currency;

      lowStockRows.push({
        rowId: `${store.id}-${skuCandidate}-${index}`,
        productId,
        productVariantId: variantIdRaw > 0 ? variantIdRaw : null,
        uomId: uomIdRaw > 0 ? uomIdRaw : null,
        sku: String(skuCandidate),
        name: String(nameCandidate),
        category: String(product.category_name || 'Uncategorized'),
        storeId: store.id,
        storeName: store.name,
        location: String(
          product.storage_location_name || product.location || store.name
        ),
        inStock,
        reorderLevel: effectiveReorderThreshold,
        reorderQuantity,
        shortage,
        unitCost: unitValue,
        estimatedRestockCost,
        status,
        severity,
        currencyCode: currencyCandidate ? String(currencyCandidate) : undefined,
      });
    });

    return lowStockRows;
  }

  public navigateToTransfer(row: LowStockProductRow): void {
    void this.router.navigate(['/inventory/overview/levels'], {
      queryParams: { view: 'transfer-step-1' },
    });
  }

  public navigateToAdjustment(row: LowStockProductRow): void {
    void this.router.navigate(['/inventory/overview/levels'], {
      queryParams: { view: 'adjustment' },
    });
  }

  public get defaultCurrencyCode(): string {
    return localStorage.getItem('currency_code') || 'SAR';
  }

  public get activeCurrencyCode(): string {
    if (this.selectedStoreId !== 'all') {
      const storeRow = this.stockRows.find(
        (r) => r.storeId === this.selectedStoreId && r.currencyCode
      );
      if (storeRow?.currencyCode) {
        return storeRow.currencyCode;
      }
      const store = this.stores.find((s) => s.id === this.selectedStoreId);
      if (store?.currency_code) {
        return store.currency_code;
      }
    }
    const anyRow = this.stockRows.find((r) => r.currencyCode);
    return anyRow?.currencyCode || this.defaultCurrencyCode;
  }

  public exportToExcel(): void {
    try {
      const exportData = this.filteredRows.map((row) => ({
        'SKU': row.sku,
        'Item Name': row.name,
        'Category': row.category,
        'Store': row.storeName,
        'Location': row.location,
        'In Stock': row.inStock,
        'Reorder Level': row.reorderLevel,
        'Shortage': row.shortage,
        'Unit Cost': `${row.currencyCode || this.activeCurrencyCode} ${row.unitCost.toFixed(2)}`,
        'Estimated Restock Cost': `${row.currencyCode || this.activeCurrencyCode} ${row.estimatedRestockCost.toFixed(2)}`,
        'Status': row.status,
      }));

      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Low Stock Alerts');

      const excelBuffer: any = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([excelBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `low_stock_alerts_${new Date().toISOString().slice(0, 10)}.xlsx`;
      link.click();
      window.URL.revokeObjectURL(url);
      this.toasty.success(
        this.translate.instant('LOW_STOCK_PAGE.MESSAGES.EXPORT_SUCCESS'),
        this.translate.instant('LOW_STOCK_PAGE.TITLE')
      );
    } catch (err) {
      console.error('Failed to export low stock alerts:', err);
      this.toasty.error(
        this.translate.instant('LOW_STOCK_PAGE.MESSAGES.EXPORT_ERROR'),
        this.translate.instant('LOW_STOCK_PAGE.TITLE')
      );
    }
  }

  public formatCurrency(val: number, currencyCode?: string): string {
    const currency = (
      currencyCode ||
      this.activeCurrencyCode ||
      this.defaultCurrencyCode
    )
      .trim()
      .toUpperCase();
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(val);
    } catch {
      return `${currency} ${val.toFixed(2)}`;
    }
  }

  private extractNumber(candidates: any[]): number {
    for (const item of candidates) {
      if (item !== undefined && item !== null && item !== '') {
        const parsed = Number(item);
        if (Number.isFinite(parsed)) {
          return parsed;
        }
      }
    }
    return 0;
  }

  private truncateText(text: string, maxLen: number): string {
    if (!text) return '';
    return text.length > maxLen ? `${text.slice(0, maxLen)}...` : text;
  }
}
