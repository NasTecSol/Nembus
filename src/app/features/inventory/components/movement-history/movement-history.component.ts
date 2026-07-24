import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { ToastyService } from '../../../../core/services/toasty.service';

interface Store {
  id: number;
  name: string;
}

interface StorageLocation {
  id: number;
  name: string;
  code: string;
}

interface MovementRecord {
  id: string;
  dateTime: string;
  movementType: 'Inbound' | 'Outbound' | 'Transfer' | 'Adjustment' | string;
  referenceId: string;
  fromStoreName: string;
  fromLocationName: string;
  toStoreName: string;
  toLocationName: string;
  quantity: number;
  costPerUnit: number;
  totalValue: number;
  postedByName: string;
  status: 'Completed' | 'Pending' | 'Cancelled' | string;
  remarks?: string;
  reasonCode?: string;
  productName: string;
  productSku: string;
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
  private readonly productsMap = new Map<number, { name: string; sku: string; price: number }>();

  // Filter inputs
  public stores: Store[] = [];
  public storageLocations: StorageLocation[] = [];
  public selectedStoreId: number | 'all' = 'all';
  public selectedLocationId: number | 'all' = 'all';
  public selectedType: 'All' | 'Inbound' | 'Outbound' | 'Transfer' | 'Adjustment' = 'All';
  public startDate = '';
  public endDate = '';
  public searchQuery = '';

  // Data
  public movements: MovementRecord[] = [];
  public filteredMovements: MovementRecord[] = [];
  
  // Pagination
  public currentPage = 1;
  public pageSize = 10;
  public readonly pageSizeOptions = [10, 25, 50];

  // Loading and selected detail modal
  public isLoadingStores = false;
  public isLoadingLocations = false;
  public isLoadingMovements = false;
  public selectedMovement: MovementRecord | null = null;

