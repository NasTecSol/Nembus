import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { environment } from '../../../../../environments/environment';
import { AuthService } from '../../../../core/services/auth.service';
import { ToastyService } from '../../../../core/services/toasty.service';

@Component({
  selector: 'app-record-movement',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './record-movement.component.html',
  styleUrl: './record-movement.component.scss'
})
export class RecordMovementComponent implements OnInit {
  submenuId = 37;
  submenuName = 'Record Movement';
  submenuCode = 'record_movement';

  // Base API configuration
  private readonly apiUrl = environment.baseUrl;
  userId: number = 0;

  // State Management
  selectedTransfer: any = null;
  searchQuery: string = '';
  statusFilter: string = 'All';
  dateFilter: string = 'Last 30 Days';
  managerComment: string = '';

  transfers: any[] = [];
  filteredTransfers: any[] = [];

  // Pagination State
  currentPage: number = 1;
  pageSize: number = 10;
  totalCount: number = 0;
  totalPages: number = 1;
  pageSizeOptions: number[] = [10, 25, 50, 100];
  isLoadingTransfers: boolean = false;

  // UOM & Item Edit Management
  uomOptions: any[] = [];
  isEditingItems: boolean = false;
  isUpdatingTransfer: boolean = false;
  originalItems: any[] = [];

  // Permission management
  hasShipPermission = false;
  hasReceivePermission = false;
  hasApprovePermission = false;

  // Dynamic KPI Stats (computed from live transfer requests)
  inTransitCount = 0;
  pendingPickupCount = 0;
  deliveredCount = 0;

  constructor(
    private router: Router,
    private http: HttpClient,
    private authService: AuthService,
    private toastyService: ToastyService
  ) {}

  initiateNewTransfer(): void {
    this.router.navigate(['/inventory/overview/levels'], { queryParams: { view: 'transfer-step-1' } });
  }

  ngOnInit(): void {
    // Decode user organization & user details
    const decoded = this.authService.getDecodedToken();
    this.userId = Number(decoded?.['user_id'] ?? decoded?.['userId'] ?? 0);
    this.checkPermissions();
    this.fetchUoms();
    this.fetchTransferRequests(1);
  }

  // Fetch active UOMs
  fetchUoms(): void {
    this.http.get<any>(`${this.apiUrl}/api/uoms/active`).pipe(
      catchError((err) => {
        console.warn('Failed to fetch /api/uoms/active, falling back to /api/uoms', err);
        return this.http.get<any>(`${this.apiUrl}/api/uoms`);
      }),
      catchError((err) => {
        console.error('Failed to fetch UOMs', err);
        return of({ data: [] });
      })
    ).subscribe({
      next: (res) => {
        this.uomOptions = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
      }
    });
  }

