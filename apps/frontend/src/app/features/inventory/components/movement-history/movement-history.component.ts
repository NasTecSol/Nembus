import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { ToastyService } from '../../../../core/services/toasty.service';
import { AuthService } from '../../../../core/services/auth.service';

interface Store {
  id: number;
  name: string;
}

export interface TransferItemSnapshot {
  sku: string;
  uom: string;
  base_uom: string;
  product_id: number;
  product_name: string;
  shipped_quantity: number;
  received_quantity: number;
  requested_quantity: number;
  converted_base_quantity: number;
  inventory_snapshot?: {
    source_store?: {
      deducted: number;
      store_name: string;
      after_on_hand: number;
      before_on_hand: number;
    };
    destination_store?: {
      store_name: string;
      after_on_hand: number;
      added_received: number;
      before_on_hand: number;
      after_in_transit: number;
      before_in_transit: number;
    };
  };
}

export interface HistoryStep {
  notes: string;
  status: string;
  changed_at: string;
  user_details: {
    id: number | null;
    username: string;
  };
  transfer_items_snapshot: TransferItemSnapshot[];
}

export interface TransferRequestItem {
  id: number;
  transfer_request_id: number;
  product_id: number;
  product_name: string;
  product_sku: string;
  product_variant_id: number | null;
  uom_id: number;
  uom_name: string;
  requested_quantity: string;
  approved_quantity: string;
  shipped_quantity: string;
  received_quantity: string;
  from_location_id: number | null;
  to_location_id: number | null;
  batch_number: string | null;
  notes: string | null;
  created_at: string;
}

export interface TransferRequest {
  id: number;
  organization_id: number;
  transfer_number: string;
  from_store_id: number;
  from_store_name: string;
  to_store_id: number;
  to_store_name: string;
  status: string;
  requested_by: number | null;
  requested_by_name: string | null;
  approved_by: number | null;
  approved_by_name: string | null;
  shipped_by: number | null;
  received_by: number | null;
  request_date: string;
  expected_delivery_date: string | null;
  shipped_at: string | null;
  received_at: string | null;
  notes: string;
  is_stock_reserved?: boolean;
  items?: TransferRequestItem[];
  metadata?: {
    history?: HistoryStep[];
  };
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: 'app-movement-history',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './movement-history.component.html',
  styleUrl: './movement-history.component.scss'
})
export class MovementHistoryComponent implements OnInit {
  submenuId = 36;
  submenuName = 'Movement History';
  submenuCode = 'movement_history';

  private readonly apiUrl = environment.baseUrl;

  // Filter inputs
  public stores: Store[] = [];
  public selectedFromStoreId: number | 'all' = 'all';
  public selectedToStoreId: number | 'all' = 'all';
  public selectedStatus: string = 'All';
  public startDate = '';
  public endDate = '';
  public searchQuery = '';

  // Data arrays
  public transfers: TransferRequest[] = [];
  public filteredTransfers: TransferRequest[] = [];
  
  // Pagination
  public currentPage = 1;
  public pageSize = 50;
  public totalCount = 0;
  public totalPages = 1;
  public readonly pageSizeOptions = [50, 100, 200, 300, 500];

  // Loading indicator states & Modal bindings
  public isLoadingStores = false;
  public isLoadingTransfers = false;
  public selectedTransfer: TransferRequest | null = null;
  public activeTimelineStepIndex = 0;

  constructor(
    private readonly http: HttpClient,
    private readonly toasty: ToastyService,
    private readonly authService: AuthService
  ) {}

  ngOnInit(): void {
    this.startDate = '';
    this.endDate = '';

    this.fetchStores();
    this.fetchTransferRequests(1);
  }

  // Fetch all active stores for filters
  public fetchStores(): void {
    this.isLoadingStores = true;
    this.http.get<any>(`${this.apiUrl}/api/stores`).subscribe({
      next: (response) => {
        const data = response?.data || response || [];
        this.stores = (Array.isArray(data) ? data : []).filter(
          (store: any) => store?.id && store?.name && store.is_active !== false
        );
        this.isLoadingStores = false;
      },
      error: (error) => {
        console.error('Failed to fetch stores:', error);
        this.isLoadingStores = false;
      }
    });
  }