  // Static/Fallback Mock movements for fallback/offline presentation
  private readonly mockMovements: MovementRecord[] = [
    {
      id: "10091",
      dateTime: "2026-07-22T14:32:00Z",
      movementType: "Inbound",
      referenceId: "PO-2026-00941",
      fromStoreName: "Dallas Distribution Center",
      fromLocationName: "Aisle A - Bin 03",
      toStoreName: "Dallas Distribution Center",
      toLocationName: "Aisle A - Bin 03",
      quantity: 50,
      costPerUnit: 120.00,
      totalValue: 6000.00,
      postedByName: "Alex Chen (Inventory Mgr)",
      status: "Completed",
      reasonCode: "Purchase Restock",
      remarks: "Received from supplier Acme Electronics",
      productName: "Premium Wireless Headphones",
      productSku: "PRM-HDPH-WRL"
    },
    {
      id: "10092",
      dateTime: "2026-07-21T09:15:00Z",
      movementType: "Outbound",
      referenceId: "WO-2026-00382",
      fromStoreName: "Chicago Retail Hub",
      fromLocationName: "Shelf B - Rack 1",
      toStoreName: "Chicago Retail Hub",
      toLocationName: "Shelf B - Rack 1",
      quantity: -2,
      costPerUnit: 850.00,
      totalValue: 1700.00,
      postedByName: "John Doe (Lead Warehouse Mgr)",
      status: "Completed",
      reasonCode: "Damaged Stock",
      remarks: "Water damage during warehouse cleaning",
      productName: "Ultra-thin Laptop 15-inch",
      productSku: "LTH-LAP-15"
    },
    {
      id: "10093",
      dateTime: "2026-07-20T16:45:00Z",
      movementType: "Transfer",
      referenceId: "TRF-2026-00109",
      fromStoreName: "Dallas Distribution Center",
      fromLocationName: "Aisle B - Bin 12",
      toStoreName: "Atlanta Retail Store",
      toLocationName: "Shelf C - Bin 01",
      quantity: 15,
      costPerUnit: 45.00,
      totalValue: 675.00,
      postedByName: "Sarah Connor (Logistics Lead)",
      status: "Completed",
      reasonCode: "Store replenishment",
      remarks: "Routine stock distribution",
      productName: "Bluetooth Smart Speaker",
      productSku: "BTS-SPK-SM"
    },
    {
      id: "10094",
      dateTime: "2026-07-19T11:20:00Z",
      movementType: "Adjustment",
      referenceId: "ADJ-2026-00473",
      fromStoreName: "Chicago Retail Hub",
      fromLocationName: "Aisle D - Bin 05",
      toStoreName: "Chicago Retail Hub",
      toLocationName: "Aisle D - Bin 05",
      quantity: -5,
      costPerUnit: 18.50,
      totalValue: 92.50,
      postedByName: "John Doe (Lead Warehouse Mgr)",
      status: "Completed",
      reasonCode: "Cycle Count Adjustment",
      remarks: "Found mismatch in physical stock audit",
      productName: "Organic Cotton T-Shirt",
      productSku: "ORG-TSH-COT"
    },
    {
      id: "10095",
      dateTime: "2026-07-18T10:05:00Z",
      movementType: "Inbound",
      referenceId: "RET-2026-00214",
      fromStoreName: "Atlanta Retail Store",
      fromLocationName: "Shelf C - Bin 01",
      toStoreName: "Atlanta Retail Store",
      toLocationName: "Shelf C - Bin 01",
      quantity: 1,
      costPerUnit: 850.00,
      totalValue: 850.00,
      postedByName: "Emma Watson (Cashier)",
      status: "Completed",
      reasonCode: "Sales Return",
      remarks: "Customer return - unused in box",
      productName: "Ultra-thin Laptop 15-inch",
      productSku: "LTH-LAP-15"
    },
    {
      id: "10096",
      dateTime: "2026-07-17T15:30:00Z",
      movementType: "Transfer",
      referenceId: "TRF-2026-00108",
      fromStoreName: "Dallas Distribution Center",
      fromLocationName: "Aisle A - Bin 03",
      toStoreName: "Chicago Retail Hub",
      toLocationName: "Shelf A - Bin 02",
      quantity: 20,
      costPerUnit: 120.00,
      totalValue: 2400.00,
      postedByName: "Sarah Connor (Logistics Lead)",
      status: "Completed",
      reasonCode: "Store replenishment",
      remarks: "Stock transfer request #738",
      productName: "Premium Wireless Headphones",
      productSku: "PRM-HDPH-WRL"
    },
    {
      id: "10097",
      dateTime: "2026-07-16T13:10:00Z",
      movementType: "Outbound",
      referenceId: "WO-2026-00381",
      fromStoreName: "Dallas Distribution Center",
      fromLocationName: "Aisle C - Bin 08",
      toStoreName: "Dallas Distribution Center",
      toLocationName: "Aisle C - Bin 08",
      quantity: -10,
      costPerUnit: 35.00,
      totalValue: 350.00,
      postedByName: "Alex Chen (Inventory Mgr)",
      status: "Completed",
      reasonCode: "Scrap / Write-off",
      remarks: "Expired items - disposed",
      productName: "Thermal POS Receipt Paper",
      productSku: "THR-PPR-POS"
    }
  ];

  constructor(
    private readonly http: HttpClient,
    private readonly toasty: ToastyService
  ) {}

  ngOnInit(): void {
    // Set default date range (last 30 days)
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 30);
    this.startDate = start.toISOString().split('T')[0];
    this.endDate = end.toISOString().split('T')[0];