  // Fetch all transfer requests (paginated)
  fetchTransferRequests(page: number = this.currentPage): void {
    this.isLoadingTransfers = true;
    this.currentPage = page;
    const orgId = this.authService.getOrganizationId();
    const url = `${this.apiUrl}/api/transfer-requests?organization_id=${orgId}&page=${this.currentPage}&limit=${this.pageSize}`;

    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.isLoadingTransfers = false;
        let rawList: any[] = [];

        if (res && (res.statusCode === 200 || res.status === 200 || res.data)) {
          if (res.data && Array.isArray(res.data.data)) {
            rawList = res.data.data;
            this.totalCount = res.data.total_count ?? rawList.length;
            this.currentPage = res.data.page ?? page;
            this.pageSize = res.data.limit ?? this.pageSize;
            this.totalPages = res.data.total_pages ?? (Math.ceil(this.totalCount / (this.pageSize || 1)) || 1);
          } else if (res.data && Array.isArray(res.data)) {
            rawList = res.data;
            this.totalCount = res.total_count ?? res.total ?? rawList.length;
            this.totalPages = res.total_pages ?? (Math.ceil(this.totalCount / (this.pageSize || 1)) || 1);
          } else if (Array.isArray(res)) {
            rawList = res;
            this.totalCount = rawList.length;
            this.totalPages = Math.ceil(this.totalCount / (this.pageSize || 1)) || 1;
          }

          this.transfers = rawList.map((t: any) => {
            return {
              id: t.id,
              transfer_number: t.transfer_number,
              source: t.from_store_name || `Store ${t.from_store_id}`,
              sourceSub: `Store ID: ${t.from_store_id}`,
              destination: t.to_store_name || `Store ${t.to_store_id}`,
              destinationSub: `Store ID: ${t.to_store_id}`,
              status: t.status,
              statusClass: this.getStatusClass(t.status),
              notes: t.notes || 'Stock Transfer',
              estDelivery: t.expected_delivery_date ? this.formatDate(t.expected_delivery_date) : (t.shipped_at ? this.formatDate(t.shipped_at) : 'Not specified'),
              requester: t.requested_by_name || 'System / Admin',
              submissionDate: this.formatDate(t.request_date || t.created_at)
            };
          });

          this.calculateStats();
          this.applyFilters();
        } else {
          this.toastyService.error(res?.message || 'Failed to retrieve transfer requests.', 'Error');
        }
      },
      error: (err) => {
        this.isLoadingTransfers = false;
        console.error('Error fetching transfer requests', err);
        this.toastyService.error('Failed to load transfer requests from server.', 'Network Error');
      }
    });
  }

  get showingFrom(): number {
    if (this.totalCount === 0 || this.filteredTransfers.length === 0) return 0;
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  get showingTo(): number {
    if (this.totalCount === 0) return 0;
    return Math.min(this.currentPage * this.pageSize, this.totalCount);
  }

  setPage(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.currentPage || this.isLoadingTransfers) return;
    this.fetchTransferRequests(page);
  }

  onPageSizeChange(newSize?: any): void {
    if (newSize) {
      this.pageSize = Number(newSize);
    }
    this.currentPage = 1;
    this.fetchTransferRequests(1);
  }

  get pageTokens(): Array<number | '...'> {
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

  // Fetch request detail and items
  selectTransfer(transfer: any): void {
    this.http.get<any>(`${this.apiUrl}/api/transfer-requests/${transfer.id}`).subscribe({
      next: (res) => {
        if (res && res.statusCode === 200 && res.data) {
          const d = res.data;
          
          // Generate UOM request observables for each item
          const uomRequests = (d.items || []).map((item: any) => {
            if (item.uom_id) {
              return this.http.get<any>(`${this.apiUrl}/api/uoms/${item.uom_id}`).pipe(
                catchError((err: any) => {
                  console.error(`Error fetching UOM with ID ${item.uom_id}`, err);
                  return of({ statusCode: 200, data: { name: item.uom_name || 'unit' } });
                })
              );
            } else {
              return of({ statusCode: 200, data: { name: item.uom_name || 'unit' } });
            }
          });

          const stockRequests = (d.items || []).map((item: any) => {
            const productId = Number(item.product_id);
            const fromStoreId = Number(d.from_store_id);
            if (!productId || !fromStoreId) {
              return of(null);
            }
            let params = new HttpParams()
              .set('product_id', String(productId))
              .set('store_id', String(fromStoreId));
            if (item.product_variant_id) {
              params = params.set('product_variant_id', String(item.product_variant_id));
            }
            return this.http.get<any>(`${this.apiUrl}/api/inventory-stock/product-store`, { params }).pipe(
              catchError((err: any) => {
                console.warn(`No stock record for product ${productId} in store ${fromStoreId}`, err);
                return of(null);
              })
            );
          });

          const uomObs$: any = uomRequests.length > 0 ? forkJoin(uomRequests) : of<any[]>([]);
          const stockObs$: any = stockRequests.length > 0 ? forkJoin(stockRequests) : of<any[]>([]);

          forkJoin({ uoms: uomObs$, stocks: stockObs$ }).subscribe({
            next: ({ uoms: uomResponses, stocks: stockResponses }: any) => {
              // Validate each requested line against its live inventory stock record
              const items = (d.items || []).map((item: any, index: number) => {
                const requested = Number(item.requested_quantity) || 0;
                const stockData = stockResponses?.[index]?.data ?? stockResponses?.[index] ?? null;
                const availableQty = this.resolveAvailableQty(stockData);
                const stockCheck = this.buildStockValidation(requested, availableQty);
                const inStock = stockCheck.inStock;
                const validation = stockCheck.validation;
                const validationClass = stockCheck.validationClass;

                const uomResponse = uomResponses[index];
                const uomName = uomResponse?.data?.name || item.uom_name || 'unit';
                const uomCode = uomResponse?.data?.code || item.uom_code || '';

                return {
                  id: item.id,
                  product_id: item.product_id,
                  product_variant_id: item.product_variant_id || null,
                  from_location_id: item.from_location_id || d.from_location_id || 0,
                  to_location_id: item.to_location_id || d.to_location_id || 0,
                  name: item.product_name,
                  sku: item.product_sku,
                  requestedQty: requested,
                  requested_quantity: requested,
                  availableQty: availableQty,
                  inStock: inStock,
                  validation: validation,
                  validationClass: validationClass,
                  uom_id: item.uom_id,
                  uomName: uomName,
                  uomCode: uomCode
                };
              });

              // Build a clean history timeline
              const history = [];
              if (d.request_date || d.created_at) {
                history.push({
                  title: 'Request Created',
                  user: `by ${d.requested_by_name || 'Admin'}`,
                  time: this.formatDate(d.request_date || d.created_at),
                  completed: true
                });
              }
              
              history.push({
                title: 'System Validation',
                user: items.some((i: any) => i.validation === 'STOCK SHORTAGE') 
                  ? 'Stock levels checked automatically. Shortage flagged.' 
                  : 'Stock levels verified. Sufficient stock.',
                time: this.formatDate(d.request_date || d.created_at),
                completed: true
              });

              if (d.shipped_at) {
                history.push({
                  title: 'Shipped',
                  user: `Shipped by User ID ${d.shipped_by || 'Admin'}`,
                  time: this.formatDate(d.shipped_at),
                  completed: true
                });
              }

              if (d.received_at) {
                history.push({
                  title: 'Delivered',
                  user: `Received by User ID ${d.received_by || 'Staff'}`,
                  time: this.formatDate(d.received_at),
                  completed: true
                });
              } else {
                history.push({
                  title: 'Awaiting Action',
                  user: d.status === 'draft' ? 'Awaiting manager approval and release.' : 'Decision pending by Operations Manager.',
                  time: '',
                  completed: false
                });
              }

              this.selectedTransfer = {
                id: d.id,
                requestNo: d.transfer_number,
                transfer_number: d.transfer_number,
                organization_id: d.organization_id || 1,
                is_stock_reserved: d.is_stock_reserved !== undefined ? d.is_stock_reserved : true,
                from_store_id: d.from_store_id,
                to_store_id: d.to_store_id,
                from_location_id: d.from_location_id || 0,
                to_location_id: d.to_location_id || 0,
                status: d.status,
                requester: d.requested_by_name || 'System / Admin',
                submissionDate: this.formatDate(d.request_date || d.created_at),
                priority: d.status === 'draft' ? 'LOW' : 'HIGH',
                priorityClass: d.status === 'draft'
                  ? 'bg-gray-light2 text-gray font-bold px-2 py-0.5 rounded text-[11px] tracking-wider'
                  : 'bg-red-bright/10 text-red-bright font-bold px-2 py-0.5 rounded text-[11px] tracking-wider',
                source: d.from_store_name || `Store ${d.from_store_id}`,
                sourceSub: `Store ID: ${d.from_store_id}`,
                destination: d.to_store_name || `Store ${d.to_store_id}`,
                destinationSub: `Store ID: ${d.to_store_id}`,
                items: items,
                history: history,
                insight: {
                  dailyAvg: `${items.length} lines`,
                  quote: items.some((i: any) => i.validation !== 'SUFFICIENT STOCK')
                    ? `One or more lines lack sufficient stock at ${d.from_store_name || 'source warehouse'} for this transfer.`
                    : `All requested lines are covered by available stock at ${d.from_store_name || 'source warehouse'}.`
                }
              };
              this.originalItems = JSON.parse(JSON.stringify(items));
              this.isEditingItems = false;
              this.managerComment = '';
            },
            error: (err: any) => {
              console.error('Error resolving UOM details:', err);
              this.toastyService.error('Failed to retrieve unit of measurement details.', 'Error');
            }
          });
        } else {
          this.toastyService.error(res?.message || 'Failed to retrieve request details.', 'Error');
        }
      },
      error: (err) => {
        console.error('Error fetching details', err);
        this.toastyService.error('Failed to load transfer request details.', 'Network Error');
      }
    });
  }

  clearSelection(): void {
    this.selectedTransfer = null;
    this.isEditingItems = false;
    this.originalItems = [];
  }

  // Check if transfer request is in a status that allows updates (draft, pending, approved)
  canUpdateTransfer(): boolean {
    if (!this.selectedTransfer || !this.selectedTransfer.status) return false;
    const s = (this.selectedTransfer.status || '').toLowerCase();
    return s === 'draft' || s === 'pending' || s === 'approved';
  }

  // Toggle edit mode
  toggleEditMode(): void {
    if (!this.canUpdateTransfer()) {
      this.toastyService.error('Transfer requests that are shipped or completed cannot be updated.', 'Cannot Update');
      return;
    }
    this.isEditingItems = !this.isEditingItems;
    if (!this.isEditingItems && this.originalItems && this.selectedTransfer) {
      this.selectedTransfer.items = JSON.parse(JSON.stringify(this.originalItems));
    }
  }

  // Cancel edit mode
  cancelEdit(): void {
    if (this.originalItems && this.selectedTransfer) {
      this.selectedTransfer.items = JSON.parse(JSON.stringify(this.originalItems));
    }
    this.isEditingItems = false;
  }

  // Update item quantity validation against the live stock record
  onItemQtyChange(item: any): void {
    const requested = Number(item.requestedQty) || 0;
    item.requested_quantity = requested;
    const availableQty = item.availableQty === null || item.availableQty === undefined
      ? null
      : Number(item.availableQty);
    const stockCheck = this.buildStockValidation(requested, availableQty);
    item.inStock = stockCheck.inStock;
    item.validation = stockCheck.validation;
    item.validationClass = stockCheck.validationClass;
  }

  // Resolve numeric available stock from GET /api/inventory-stock/product-store data
  private resolveAvailableQty(data: any): number | null {
    if (!data || typeof data !== 'object') return null;
    const raw = data.quantity_available ?? data.quantity_on_hand ?? data.available_quantity ?? data.quantity;
    if (raw === undefined || raw === null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }

  // Build stock validation display from live available quantity vs requested quantity
  private buildStockValidation(requested: number, availableQty: number | null): { inStock: number | string; validation: string; validationClass: string } {
    if (availableQty === null) {
      return {
        inStock: '—',
        validation: 'STOCK UNAVAILABLE',
        validationClass: 'text-red font-semibold text-xs flex items-center gap-1'
      };
    }
    const sufficient = availableQty >= requested;
    return {
      inStock: availableQty,
      validation: sufficient ? 'SUFFICIENT STOCK' : 'STOCK SHORTAGE',
      validationClass: sufficient
        ? 'text-emerald font-semibold text-xs flex items-center gap-1'
        : 'text-red font-semibold text-xs flex items-center gap-1'
    };
  }

  // Update item UOM display name
  onItemUomChange(item: any): void {
    const found = this.uomOptions.find(u => u.id === item.uom_id);
    if (found) {
      item.uomName = found.name;
      item.uomCode = found.code || '';
    }
  }

  // Update Transfer Request via PUT /api/transfer-requests/{id}
  onUpdateTransfer(): void {
    if (!this.canUpdateTransfer()) {
      this.toastyService.error('Transfer requests that are shipped or completed cannot be updated.', 'Cannot Update');
      return;
    }

    if (!this.selectedTransfer || !this.selectedTransfer.items || this.selectedTransfer.items.length === 0) {
      this.toastyService.error('Transfer request must have at least one item.', 'Validation Error');
      return;
    }

    for (const item of this.selectedTransfer.items) {
      const qty = Number(item.requestedQty ?? item.requested_quantity);
      if (!qty || qty <= 0) {
        this.toastyService.error(`Please enter a valid quantity greater than 0 for ${item.name || 'item'}.`, 'Validation Error');
        return;
      }
      if (!item.uom_id) {
        this.toastyService.error(`Please select a valid unit of measure for ${item.name || 'item'}.`, 'Validation Error');
        return;
      }
    }

    const orgId = this.selectedTransfer.organization_id || this.authService.getOrganizationId();

    const payload = {
      organization_id: Number(orgId),
      transfer_number: this.selectedTransfer.requestNo || this.selectedTransfer.transfer_number,
      is_stock_reserved: this.selectedTransfer.is_stock_reserved !== undefined ? this.selectedTransfer.is_stock_reserved : true,
      from_store_id: Number(this.selectedTransfer.from_store_id),
      to_store_id: Number(this.selectedTransfer.to_store_id),
      items: this.selectedTransfer.items.map((item: any) => ({
        product_id: Number(item.product_id),
        requested_quantity: Number(item.requestedQty ?? item.requested_quantity),
        uom_id: Number(item.uom_id),
        from_location_id: Number(item.from_location_id || this.selectedTransfer.from_location_id || 0),
        to_location_id: Number(item.to_location_id || this.selectedTransfer.to_location_id || 0)
      }))
    };

    this.isUpdatingTransfer = true;

    this.http.put<any>(`${this.apiUrl}/api/transfer-requests/${this.selectedTransfer.id}`, payload).subscribe({
      next: (res) => {
        this.isUpdatingTransfer = false;
        if (res && (res.statusCode === 200 || res.statusCode === 201 || res.status === 200)) {
          this.toastyService.success(`Transfer Request ${this.selectedTransfer.requestNo} has been updated successfully.`, 'Updated Successfully');
          this.isEditingItems = false;
          this.selectTransfer({ id: this.selectedTransfer.id });
          this.fetchTransferRequests();
        } else {
          this.toastyService.error(res?.message || 'Failed to update transfer request.', 'Error');
        }
      },
      error: (err) => {
        this.isUpdatingTransfer = false;
        console.error('Update transfer request failed', err);
        this.toastyService.error(err?.error?.message || 'Failed to update transfer request.', 'Update Failed');
      }
    });
  }

  // Calculate dynamic stats from list
  calculateStats(): void {
    if (this.transfers.length === 0) return;
    
    let transit = 0;
    let pending = 0;
    let delivered = 0;

    this.transfers.forEach(t => {
      const s = (t.status || '').toLowerCase();
      if (s === 'received' || s === 'delivered' || s === 'approved') {
        delivered++;
      } else if (s === 'draft' || s === 'pending' || s === 'pending pickup') {
        pending++;
      } else {
        transit++;
      }
    });

    this.inTransitCount = transit;
    this.pendingPickupCount = pending;
    this.deliveredCount = delivered;
  }

  // Filtering implementation
  applyFilters(): void {
    this.filteredTransfers = this.transfers.filter(t => {
      const transferIdStr = (t.transfer_number || t.id || '').toString().toLowerCase();
      const matchesSearch = 
        transferIdStr.includes(this.searchQuery.toLowerCase()) ||
        t.source.toLowerCase().includes(this.searchQuery.toLowerCase()) ||
        t.destination.toLowerCase().includes(this.searchQuery.toLowerCase()) ||
        t.notes.toLowerCase().includes(this.searchQuery.toLowerCase());

      const matchesStatus = this.statusFilter === 'All' || t.status.toLowerCase() === this.statusFilter.toLowerCase();
      return matchesSearch && matchesStatus;
    });
  }

  // Approve API Post
  onApprove(): void {
    const payload = { approved_by: this.userId || 1 };
    
    this.http.post<any>(`${this.apiUrl}/api/transfer-requests/${this.selectedTransfer.id}/approve`, payload).subscribe({
      next: (res) => {
        if (res && (res.statusCode === 200 || res.statusCode === 201)) {
          this.toastyService.success(`Transfer Request ${this.selectedTransfer.requestNo} has been approved successfully.`, 'Success');
          this.fetchTransferRequests();
          this.clearSelection();
        } else {
          this.toastyService.error(res?.message || 'Failed to approve transfer request.', 'Error');
        }
      },
      error: (err) => {
        console.error('Approve failed', err);
        this.toastyService.error(err?.error?.message || 'Failed to approve transfer request.', 'Error');
      }
    });
  }

  // Send back for revision (calls POST /api/transfer-requests/{id}/cancel and releases reserved stock)
  onSendBack(): void {
    const payload = { cancelled_by: this.userId || 1 };
    this.http.post<any>(`${this.apiUrl}/api/transfer-requests/${this.selectedTransfer.id}/cancel`, payload).subscribe({
      next: (res) => {
        if (res && (res.statusCode === 200 || res.statusCode === 201)) {
          this.toastyService.info(`Transfer Request ${this.selectedTransfer.requestNo} has been sent back for revision.`, 'Action Required');
          this.fetchTransferRequests();
          this.clearSelection();
        } else {
          this.toastyService.error(res?.message || 'Failed to send back transfer request.', 'Error');
        }
      },
      error: (err) => {
        console.error('Send back failed', err);
        this.toastyService.error(err?.error?.message || 'Failed to send back transfer request.', 'Error');
      }
    });
  }

  // Reject API Post (hitting /approve with approved_by: 0)
  onReject(): void {
    const payload = { approved_by: 0 };
    
    this.http.post<any>(`${this.apiUrl}/api/transfer-requests/${this.selectedTransfer.id}/approve`, payload).subscribe({
      next: (res) => {
        if (res && (res.statusCode === 200 || res.statusCode === 201)) {
          this.toastyService.error(`Transfer Request ${this.selectedTransfer.requestNo} has been rejected.`, 'Rejected');
          this.fetchTransferRequests();
          this.clearSelection();
        } else {
          this.toastyService.error(res?.message || 'Failed to reject transfer request.', 'Error');
        }
      },
      error: (err) => {
        console.error('Reject failed', err);
        this.toastyService.error(err?.error?.message || 'Failed to reject transfer request.', 'Error');
      }
    });
  }

  // Ship API Post
  onShip(): void {
    const payload = { shipped_by: this.userId || 1 };
    
    this.http.post<any>(`${this.apiUrl}/api/transfer-requests/${this.selectedTransfer.id}/ship`, payload).subscribe({
      next: (res) => {
        if (res && (res.statusCode === 200 || res.statusCode === 201)) {
          this.toastyService.success(`Transfer Request ${this.selectedTransfer.requestNo} has been shipped successfully.`, 'Shipped');
          this.fetchTransferRequests();
          this.clearSelection();
        } else {
          this.toastyService.error(res?.message || 'Failed to ship transfer request.', 'Error');
        }
      },
      error: (err) => {
        console.error('Ship failed', err);
        this.toastyService.error(err?.error?.message || 'Failed to ship transfer request.', 'Error');
      }
    });
  }

  // Receive API Post
  onReceive(): void {
    const payload = { received_by: this.userId || 1 };
    
    this.http.post<any>(`${this.apiUrl}/api/transfer-requests/${this.selectedTransfer.id}/receive`, payload).subscribe({
      next: (res) => {
        if (res && (res.statusCode === 200 || res.statusCode === 201)) {
          this.toastyService.success(`Transfer Request ${this.selectedTransfer.requestNo} has been received.`, 'Received');
          this.fetchTransferRequests();
          this.clearSelection();
        } else {
          this.toastyService.error(res?.message || 'Failed to receive transfer request.', 'Error');
        }
      },
      error: (err) => {
        console.error('Receive failed', err);
        this.toastyService.error(err?.error?.message || 'Failed to receive transfer request.', 'Error');
      }
    });
  }

  // Check permissions from sessionStorage
  checkPermissions(): void {
    try {
      const navStr = sessionStorage.getItem('UI-navigations');
      if (!navStr) {
        // Fallback to true if permissions data isn't loaded yet to avoid locking the UI
        this.hasShipPermission = true;
        this.hasReceivePermission = true;
        this.hasApprovePermission = true;
        return;
      }
      const navData = JSON.parse(navStr);
      if (!navData || !navData.data) {
        this.hasShipPermission = true;
        this.hasReceivePermission = true;
        this.hasApprovePermission = true;
        return;
      }

      // Find inventory module
      const inventoryModule = navData.data.find((m: any) => m.module_code === 'inventory');
      if (!inventoryModule || !inventoryModule.menus) {
        this.hasShipPermission = true;
        this.hasReceivePermission = true;
        this.hasApprovePermission = true;
        return;
      }

      // Find stock overview menu (menu_code: "stock_overview")
      const stockOverviewMenu = inventoryModule.menus.find((menu: any) => menu.menu_code === 'stock_overview');
      if (!stockOverviewMenu || !stockOverviewMenu.submenus) {
        this.hasShipPermission = true;
        this.hasReceivePermission = true;
        this.hasApprovePermission = true;
        return;
      }

      // Find record movement submenu (submenu_code: "record_movement")
      const recordMovementSubmenu = stockOverviewMenu.submenus.find((s: any) => s.submenu_code === 'record_movement');
      if (!recordMovementSubmenu || !recordMovementSubmenu.required_permissions) {
        this.hasShipPermission = true;
        this.hasReceivePermission = true;
        this.hasApprovePermission = true;
        return;
      }

      const reqPerms = recordMovementSubmenu.required_permissions;
      this.hasShipPermission = reqPerms.some((p: string) => {
        const lp = p.toLowerCase();
        return lp.includes('ship') || lp.includes('shiped') || lp.includes('shipped');
      });
      this.hasReceivePermission = reqPerms.some((p: string) => {
        const lp = p.toLowerCase();
        return lp.includes('receive') || lp.includes('received');
      });
      this.hasApprovePermission = reqPerms.some((p: string) => {
        const lp = p.toLowerCase();
        return lp.includes('transfer') || lp.includes('trnasfer');
      });
    } catch (e) {
      console.error('Error checking permissions:', e);
      this.hasShipPermission = true;
      this.hasReceivePermission = true;
      this.hasApprovePermission = true;
    }
  }

  // Status CSS mapper helper
  getStatusClass(status: string): string {
    const s = (status || '').toLowerCase();
    if (s === 'received' || s === 'delivered' || s === 'approved') {
      return 'bg-emerald/10 text-emerald font-semibold px-3 py-1 rounded-full text-xs flex items-center gap-1';
    } else if (s === 'draft' || s === 'pending' || s === 'pending pickup') {
      return 'bg-yellow/10 text-yellow font-semibold px-3 py-1 rounded-full text-xs flex items-center gap-1';
    } else if (s === 'rejected') {
      return 'bg-red-bright/10 text-red font-semibold px-3 py-1 rounded-full text-xs flex items-center gap-1';
    } else {
      return 'bg-blue-light text-blue font-semibold px-3 py-1 rounded-full text-xs flex items-center gap-1';
    }
  }

  // Date formatter helper
  formatDate(dateStr: string): string {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const month = months[d.getMonth()];
      const day = d.getDate();
      const year = d.getFullYear();
      let hours = d.getHours();
      const minutes = d.getMinutes().toString().padStart(2, '0');
      const ampm = hours >= 12 ? 'PM' : 'AM';
      hours = hours % 12;
      hours = hours ? hours : 12;
      return `${month} ${day}, ${year}, ${hours}:${minutes} ${ampm}`;
    } catch (e) {
      return dateStr;
    }
  }
}
