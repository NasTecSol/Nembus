import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';

export interface StockMovement {
  id: number;
  movement_type: string;
  reference_type?: string | null;
  reference_id?: number | null;
  product_id: number;
  product_variant_id?: number | null;
  from_store_id?: number | null;
  from_store_name?: string | null;
  to_store_id?: number | null;
  to_store_name?: string | null;
  from_location_id?: number | null;
  from_location_name?: string | null;
  to_location_id?: number | null;
  to_location_name?: string | null;
  quantity: number;
  uom_id?: number | null;
  uom_name: string;
  batch_number?: string | null;
  serial_number?: string | null;
  movement_date: string;
  posted_by?: number | null;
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
  imports: [CommonModule, FormsModule],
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

  movementTypeOptions: string[] = [
    'All Types',
    'SALE',
    'ALLOCATION',
    'PURCHASE',
    'TRANSFER',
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
  pageSizeOptions: number[] = [10, 25, 50, 100];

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

  constructor(private http: HttpClient) {}

  ngOnInit(): void {
    this.fetchStockMovements();
  }

  fetchStockMovements(page: number = this.currentPage): void {
    this.isLoading = true;
    this.errorMessage = '';
    this.currentPage = page;

    // Query parameters
    const params = new HttpParams()
      .set('page', this.currentPage.toString())
      .set('limit', this.pageSize.toString());

    this.http
      .get<any>(`${this.baseUrl}/api/stock-movements`, { params })
      .subscribe({
        next: (res) => {
          this.isLoading = false;
          if (res?.data?.data && Array.isArray(res.data.data)) {
            this.stockMovements = res.data.data.map((item: any) => this.mapStockMovement(item));
            this.totalCount = res.data.total_count ?? this.stockMovements.length;
            this.currentPage = res.data.page ?? this.currentPage;
            this.pageSize = res.data.limit ?? this.pageSize;
            this.totalPages = res.data.total_pages ?? (Math.ceil(this.totalCount / this.pageSize) || 1);
          } else {
            this.stockMovements = [];
            this.totalCount = 0;
            this.totalPages = 1;
          }

          this.applyFilters();
        },
        error: (err) => {
          this.isLoading = false;
          console.warn('GET /api/stock-movements request failed, loading fallback data:', err);
          this.errorMessage = err?.message || 'Failed to fetch movements from server.';
          
          this.totalCount = this.stockMovements.length;
          this.totalPages = Math.ceil(this.totalCount / this.pageSize) || 1;
          this.applyFilters();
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

    return {
      id: item.id,
      movement_type: String(item.movement_type || item.type || 'MOVEMENT').toUpperCase(),
      reference_type: item.reference_type || item.ref_type || null,
      reference_id: item.reference_id,
      product_id: item.product_id,
      product_variant_id: item.product_variant_id ?? null,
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
        item.from_location_name ??
        (item.from_location_id ? `Bin #${item.from_location_id}` : null),
      to_location_id: item.to_location_id ?? null,
      to_location_name:
        item.to_location_name ??
        (item.to_location_id ? `Bin #${item.to_location_id}` : null),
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
      // Search keyword match
      const q = this.searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        (m.reference_type && m.reference_type.toLowerCase().includes(q)) ||
        String(m.id).includes(q);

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
    this.applyFilters();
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
  }

  closeDetail(): void {
    this.isDetailOpen = false;
    this.selectedMovement = null;
  }
}