  // Fetch all transfer requests (paginated)
  public fetchTransferRequests(page: number = this.currentPage): void {
    this.isLoadingTransfers = true;
    this.currentPage = page;
    this.transfers = [];

    const orgId = this.authService.getOrganizationId();
    const url = `${this.apiUrl}/api/transfer-requests?organization_id=${orgId}&page=${this.currentPage}&limit=${this.pageSize}`;

    this.http.get<any>(url).subscribe({
      next: (response) => {
        let list: TransferRequest[] = [];

        if (response?.data && Array.isArray(response.data.data)) {
          // Expected paginated structure: { statusCode: 200, message: "...", data: { data: [...], total_count: 5, page: 1, limit: 10, total_pages: 1 } }
          list = response.data.data;
          this.totalCount = response.data.total_count ?? list.length;
          this.currentPage = response.data.page ?? page;
          this.pageSize = response.data.limit ?? this.pageSize;
          this.totalPages = response.data.total_pages ?? (Math.ceil(this.totalCount / (this.pageSize || 1)) || 1);
        } else if (response?.data && Array.isArray(response.data)) {
          list = response.data;
          this.totalCount = response.total_count ?? response.total ?? list.length;
          this.totalPages = response.total_pages ?? (Math.ceil(this.totalCount / (this.pageSize || 1)) || 1);
        } else if (Array.isArray(response)) {
          list = response;
          this.totalCount = list.length;
          this.totalPages = Math.ceil(this.totalCount / (this.pageSize || 1)) || 1;
        }

        this.transfers = list;
        
        // Sort transfers by request date descending
        this.transfers.sort((a, b) => {
          const dateA = new Date(a.request_date || a.created_at || 0).getTime();
          const dateB = new Date(b.request_date || b.created_at || 0).getTime();
          return dateB - dateA;
        });

        this.applyFilters();
        this.isLoadingTransfers = false;
      },
      error: (error) => {
        console.error('Failed to fetch transfer requests:', error);
        this.toasty.error('Failed to load transfer requests.', 'Error');
        this.isLoadingTransfers = false;
      }
    });
  }

  // Apply filters on client-side
  public applyFilters(): void {
    const search = this.searchQuery.trim().toLowerCase();
    
    this.filteredTransfers = this.transfers.filter(transfer => {
      // 1. Date filter (based on request_date or created_at)
      let matchesDate = true;
      const transferDateStr = transfer.request_date || transfer.created_at;
      
      if (transferDateStr) {
        const reqTime = new Date(transferDateStr).getTime();
        
        if (this.startDate) {
          const startLimit = new Date(`${this.startDate}T00:00:00`).getTime();
          matchesDate = matchesDate && (reqTime >= startLimit);
        }
        if (this.endDate) {
          const endLimit = new Date(`${this.endDate}T23:59:59`).getTime();
          matchesDate = matchesDate && (reqTime <= endLimit);
        }
      }

      // 2. Status filter
      const matchesStatus = this.selectedStatus === 'All' || 
        (transfer.status || '').toLowerCase() === this.selectedStatus.toLowerCase();

      // 3. Source Store filter
      const matchesFromStore = this.selectedFromStoreId === 'all' ||
        transfer.from_store_id === Number(this.selectedFromStoreId);

      // 4. Destination Store filter
      const matchesToStore = this.selectedToStoreId === 'all' ||
        transfer.to_store_id === Number(this.selectedToStoreId);

      // 5. Search query (Matches Transfer Number, Store Names, Notes, or item SKUs / product names)
      let matchesSearch = true;
      if (search) {
        const matchesProduct = (transfer.items || []).some(item =>
          (item.product_name || '').toLowerCase().includes(search) ||
          (item.product_sku || '').toLowerCase().includes(search)
        );

        matchesSearch = 
          (transfer.transfer_number || '').toLowerCase().includes(search) || 
          (transfer.from_store_name || '').toLowerCase().includes(search) || 
          (transfer.to_store_name || '').toLowerCase().includes(search) || 
          (transfer.notes || '').toLowerCase().includes(search) ||
          matchesProduct;
      }

      return matchesDate && matchesStatus && matchesFromStore && matchesToStore && matchesSearch;
    });
  }

  // Clear all filter fields
  public clearFilters(): void {
    this.selectedFromStoreId = 'all';
    this.selectedToStoreId = 'all';
    this.selectedStatus = 'All';
    this.searchQuery = '';
    this.startDate = '';
    this.endDate = '';
    this.applyFilters();
  }