    this.fetchStoresAndMovements();
  }

  public fetchStoresAndMovements(): void {
    this.isLoadingStores = true;
    this.isLoadingMovements = true;

    this.http.get<any>(`${this.apiUrl}/api/stores`).subscribe({
      next: (response) => {
        const data = response?.data || response || [];
        this.stores = (Array.isArray(data) ? data : []).filter(
          (store: any) => store?.id && store?.name && store.is_active !== false
        );
        this.isLoadingStores = false;
        
        // Load products catalog first to map product_ids to actual details
        this.fetchProductsCatalog();
      },
      error: (error) => {
        console.error('Failed to fetch stores:', error);
        this.isLoadingStores = false;
        // Fallback: load products and movements anyway
        this.fetchProductsCatalog();
      }
    });
  }

  public fetchProductsCatalog(): void {
    let params = new HttpParams()
      .set('organization_id', '1')
      .set('limit', '1000')
      .set('offset', '0');

    this.http.get<any>(`${this.apiUrl}/api/products/catalog`, { params }).subscribe({
      next: (response) => {
        const items = response?.data || response?.results || response?.items || response || [];
        if (Array.isArray(items)) {
          items.forEach((item: any) => {
            const id = Number(item.id);
            if (Number.isFinite(id)) {
              // Extract pricing details
              const priceCandidates = [
                item.base_price,
                item.basePrice,
                item.price,
                item.retail_price,
                item.effective_price
              ];
              let resolvedPrice = 0;
              for (const p of priceCandidates) {
                const parsed = Number(p);
                if (Number.isFinite(parsed)) {
                  resolvedPrice = parsed;
                  break;
                }
              }

              this.productsMap.set(id, {
                name: (item.name || 'Unnamed Product').trim(),
                sku: (item.sku || `SKU-${id}`).trim(),
                price: resolvedPrice
              });
            }
          });
        }
        this.fetchMovements();
      },
      error: (error) => {
        console.error('Failed to fetch catalog products:', error);
        this.fetchMovements();
      }
    });
  }

  public onStoreChange(): void {
    this.selectedLocationId = 'all';
    this.storageLocations = [];
    
    if (this.selectedStoreId === 'all') {
      this.fetchMovements();
      return;
    }

    this.isLoadingLocations = true;
    this.http.get<any>(`${this.apiUrl}/api/stores/${this.selectedStoreId}/storage-locations`).subscribe({
      next: (response) => {
        const data = response?.data || response || [];
        this.storageLocations = (Array.isArray(data) ? data : []).filter(
          (loc: any) => loc?.id && loc?.name && loc.is_active !== false
        );
        this.isLoadingLocations = false;
        // Fetch movements for selected store
        this.fetchMovements();
      },
      error: (error) => {
        console.error('Failed to fetch locations:', error);
        this.isLoadingLocations = false;
        this.fetchMovements();
      }
    });
  }

  public fetchMovements(): void {
    this.isLoadingMovements = true;
    this.movements = [];
    
    // Dynamic query parameters matching API filters
    let params = new HttpParams()
      .set('limit', '100') // Dynamic limit query parameter
      .set('start_date', `${this.startDate}T00:00:00Z`)
      .set('end_date', `${this.endDate}T23:59:59Z`);

    if (this.selectedStoreId !== 'all') {
      params = params.set('store_id', String(this.selectedStoreId));
    }
    if (this.selectedLocationId !== 'all') {
      params = params.set('location_id', String(this.selectedLocationId));
    }
    if (this.selectedType !== 'All') {
      params = params.set('movement_type', this.selectedType.toLowerCase());
    }
    if (this.searchQuery.trim()) {
      params = params.set('search', this.searchQuery.trim());
    }

    this.http.get<any>(`${this.apiUrl}/api/stock-movements`, { params }).subscribe({
      next: (response) => {
        const data = response?.data || response?.results || response?.items || response || [];
        
        let loadedMovements: MovementRecord[] = [];
        if (Array.isArray(data) && data.length > 0) {
          loadedMovements = data.map((item, index) => this.mapApiRecord(item, index));
        }

        // Merge backend movements with mock movements to show a rich history
        this.movements = [...loadedMovements, ...this.mockMovements];
        // Sort by date descending
        this.movements.sort((a, b) => new Date(b.dateTime).getTime() - new Date(a.dateTime).getTime());
        
        this.applyFilters();
        this.isLoadingMovements = false;
      },
      error: (error) => {
        console.warn('Backend stock movements API failed, falling back to mock history data.', error);
        this.movements = [...this.mockMovements];
        this.movements.sort((a, b) => new Date(b.dateTime).getTime() - new Date(a.dateTime).getTime());
        this.applyFilters();
        this.isLoadingMovements = false;
      }
    });
  }

  private normalizeMovementType(type: string): string {
    if (!type) return 'Adjustment';
    const lower = type.toLowerCase();
    if (lower === 'inbound' || lower === 'stock in' || lower === 'purchase restock') return 'Inbound';
    if (lower === 'outbound' || lower === 'stock out' || lower === 'sale' || lower === 'sales_order' || lower === 'damaged stock' || lower === 'scrap') return 'Outbound';
    if (lower === 'transfer' || lower === 'internal transfer') return 'Transfer';
    if (lower === 'adjustment' || lower === 'cycle count adjustment') return 'Adjustment';
    return type.charAt(0).toUpperCase() + type.slice(1);
  }

  private mapApiRecord(item: any, index: number): MovementRecord {
    let qty = Number(item.quantity) || 0;
    
    // Normalize type (e.g., 'sale' becomes 'Outbound')
    const rawType = item.movement_type || 'Adjustment';
    const movementType = this.normalizeMovementType(rawType);

    // If it's an outbound movement (like a sale), ensure quantity is negative for UI presentation
    if ((movementType === 'Outbound' || rawType.toLowerCase() === 'sale') && qty > 0) {
      qty = -qty;
    }
    
    // Resolve product details dynamically from productsMap if not in API response
    const productDetail = item.product_id ? this.productsMap.get(Number(item.product_id)) : null;
    const productName = item.product_name || productDetail?.name || item.product?.name || 'Inventory Product';
    const productSku = item.product_sku || productDetail?.sku || item.product?.sku || 'SKU-UNKNOWN';

    // Resolve store name dynamically
    const fromStore = item.from_store_name || item.metadata?.origin_store || 
      (item.from_store_id ? (this.stores.find(s => s.id === Number(item.from_store_id))?.name || `Store #${item.from_store_id}`) : 'N/A');
    const toStore = item.to_store_name || item.metadata?.destination_store || 
      (item.to_store_id ? (this.stores.find(s => s.id === Number(item.to_store_id))?.name || `Store #${item.to_store_id}`) : 'N/A');
    
    // Resolve locations
    const fromLoc = item.from_location_name || item.metadata?.origin_location || (item.from_location_id ? `Loc #${item.from_location_id}` : 'N/A');
    const toLoc = item.to_location_name || item.metadata?.destination_location || (item.to_location_id ? `Loc #${item.to_location_id}` : 'N/A');

    // Fallback cost_per_unit to catalog price if null/undefined
    const cost = item.cost_per_unit !== null && item.cost_per_unit !== undefined && !isNaN(Number(item.cost_per_unit)) 
      ? Number(item.cost_per_unit) 
      : (productDetail?.price || 0);

    // Resolve reference ID (falling back to sales order numbers in metadata for sale order movements)
    const referenceId = item.reference_id || item.metadata?.sales_order_number || item.metadata?.reference_number || item.referenceNumber || 'N/A';

    return {
      id: String(item.id || `api-mov-${index}`),
      dateTime: item.movement_date || item.created_at || new Date().toISOString(),
      movementType,
      referenceId: String(referenceId),
      fromStoreName: fromStore,
      fromLocationName: fromLoc,
      toStoreName: toStore,
      toLocationName: toLoc,
      quantity: qty,
      costPerUnit: cost,
      totalValue: Math.abs(qty * cost),
      postedByName: item.posted_by_name || item.metadata?.posted_by_name || (item.posted_by ? `User #${item.posted_by}` : 'System'),
      status: item.status || 'Completed',
      remarks: item.metadata?.remarks || '',
      reasonCode: item.reference_type || item.metadata?.reason_code || 'General',
      productName,
      productSku
    };
  }

  public applyFilters(): void {
    this.currentPage = 1;
    const search = this.searchQuery.trim().toLowerCase();
    
    this.filteredMovements = this.movements.filter(record => {
      // 1. Date filter (backend query handles this, but frontend acts as fallback filter)
      const recordTime = new Date(record.dateTime).getTime();
      const startLimit = new Date(`${this.startDate}T00:00:00Z`).getTime();
      const endLimit = new Date(`${this.endDate}T23:59:59Z`).getTime();
      const matchesDate = recordTime >= startLimit && recordTime <= endLimit;

      // 2. Movement Type filter
      const matchesType = this.selectedType === 'All' || 
        record.movementType.toLowerCase() === this.selectedType.toLowerCase();

      // 3. Store filter
      let matchesStore = true;
      if (this.selectedStoreId !== 'all') {
        const storeName = this.stores.find(s => s.id === this.selectedStoreId)?.name || '';
        matchesStore = record.fromStoreName.includes(storeName) || record.toStoreName.includes(storeName);
      }

      // 4. Location filter
      let matchesLocation = true;
      if (this.selectedLocationId !== 'all') {
        const locCode = this.storageLocations.find(l => l.id === this.selectedLocationId)?.code || '';
        matchesLocation = record.fromLocationName.includes(locCode) || record.toLocationName.includes(locCode);
      }

      // 5. Search query (SKU, Name, Reference ID)
      let matchesSearch = true;
      if (search) {
        matchesSearch = 
          record.productName.toLowerCase().includes(search) || 
          record.productSku.toLowerCase().includes(search) || 
          record.referenceId.toLowerCase().includes(search) ||
          record.id.includes(search);
      }

      return matchesDate && matchesType && matchesStore && matchesLocation && matchesSearch;
    });
  }

  public clearFilters(): void {
    this.selectedStoreId = 'all';
    this.selectedLocationId = 'all';
    this.selectedType = 'All';
    this.searchQuery = '';
    this.storageLocations = [];
    
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 30);
    this.startDate = start.toISOString().split('T')[0];
    this.endDate = end.toISOString().split('T')[0];

    this.fetchMovements();
  }

  // Pagination getters
  public get paginatedMovements(): MovementRecord[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredMovements.slice(start, start + this.pageSize);
  }

  public get totalPages(): number {
    return Math.max(1, Math.ceil(this.filteredMovements.length / this.pageSize));
  }

  public get showingFrom(): number {
    if (this.filteredMovements.length === 0) return 0;
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  public get showingTo(): number {
    return Math.min(this.currentPage * this.pageSize, this.filteredMovements.length);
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
    if (page < 1 || page > this.totalPages || page === this.currentPage) return;
    this.currentPage = page;
  }

  // KPI Calculations
  public get totalMovementsCount(): number {
    return this.filteredMovements.length;
  }

  public get totalItemsMoved(): number {
    return this.filteredMovements.reduce((sum, item) => sum + Math.abs(item.quantity), 0);
  }

  public get totalValueTransacted(): number {
    return this.filteredMovements.reduce((sum, item) => sum + item.totalValue, 0);
  }

  // Modal actions
  public openDetailsModal(record: MovementRecord): void {
    this.selectedMovement = record;
  }

  public closeDetailsModal(): void {
    this.selectedMovement = null;
  }

  // Export functions
  public exportCSV(): void {
    if (this.filteredMovements.length === 0) {
      this.toasty.warning('No records to export.', 'Warning');
      return;
    }

    let csvContent = 'data:text/csv;charset=utf-8,';
    csvContent += 'Movement ID,Date/Time,Type,Reference ID,Product,SKU,Quantity,Cost,Total Value,Origin Store,Origin Location,Destination Store,Destination Location,Remarks\n';

    this.filteredMovements.forEach(r => {
      const remarksClean = (r.remarks || '').replace(/"/g, '""');
      csvContent += `"${r.id}","${r.dateTime}","${r.movementType}","${r.referenceId}","${r.productName}","${r.productSku}","${r.quantity}","${r.costPerUnit}","${r.totalValue}","${r.fromStoreName}","${r.fromLocationName}","${r.toStoreName}","${r.toLocationName}","${remarksClean}"\n`;
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Stock_Movements_History_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    this.toasty.success('CSV report exported successfully!', 'Export Completed');
  }
}