  // Pagination getters
  public get paginatedTransfers(): TransferRequest[] {
    return this.filteredTransfers;
  }

  public get showingFrom(): number {
    if (this.totalCount === 0 || this.filteredTransfers.length === 0) return 0;
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  public get showingTo(): number {
    if (this.totalCount === 0) return 0;
    return Math.min(this.currentPage * this.pageSize, this.totalCount);
  }

  public get pageTokens(): Array<number | '...'> {
    const total = this.totalPages;
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const tokens: Array<number | '...'> = [1];
    const start = Math.max(2, this.currentPage - 1);
    const end = Math.min(total - 1, this.currentPage + 1);
    
    if (start > 2) tokens.push('...');
    for (let page = start; page <= end; page++) {
      tokens.push(page);
    }
    if (end < total - 1) tokens.push('...');
    tokens.push(total);
    return tokens;
  }

  public setPage(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.currentPage || this.isLoadingTransfers) return;
    this.fetchTransferRequests(page);
  }

  public onPageSizeChange(newSize?: any): void {
    if (newSize) {
      this.pageSize = Number(newSize);
    }
    this.currentPage = 1;
    this.fetchTransferRequests(1);
  }

  // KPI Statistics Getters
  public get totalTransfersCount(): number {
    return this.filteredTransfers.length;
  }

  public get inTransitCount(): number {
    return this.filteredTransfers.filter(t => (t.status || '').toLowerCase() === 'shipped').length;
  }

  public get completedCount(): number {
    return this.filteredTransfers.filter(t => (t.status || '').toLowerCase() === 'received').length;
  }

  // Modal actions
  public openDetailsModal(transfer: TransferRequest): void {
    this.selectedTransfer = transfer;
    // Focus by default on the latest history step
    if (transfer.metadata?.history && transfer.metadata.history.length > 0) {
      this.activeTimelineStepIndex = transfer.metadata.history.length - 1;
    } else {
      this.activeTimelineStepIndex = 0;
    }
  }

  public closeDetailsModal(): void {
    this.selectedTransfer = null;
  }

  public selectTimelineStep(index: number): void {
    this.activeTimelineStepIndex = index;
  }

  // Listing and CSV use current items; detail history uses metadata snapshots.
  public getItemsCount(transfer: TransferRequest): number {
    return transfer.items?.length ?? 0;
  }

  // CSV Report Exporter
  public exportCSV(): void {
    if (this.filteredTransfers.length === 0) {
      this.toasty.warning('No records to export.', 'Warning');
      return;
    }

    let csvContent = 'data:text/csv;charset=utf-8,';
    csvContent += 'Transfer ID,Request Date,Transfer Number,From Store,To Store,Status,Requested By,Approved By,Notes,Items Count\n';

    this.filteredTransfers.forEach(t => {
      const notesClean = (t.notes || '').replace(/"/g, '""');
      const itemsCount = this.getItemsCount(t);
      const reqDate = t.request_date || t.created_at || '';
      csvContent += `"${t.id}","${reqDate}","${t.transfer_number}","${t.from_store_name}","${t.to_store_name}","${t.status}","${t.requested_by_name || ''}","${t.approved_by_name || ''}","${notesClean}","${itemsCount}"\n`;
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Transfer_Requests_History_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    this.toasty.success('CSV report exported successfully!', 'Export Completed');
  }

  public getRequestedByName(t: TransferRequest): string {
    if (t.requested_by_name) return t.requested_by_name;
    const draftStep = t.metadata?.history?.find(h => (h.status || '').toLowerCase() === 'draft');
    return draftStep?.user_details?.username || 'system';
  }

  public getApprovedByName(t: TransferRequest): string {
    if (t.approved_by_name) return t.approved_by_name;
    const appStep = t.metadata?.history?.find(h => (h.status || '').toLowerCase() === 'approved');
    return appStep?.user_details?.username || '';
  }

  public getShippedByName(t: TransferRequest): string {
    const shipStep = t.metadata?.history?.find(h => (h.status || '').toLowerCase() === 'shipped');
    return shipStep?.user_details?.username || '';
  }

  public getReceivedByName(t: TransferRequest): string {
    const recStep = t.metadata?.history?.find(h => (h.status || '').toLowerCase() === 'received');
    return recStep?.user_details?.username || '';
  }
}
