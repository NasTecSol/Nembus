import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { of, Subscription } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { environment } from '../../../../../environments/environment';
import { AuthService } from '../../../../core/services/auth.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { StockCountService, StockCountLine, CreateStockCountPayload } from '../../../../core/services/stock-count.service';

interface MethodologyOption {
  id: string;
  name: string;
  badge: string;
  badgeClass: string;
  description: string;
  icon: string;
}

export interface StorageLocationItem {
  id: number;
  name: string;
  code?: string;
  location_type?: string;
  store_id?: number;
  is_active?: boolean;
  skuCount?: number;
}

interface UserStaff {
  id: number;
  name: string;
  email?: string;
  role?: string;
  initials: string;
  color: string;
}

interface UpcomingRunItem {
  runNumber: number;
  title: string;
  subtitle: string;
  dateStr: string;
  isActive: boolean;
}

@Component({
  selector: 'app-create-count',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './create-count.component.html',
  styleUrl: './create-count.component.scss'
})
export class CreateCountComponent implements OnInit, OnDestroy {
  submenuId = 39;
  submenuName = 'Create Count';
  submenuCode = 'create_count';

  private readonly apiUrl = environment.baseUrl;
  currentUserId: number = 1;
  currentOrgId: number = 1;

  // Session ID & Header
  countNumber: string = '';
  sessionBadge: string = 'DRAFT-782';
  isSubmitting: boolean = false;
  isSavingDraft: boolean = false;

  // Methodology Mode (Step 01)
  countType: string = 'cyclic';
  methodologyOptions: MethodologyOption[] = [
    {
      id: 'full',
      name: 'Full Physical Count (Wall-to-Wall)',
      badge: 'Comprehensive',
      badgeClass: 'bg-primary/10 text-primary border border-primary/20',
      description: 'Complete baseline audit across all bins and SKUs. Requires full depot freeze; suspends in-transit dispatches.',
      icon: 'fas fa-boxes-stacked'
    },
    {
      id: 'cyclic',
      name: 'Cyclic / ABC Analysis Count',
      badge: 'Recommended',
      badgeClass: 'bg-selectedobj/10 text-selectedobj border border-selectedobj/30',
      description: 'Continuous rotational auditing weighted by turnover velocity (Class A: High-value, Class B: Mid, Class C: Low).',
      icon: 'fas fa-rotate'
    },
    {
      id: 'blind',
      name: 'Blind Count (System Masked)',
      badge: 'Strict Audit',
      badgeClass: 'bg-purple/10 text-purple border border-purple/20',
      description: 'Hides expected book counts from counter handhelds to eliminate confirmation bias. Enforces recount on variance.',
      icon: 'fas fa-eye-slash'
    },
    {
      id: 'spot',
      name: 'Spot / Discrepancy Check',
      badge: 'Fast Execution',
      badgeClass: 'bg-emerald/10 text-emerald border border-emerald/20',
      description: 'Targeted snapshot check for suspect bins, pick-face shortages, shrink investigations, or damaged stock audits.',
      icon: 'fas fa-bullseye'
    }
  ];

  // Scope & Partitioning (Step 02)
  stores: any[] = [];
  selectedStoreId: number | null = null;
  storageLocations: StorageLocationItem[] = [];
  selectedStorageLocationId: number | null = null;
  partitionMode: 'entire' | 'aisles' | 'category' = 'aisles';
  
  // Selected Storage Location Partition IDs
  selectedPartitionIds: number[] = [];
  customPartitionTags: Array<{ id: string; name: string; skuCount: number }> = [];
  newPartitionInput: string = '';
  isAddingPartition: boolean = false;
  isLocationPickerDropdownOpen: boolean = false;
  
  excludeInTransit: boolean = true;
  autoFreeze: boolean = true;
  isLoadingStores: boolean = false;
  isLoadingLocations: boolean = false;

  // Schedule & Recurrence (Step 03)
  executionMode: 'immediate' | 'scheduled' | 'recurring' = 'recurring';
  
  // Scheduled One-Time options
  scheduledDate: string = '';
  scheduledTime: string = '08:00';
  preCountCutoffMinutes: number = 120;
  
  // Recurring Cadence options
  recurrenceFrequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' = 'weekly';
  recurrenceDayOfWeek: string = 'monday';
  recurrenceTime: string = '06:00';
  monthlyOption: 'first_day' | '15th_day' | 'last_day' | 'specific_day' = 'first_day';
  monthlySpecificDay: number = 1;
  
  // Cadence Termination options
  cadenceTermination: 'no_end_date' | 'after_occurrences' | 'specific_date' = 'no_end_date';
  terminationOccurrences: number = 12;
  cadenceEndDate: string = '';
  peakSeasonFreeze: boolean = true;
  
  // Status (planned or in_progress)
  status: string = 'planned';

  // Team Allocation (Step 04)
  countedBy: number | null = null;
  supervisorName: string = '';
  supervisorRole: string = 'Warehouse Staff';
  usersList: UserStaff[] = [];
  isSupervisorModalOpen: boolean = false;
  assignedCounters: UserStaff[] = [];
  isAssignCounterModalOpen: boolean = false;
  scannerEnforced: boolean = true;
  dualCounterThreshold: boolean = true;

  // Line Items / Item Simulator
  lines: StockCountLine[] = [];
  showLinesSection: boolean = true;
  searchLineQuery: string = '';
  uomOptions: any[] = [];
  isManualAddModalOpen: boolean = false;
  isLoadingProducts: boolean = false;
  storeProducts: any[] = [];
  catalogSearchResults: any[] = [];
  isSearchingCatalog = false;
  catalogSearchError = '';
  selectedAuditLine: StockCountLine | null = null;
  private selectedLines = new Set<StockCountLine>();

  get selectedCountLines(): StockCountLine[] {
    return this.lines.filter(line => this.selectedLines.has(line));
  }

  isLineSelected(line: StockCountLine): boolean {
    return this.selectedLines.has(line);
  }

  toggleLineSelection(line: StockCountLine): void {
    if (this.selectedLines.has(line)) this.selectedLines.delete(line);
    else this.selectedLines.add(line);
  }

  get allLinesSelected(): boolean {
    return this.lines.length > 0 && this.selectedCountLines.length === this.lines.length;
  }

  get someLinesSelected(): boolean {
    return this.selectedCountLines.length > 0 && !this.allLinesSelected;
  }

  toggleAllLines(): void {
    if (this.allLinesSelected) this.selectedLines.clear();
    else this.selectedLines = new Set(this.lines);
  }
  private catalogSearchTimer?: ReturnType<typeof setTimeout>;
  private catalogSearchSubscription?: Subscription;

  ngOnDestroy(): void {
    this.resetCatalogSearch();
  }

  private resetCatalogSearch(): void {
    clearTimeout(this.catalogSearchTimer);
    this.catalogSearchSubscription?.unsubscribe();
    this.catalogSearchResults = [];
    this.isSearchingCatalog = false;
    this.catalogSearchError = '';
  }

  private extractCatalogProducts(res: any): any[] {
    const data = res?.data ?? res;
    if (Array.isArray(data)) return data;
    const products = data?.data ?? data?.products ?? data?.items;
    return Array.isArray(products) ? products : [];
  }

  private normalizeCatalogProduct(p: any): any {
    const product = p.product ?? {};
    const pack = p.package_n_price?.[0] ?? {};
    const id = Number(p.product_id ?? product.id ?? p.id);
    const inventory = Array.isArray(p.inventory)
      ? p.inventory.filter((inv: any) => Number(inv.store_id) === Number(this.selectedStoreId))
      : [];
    const stock = inventory.length ? inventory.reduce((sum: number, inv: any) => sum + Number(inv.quantity_on_hand ?? 0), 0) : 0;
    const name = [p.name, p.product_name, product.name, product.product_name, pack.product_name, p.title]
      .find(value => typeof value === 'string' && value.trim());
    return {
      ...p,
      id,
      name: name?.trim() || `Product #${id}`,
      sku: p.sku || p.product_sku || product.sku || p.code || p.barcode || pack.barcodes?.[0] || `SKU-${id}`,
      quantity_on_hand: p.quantity_on_hand ?? p.stock ?? p.current_stock ?? p.quantity ?? stock,
      uom_id: p.uom_id ?? p.base_uom_id ?? product.base_uom_id ?? pack.uom_id,
      uom_name: p.uom_name || p.uom_code || p.base_uom_name || pack.uom_name,
      unit_cost: p.unit_cost ?? p.cost_price ?? p.cost ?? product.cost_price ?? p.effective_price ?? p.retailPrice ?? 0
    };
  }

  onCatalogSearchInput(): void {
    this.resetCatalogSearch();
    const term = this.searchLineQuery.trim();
    if (!term || !this.selectedStoreId) return;
    this.isSearchingCatalog = true;
    this.catalogSearchTimer = setTimeout(() => {
      const params = new HttpParams()
        .set('organization_id', String(this.currentOrgId))
        .set('q', term)
        .set('limit', '100')
        .set('offset', '0');
      this.catalogSearchSubscription = this.http.get<any>(`${this.apiUrl}/api/products/master-catalog/search`, { params }).subscribe({
        next: res => {
          this.catalogSearchResults = this.extractCatalogProducts(res)
            .map(p => this.normalizeCatalogProduct(p)).filter(p => p.id > 0);
          this.isSearchingCatalog = false;
        },
        error: () => {
          this.isSearchingCatalog = false;
          this.catalogSearchError = 'Could not search products. Please try again.';
        }
      });
    }, 300);
  }

  selectCatalogProduct(product: any): void {
    const storeProduct = this.storeProducts.find(p => p.id === product.id &&
      (p.product_variant_id ?? null) === (product.product_variant_id ?? null));
    const lineProduct = storeProduct ? { ...product, ...storeProduct } : product;
    let line = this.lines.find(l => l.product_id === product.id &&
      l.product_variant_id === (product.product_variant_id ?? null));
    if (!line) {
      line = this.createCatalogLine(lineProduct);
      this.lines.unshift(line);
    } else {
      line.product_name = product.name;
      line.product_sku = product.sku;
    }
    this.selectedAuditLine = line;
    this.selectedLines.add(line);
    this.searchLineQuery = '';
    this.resetCatalogSearch();
  }

  // Manual Line Item Form State
  newLineItem: {
    product_id: number | null;
    product_name: string;
    product_sku: string;
    product_variant_id: number | null;
    storage_location_id: number | null;
    uom_id: number | null;
    system_quantity: number;
    expected_quantity: number;
    counted_quantity: number;
    unit_cost: number;
    batch_number: string;
    serial_number: string;
  } = {
    product_id: null,
    product_name: '',
    product_sku: '',
    product_variant_id: null,
    storage_location_id: null,
    uom_id: null,
    system_quantity: 0,
    expected_quantity: 0,
    counted_quantity: 0,
    unit_cost: 0,
    batch_number: '',
    serial_number: ''
  };

  // Pre-Count PDF Preview Modal
  isPreviewPdfOpen: boolean = false;

  constructor(
    private router: Router,
    private http: HttpClient,
    private authService: AuthService,
    private toastyService: ToastyService,
    private stockCountService: StockCountService
  ) {}

  ngOnInit(): void {
    const decoded = this.authService.getDecodedToken();
    this.currentUserId = Number(decoded?.['user_id'] ?? decoded?.['userId'] ?? 1);
    this.currentOrgId = this.authService.getOrganizationId();
    this.countedBy = this.currentUserId;

    // Set default scheduled date to today
    const today = new Date();
    this.scheduledDate = today.toISOString().split('T')[0];
    
    // Set default end date to 3 months from now
    const futureDate = new Date();
    futureDate.setMonth(futureDate.getMonth() + 3);
    this.cadenceEndDate = futureDate.toISOString().split('T')[0];

    // Generate initial session identifier
    this.generateNewSessionId();

    // Fetch initial datasets from live APIs
    this.fetchStores();
    this.fetchUoms();
    this.fetchUsers();
  }

  // Generate session code
  generateNewSessionId(): void {
    this.countNumber = this.stockCountService.generateCountNumber();
    const randNum = Math.floor(100 + Math.random() * 900);
    this.sessionBadge = `DRAFT-${randNum}`;
  }

  // Fetch active stores via GET /api/stores
  fetchStores(): void {
    this.isLoadingStores = true;
    this.http.get<any>(`${this.apiUrl}/api/stores`).subscribe({
      next: (res) => {
        const list = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
        this.stores = list.filter((s: any) => s?.id && s?.is_active !== false);
        this.isLoadingStores = false;
        if (this.stores.length > 0) {
          this.selectedStoreId = this.stores[0].id;
          this.onStoreChange();
        } else {
          this.selectedStoreId = null;
        }
      },
      error: (err) => {
        console.error('Error fetching stores:', err);
        this.isLoadingStores = false;
        this.stores = [];
        this.selectedStoreId = null;
        this.toastyService.error('Failed to load stores from server.', 'Error');
      }
    });
  }

  // On store selected: fetch storage locations and products for that store
  onStoreChange(): void {
    this.searchLineQuery = '';
    this.resetCatalogSearch();
    this.selectedAuditLine = null;
    this.lines = [];
    this.selectedLines.clear();
    if (!this.selectedStoreId) {
      this.storageLocations = [];
      this.selectedStorageLocationId = null;
      this.selectedPartitionIds = [];
      this.lines = [];
      return;
    }
    this.fetchStorageLocations(this.selectedStoreId);
    this.fetchStoreProducts(this.selectedStoreId);
  }

  // Fetch storage locations for store via GET /api/stores/{storeId}/storage-locations
  fetchStorageLocations(storeId: number): void {
    this.isLoadingLocations = true;
    const url = `${this.apiUrl}/api/stores/${storeId}/storage-locations`;

    this.http.get<any>(url).pipe(
      catchError((err) => {
        console.warn(`GET ${url} failed:`, err);
        return of({ data: [] });
      })
    ).subscribe({
      next: (res) => {
        const list: any[] = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
        
        // Filter by store_id if returned from global list
        const filteredList = list.filter((loc: any) => {
          if (loc.store_id !== undefined && loc.store_id !== null) {
            return Number(loc.store_id) === Number(storeId);
          }
          return true;
        });

        this.storageLocations = (filteredList.length > 0 ? filteredList : list).map((loc: any, index: number) => ({
          id: loc.id,
          name: loc.name || `Location ${loc.code || loc.id}`,
          code: loc.code || `LOC-${String(index + 1).padStart(2, '0')}`,
          location_type: loc.location_type || 'Zone / Aisle',
          store_id: loc.store_id || storeId,
          is_active: loc.is_active !== false,
          skuCount: loc.sku_count || loc.items_count || 0
        }));

        this.isLoadingLocations = false;

        if (this.storageLocations.length > 0) {
          this.selectedStorageLocationId = this.storageLocations[0].id;
          this.newLineItem.storage_location_id = this.selectedStorageLocationId;
          // Bind all locations by default or first batch
          this.selectedPartitionIds = this.storageLocations.map(l => l.id);
        } else {
          this.selectedStorageLocationId = null;
          this.selectedPartitionIds = [];
        }
      },
      error: (err) => {
        console.error('Failed to load storage locations:', err);
        this.isLoadingLocations = false;
        this.storageLocations = [];
        this.selectedStorageLocationId = null;
        this.selectedPartitionIds = [];
      }
    });
  }

  // Fetch active UOMs via GET /api/uoms/active
  fetchUoms(): void {
    this.http.get<any>(`${this.apiUrl}/api/uoms/active`).pipe(
      catchError(() => this.http.get<any>(`${this.apiUrl}/api/uoms`)),
      catchError((err) => {
        console.error('Failed to fetch UOMs', err);
        return of({ data: [] });
      })
    ).subscribe({
      next: (res) => {
        this.uomOptions = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
        if (this.uomOptions.length > 0 && !this.newLineItem.uom_id) {
          this.newLineItem.uom_id = this.uomOptions[0].id;
        }
      }
    });
  }

  // Fetch users for supervisor & counter squad via GET /api/users
  fetchUsers(): void {
    this.http.get<any>(`${this.apiUrl}/api/users`).pipe(
      catchError((err) => {
        console.warn('Failed to fetch users list:', err);
        return of({ data: [] });
      })
    ).subscribe({
      next: (res) => {
        const list = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
        this.usersList = list.map((u: any) => ({
          id: u.id,
          name: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.username || `User #${u.id}`,
          email: u.email || '',
          role: u.role_name || u.role || 'Warehouse Staff',
          initials: this.getInitials(u.first_name, u.last_name, u.username),
          color: this.getRandomUserColor(u.id)
        }));
        
        const current = this.usersList.find(u => u.id === this.currentUserId);
        if (current) {
          this.countedBy = current.id;
          this.supervisorName = current.name;
          this.supervisorRole = current.role || 'Warehouse Staff';
        } else if (this.usersList.length > 0) {
          this.countedBy = this.usersList[0].id;
          this.supervisorName = this.usersList[0].name;
          this.supervisorRole = this.usersList[0].role || 'Warehouse Staff';
        }

        // Set default counter squad if users exist
        if (this.usersList.length > 1) {
          this.assignedCounters = this.usersList.slice(1, Math.min(4, this.usersList.length));
        } else {
          this.assignedCounters = [];
        }
      },
      error: (err) => {
        console.error('Failed to load users:', err);
        this.usersList = [];
        this.assignedCounters = [];
      }
    });
  }

  // Fetch store products via GET /api/pos/stores/{storeId}/products
  fetchStoreProducts(storeId: number): void {
    this.isLoadingProducts = true;
    this.http.get<any>(`${this.apiUrl}/api/pos/stores/${storeId}/products`).pipe(
      catchError(() => this.http.get<any>(`${this.apiUrl}/api/products/master-catalog`, {
        params: new HttpParams().set('organization_id', String(this.currentOrgId)).set('limit', '100').set('offset', '0')
      })),
      catchError((err) => {
        console.error('Failed to fetch store products:', err);
        return of({ data: [] });
      })
    ).subscribe({
      next: (res) => {
        if (Number(this.selectedStoreId) !== Number(storeId)) return;
        this.storeProducts = this.extractCatalogProducts(res)
          .map(p => this.normalizeCatalogProduct(p)).filter(p => p.id > 0);
        this.isLoadingProducts = false;
        
        // Auto-populate first batch of lines from the real catalog if lines is currently empty
        if (this.lines.length === 0 && this.storeProducts.length > 0) {
          this.populateFromStoreCatalog(false);
        }
      },
      error: () => {
        this.storeProducts = [];
        this.isLoadingProducts = false;
      }
    });
  }

  // Populate lines directly from the real store product catalog
  populateFromStoreCatalog(showToast: boolean = true): void {
    if (!this.storeProducts || this.storeProducts.length === 0) {
      if (showToast) {
        this.toastyService.info('No products found in store catalog to populate.', 'Store Catalog Empty');
      }
      return;
    }

    this.lines = this.storeProducts.slice(0, 20).map((p: any, idx: number) => this.createCatalogLine(p, idx));
    this.selectedLines.clear();
    this.selectedAuditLine = null;
    if (showToast) {
      this.toastyService.success(`Loaded ${this.lines.length} items from store inventory into audit lines.`, 'Items Populated');
    }
  }

  private createCatalogLine(p: any, idx: number = 0): StockCountLine {
      const sysQty = Number(p.quantity_on_hand ?? p.stock ?? p.current_stock ?? p.quantity ?? 0);
      const cost = Number(p.unit_cost ?? p.cost_price ?? p.cost ?? 0);
      const uomId = p.uom_id || (p.package_n_price?.[0]?.uom_id) || (this.uomOptions[0]?.id ?? 1);
      const uomName = p.uom_name || (p.package_n_price?.[0]?.uom_name) || (this.uomOptions[0]?.name ?? 'PCS');

      // Pick a location from the store's storage locations
      const loc = this.storageLocations.length > 0 
        ? this.storageLocations[idx % this.storageLocations.length] 
        : { id: this.selectedStorageLocationId || 1, name: this.getSelectedLocationName() };

      return {
        product_id: p.id || p.product_id,
        product_name: p.name || p.title || `Product #${p.id}`,
        product_sku: p.sku || p.code || p.barcode || `SKU-${p.id}`,
        product_variant_id: p.product_variant_id || null,
        storage_location_id: loc.id,
        storage_location_name: loc.name,
        uom_id: uomId,
        uom_name: uomName,
        system_quantity: sysQty,
        expected_quantity: sysQty,
        counted_quantity: sysQty,
        variance: 0,
        variance_value: 0,
        unit_cost: cost,
        batch_number: p.batch_number || '',
        serial_number: p.serial_number || '',
        counted_at: new Date().toISOString(),
        metadata: {},
        velocity_class: idx % 3 === 0 ? 'A' : (idx % 2 === 0 ? 'B' : 'C')
      };
  }

  // Helper to recalculate line variance
  updateLineVariance(line: StockCountLine): void {
    const counted = Number(line.counted_quantity) || 0;
    const sys = Number(line.system_quantity) || 0;
    line.counted_quantity = counted;
    line.variance = counted - sys;
    const unitCost = Number(line.unit_cost) || 0;
    line.variance_value = Number((line.variance * unitCost).toFixed(2));
    line.counted_at = new Date().toISOString();
  }

  // Remove line
  removeLine(line: StockCountLine): void {
    const index = this.lines.indexOf(line);
    if (index >= 0) this.lines.splice(index, 1);
    this.selectedLines.delete(line);
    if (this.selectedAuditLine === line) this.selectedAuditLine = null;
  }

  // Clear lines
  clearAllLines(): void {
    this.lines = [];
    this.selectedLines.clear();
    this.selectedAuditLine = null;
  }

  // Open manual add modal
  openAddLineModal(): void {
    this.newLineItem = {
      product_id: null,
      product_name: '',
      product_sku: '',
      product_variant_id: null,
      storage_location_id: this.selectedStorageLocationId || (this.storageLocations[0]?.id ?? null),
      uom_id: this.uomOptions[0]?.id || null,
      system_quantity: 0,
      expected_quantity: 0,
      counted_quantity: 0,
      unit_cost: 0,
      batch_number: '',
      serial_number: ''
    };
    this.isManualAddModalOpen = true;
  }

  // Submit manual add
  submitAddLine(): void {
    if (!this.newLineItem.product_name.trim() && !this.newLineItem.product_sku.trim()) {
      this.toastyService.error('Please enter product name or SKU.', 'Validation Error');
      return;
    }

    const uomFound = this.uomOptions.find(u => u.id === this.newLineItem.uom_id);
    const locFound = this.storageLocations.find(l => l.id === this.newLineItem.storage_location_id);
    const sysQty = Number(this.newLineItem.system_quantity) || 0;
    const countedQty = Number(this.newLineItem.counted_quantity) || 0;
    const variance = countedQty - sysQty;
    const unitCost = Number(this.newLineItem.unit_cost) || 0;

    const line: StockCountLine = {
      product_id: this.newLineItem.product_id || Math.floor(1000 + Math.random() * 9000),
      product_name: this.newLineItem.product_name.trim() || 'Custom Product Item',
      product_sku: this.newLineItem.product_sku.trim() || `SKU-${Date.now().toString().slice(-4)}`,
      product_variant_id: this.newLineItem.product_variant_id || null,
      storage_location_id: Number(this.newLineItem.storage_location_id || this.selectedStorageLocationId || 1),
      storage_location_name: locFound ? (locFound.name || locFound.code) : this.getSelectedLocationName(),
      uom_id: Number(this.newLineItem.uom_id || 1),
      uom_name: uomFound ? (uomFound.name || uomFound.code) : 'PCS',
      system_quantity: sysQty,
      expected_quantity: Number(this.newLineItem.expected_quantity) || sysQty,
      counted_quantity: countedQty,
      variance: variance,
      variance_value: Number((variance * unitCost).toFixed(2)),
      unit_cost: unitCost,
      batch_number: this.newLineItem.batch_number || '',
      serial_number: this.newLineItem.serial_number || '',
      counted_at: new Date().toISOString(),
      metadata: {},
      velocity_class: 'B'
    };

    this.lines.unshift(line);
    this.selectedLines.add(line);
    this.isManualAddModalOpen = false;
    this.toastyService.success(`Added ${line.product_name} to audit lines.`, 'Item Added');
  }

  // Storage Location Partition Management (Zone/Rack filters)
  get boundStorageLocations(): StorageLocationItem[] {
    if (this.partitionMode === 'entire') {
      return this.storageLocations;
    }
    return this.storageLocations.filter(loc => this.selectedPartitionIds.includes(loc.id));
  }

  get availableUnselectedLocations(): StorageLocationItem[] {
    return this.storageLocations.filter(loc => !this.selectedPartitionIds.includes(loc.id));
  }

  toggleStorageLocationPartition(locId: number): void {
    const idx = this.selectedPartitionIds.indexOf(locId);
    if (idx >= 0) {
      this.selectedPartitionIds.splice(idx, 1);
    } else {
      this.selectedPartitionIds.push(locId);
    }
  }

  addLocationToPartition(locId: number): void {
    if (!this.selectedPartitionIds.includes(locId)) {
      this.selectedPartitionIds.push(locId);
    }
    this.isLocationPickerDropdownOpen = false;
  }

  removeLocationFromPartition(locId: number): void {
    this.selectedPartitionIds = this.selectedPartitionIds.filter(id => id !== locId);
  }

  // Custom partition tag additions
  addCustomPartition(): void {
    if (!this.newPartitionInput.trim()) return;
    this.customPartitionTags.push({
      id: `custom-${Date.now()}`,
      name: this.newPartitionInput.trim(),
      skuCount: 0
    });
    this.newPartitionInput = '';
    this.isAddingPartition = false;
  }

  removeCustomPartition(index: number): void {
    this.customPartitionTags.splice(index, 1);
  }

  // Select supervisor
  selectSupervisor(user: UserStaff): void {
    this.countedBy = user.id;
    this.supervisorName = user.name;
    this.supervisorRole = user.role || 'Warehouse Supervisor';
    this.isSupervisorModalOpen = false;
  }

  // Toggle counter in squad
  toggleCounterInSquad(user: UserStaff): void {
    const idx = this.assignedCounters.findIndex(c => c.id === user.id);
    if (idx >= 0) {
      this.assignedCounters.splice(idx, 1);
    } else {
      this.assignedCounters.push(user);
    }
  }

  isCounterAssigned(userId: number): boolean {
    return this.assignedCounters.some(c => c.id === userId);
  }

  // Formatted summary of cadence
  get formattedCadenceSummary(): string {
    if (this.executionMode === 'immediate') {
      return 'Immediate Execution (Starts upon submission)';
    }
    if (this.executionMode === 'scheduled') {
      return `One-Time Scheduled: ${this.scheduledDate} at ${this.scheduledTime}`;
    }
    // Recurring
    let freqStr = '';
    if (this.recurrenceFrequency === 'daily') {
      freqStr = `Daily at ${this.recurrenceTime}`;
    } else if (this.recurrenceFrequency === 'weekly') {
      freqStr = `Weekly on ${this.capitalize(this.recurrenceDayOfWeek)}s at ${this.recurrenceTime}`;
    } else if (this.recurrenceFrequency === 'biweekly') {
      freqStr = `Bi-Weekly on ${this.capitalize(this.recurrenceDayOfWeek)}s at ${this.recurrenceTime}`;
    } else if (this.recurrenceFrequency === 'monthly') {
      const optMap: any = {
        first_day: '1st Day of Month',
        '15th_day': '15th Day of Month',
        last_day: 'Last Day of Month',
        specific_day: `Day ${this.monthlySpecificDay} of Month`
      };
      freqStr = `Monthly (${optMap[this.monthlyOption]}) at ${this.recurrenceTime}`;
    }

    if (this.cadenceTermination === 'no_end_date') {
      freqStr += ' (Continuous Rolling)';
    } else if (this.cadenceTermination === 'after_occurrences') {
      freqStr += ` (Ends after ${this.terminationOccurrences} cycles)`;
    } else if (this.cadenceTermination === 'specific_date' && this.cadenceEndDate) {
      freqStr += ` (Ends on ${this.cadenceEndDate})`;
    }

    return freqStr;
  }

  // Generate dynamic upcoming runs based on real schedule configuration
  get upcomingRuns(): UpcomingRunItem[] {
    const runs: UpcomingRunItem[] = [];
    const baseDate = this.scheduledDate ? new Date(this.scheduledDate) : new Date();

    if (this.executionMode === 'immediate') {
      runs.push({
        runNumber: 1,
        title: 'Run #1 (Initiating Now)',
        subtitle: `${this.getSelectedLocationName()} - Active Immediate`,
        dateStr: 'Immediate',
        isActive: true
      });
      return runs;
    }

    if (this.executionMode === 'scheduled') {
      runs.push({
        runNumber: 1,
        title: 'Run #1 (Scheduled One-Time)',
        subtitle: `${this.getSelectedLocationName()} (${this.scheduledTime})`,
        dateStr: this.formatShortDate(baseDate),
        isActive: true
      });
      return runs;
    }

    // Recurring Schedule runs calculation
    for (let i = 0; i < 4; i++) {
      const d = new Date(baseDate);
      if (this.recurrenceFrequency === 'daily') {
        d.setDate(baseDate.getDate() + i);
      } else if (this.recurrenceFrequency === 'weekly') {
        d.setDate(baseDate.getDate() + i * 7);
      } else if (this.recurrenceFrequency === 'biweekly') {
        d.setDate(baseDate.getDate() + i * 14);
      } else if (this.recurrenceFrequency === 'monthly') {
        d.setMonth(baseDate.getMonth() + i);
      }

      // Check if past termination date or occurrences
      if (this.cadenceTermination === 'after_occurrences' && i >= this.terminationOccurrences) {
        break;
      }
      if (this.cadenceTermination === 'specific_date' && this.cadenceEndDate) {
        const endDate = new Date(this.cadenceEndDate);
        if (d > endDate) break;
      }

      const locName = this.storageLocations[i % Math.max(1, this.storageLocations.length)]?.name || this.getSelectedLocationName();

      runs.push({
        runNumber: i + 1,
        title: i === 0 ? 'Run #1 (Initiating)' : `Run #${i + 1} Scheduled`,
        subtitle: `${locName} (${this.recurrenceTime})`,
        dateStr: this.formatShortDate(d),
        isActive: i === 0
      });
    }

    return runs;
  }

  // Getters for live sidebar metrics
  get boundLocationsCount(): number {
    if (this.partitionMode === 'entire') {
      return this.storageLocations.length;
    }
    return this.selectedPartitionIds.length + this.customPartitionTags.length;
  }

  get eligibleSkusCount(): number {
    return this.selectedCountLines.length;
  }

  get bookValueAudited(): number {
    return this.selectedCountLines.reduce((sum, l) => sum + (l.system_quantity * (l.unit_cost || 0)), 0);
  }

  get totalVariance(): number {
    return this.selectedCountLines.reduce((sum, l) => sum + l.variance, 0);
  }

  get totalVarianceValue(): number {
    return this.selectedCountLines.reduce((sum, l) => sum + l.variance_value, 0);
  }

  get estimatedCountTime(): string {
    const count = this.selectedCountLines.length;
    if (count === 0) return '0h 00m';
    const hours = (count / 57);
    const h = Math.floor(hours);
    const m = Math.round((hours - h) * 60);
    return `${h}h ${m}m (~57 SKUs/hr)`;
  }

  get freezeBoundaryText(): string {
    if (this.partitionMode === 'entire') return 'Full Facility Depot Freeze';
    if (this.boundStorageLocations.length > 0) {
      const first = this.boundStorageLocations[0];
      return `Partial (${first.code || first.name} only)`;
    }
    return 'None';
  }

  get maskExpectedText(): string {
    return this.countType === 'blind' ? 'Yes (Blind Count Active)' : 'No (Standard Guide)';
  }

  getSelectedLocationName(): string {
    const found = this.storageLocations.find(l => l.id === this.selectedStorageLocationId);
    return found ? (found.name || found.code || `Location #${found.id}`) : 'No Location Selected';
  }

  getSelectedStoreName(): string {
    const found = this.stores.find(s => s.id === this.selectedStoreId);
    return found ? (found.name || `Store #${found.id}`) : 'No Store Selected';
  }

  formatCurrency(value: number): string {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
  }

  formatShortDate(d: Date): string {
    if (!d || isNaN(d.getTime())) return '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[d.getMonth()]} ${String(d.getDate()).padStart(2, '0')}`;
  }

  private capitalize(s: string): string {
    if (!s) return '';
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  // Helper initials generator
  private getInitials(first?: string, last?: string, username?: string): string {
    if (first && last) {
      return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
    }
    if (username) {
      return username.slice(0, 2).toUpperCase();
    }
    return 'WH';
  }

  private getRandomUserColor(id: number): string {
    const colors = ['bg-selectedobj', 'bg-emerald', 'bg-primary', 'bg-purple', 'bg-orange'];
    return colors[id % colors.length];
  }

  // Filtered lines for display
  get filteredLines(): StockCountLine[] {
    if (!this.searchLineQuery.trim()) return this.lines;
    const q = this.searchLineQuery.toLowerCase();
    return this.lines.filter(l => 
      (l.product_name && l.product_name.toLowerCase().includes(q)) ||
      (l.product_sku && l.product_sku.toLowerCase().includes(q)) ||
      (l.batch_number && l.batch_number.toLowerCase().includes(q)) ||
      (l.serial_number && l.serial_number.toLowerCase().includes(q)) ||
      (l.storage_location_name && l.storage_location_name.toLowerCase().includes(q))
    );
  }

  // SUBMISSION LOGIC: Schedule & Initiate Count
  onInitiateCount(): void {
    if (this.selectedCountLines.length === 0) {
      this.toastyService.error('Please select at least one audit line item.', 'Validation Error');
      return;
    }
    if (!this.countNumber.trim()) {
      this.toastyService.error('Session Count Number is required.', 'Validation Error');
      return;
    }

    if (!this.selectedStoreId) {
      this.toastyService.error('Please select a Target Store / Facility.', 'Validation Error');
      return;
    }

    if (!this.countedBy) {
      this.toastyService.error('Please assign a Primary Count Supervisor.', 'Validation Error');
      return;
    }

    if (!this.scheduledDate) {
      this.toastyService.error('Please select a Scheduled Date.', 'Validation Error');
      return;
    }

    if (this.executionMode === 'recurring' && this.cadenceTermination === 'specific_date' && !this.cadenceEndDate) {
      this.toastyService.error('Please select a Cadence End Date.', 'Validation Error');
      return;
    }

    // Collect bound partition names
    const partitionNames = this.boundStorageLocations.map(l => l.name).concat(this.customPartitionTags.map(c => c.name));

    // Build payload matching exact required schema
    const payload: CreateStockCountPayload = {
      count_number: this.countNumber.trim(),
      count_type: this.countType,
      counted_by: Number(this.countedBy),
      lines: this.selectedCountLines.map(line => ({
        batch_number: line.batch_number || '',
        counted_at: line.counted_at || new Date().toISOString(),
        counted_quantity: null,
        expected_quantity: Number(line.expected_quantity),
        metadata: line.metadata || {},
        product_id: Number(line.product_id),
        product_variant_id: line.product_variant_id ? Number(line.product_variant_id) : null,
        serial_number: line.serial_number || '',
        storage_location_id: Number(line.storage_location_id || this.selectedStorageLocationId || 1),
        system_quantity: Number(line.system_quantity),
        uom_id: Number(line.uom_id || 1),
        variance: Number(line.variance),
        variance_value: Number(line.variance_value)
      })),
      metadata: {
        execution_mode: this.executionMode,
        scheduled_time: this.executionMode === 'scheduled' ? this.scheduledTime : null,
        recurrence_frequency: this.executionMode === 'recurring' ? this.recurrenceFrequency : null,
        recurrence_day_of_week: (this.executionMode === 'recurring' && (this.recurrenceFrequency === 'weekly' || this.recurrenceFrequency === 'biweekly')) ? this.recurrenceDayOfWeek : null,
        recurrence_time: this.executionMode === 'recurring' ? this.recurrenceTime : null,
        monthly_option: (this.executionMode === 'recurring' && this.recurrenceFrequency === 'monthly') ? this.monthlyOption : null,
        monthly_specific_day: (this.executionMode === 'recurring' && this.recurrenceFrequency === 'monthly' && this.monthlyOption === 'specific_day') ? this.monthlySpecificDay : null,
        cadence_termination: this.executionMode === 'recurring' ? this.cadenceTermination : null,
        termination_occurrences: (this.executionMode === 'recurring' && this.cadenceTermination === 'after_occurrences') ? this.terminationOccurrences : null,
        cadence_end_date: (this.executionMode === 'recurring' && this.cadenceTermination === 'specific_date') ? this.cadenceEndDate : null,
        pre_count_cutoff_minutes: this.preCountCutoffMinutes,
        peak_season_freeze: this.peakSeasonFreeze,
        partition_mode: this.partitionMode,
        partitions: partitionNames,
        storage_location_ids: this.selectedPartitionIds,
        exclude_in_transit: this.excludeInTransit,
        auto_freeze: this.autoFreeze,
        scanner_enforced: this.scannerEnforced,
        dual_counter_threshold: this.dualCounterThreshold,
        counter_squad_ids: this.assignedCounters.map(c => c.id)
      },
      scheduled_date: this.scheduledDate,
      status: this.executionMode === 'immediate' ? 'in_progress' : 'planned',
      storage_location_id: Number(this.selectedStorageLocationId || 1),
      store_id: Number(this.selectedStoreId)
    };

    this.isSubmitting = true;

    this.stockCountService.createStockCount(payload).subscribe({
      next: (res) => {
        this.isSubmitting = false;
        if (res && (res.statusCode === 200 || res.statusCode === 201 || res.status === 200 || res.data)) {
          this.toastyService.success(
            `Stock Count ${this.countNumber} has been successfully created!`,
            'Count Initiated'
          );
          this.router.navigate(['/inventory/counts/list']);
        } else {
          this.toastyService.error(
            'Unexpected response while initiating the stock count.',
            'Initiation Error'
          );
        }
      },
      error: (err) => {
        this.isSubmitting = false;
        console.error('Failed to create stock count:', err);
        const errMsg = err?.error?.message || err?.message || 'Failed to initiate stock count. Please check server connection.';
        this.toastyService.error(errMsg, 'Initiation Error');
      }
    });
  }

  // Save Draft action
  onSaveDraft(): void {
    this.status = 'planned';
    this.isSavingDraft = true;

    const payload: CreateStockCountPayload = {
      count_number: this.countNumber.trim(),
      count_type: this.countType,
      counted_by: Number(this.countedBy || 1),
      lines: this.selectedCountLines.map(line => ({
        batch_number: line.batch_number || '',
        counted_at: line.counted_at || new Date().toISOString(),
        counted_quantity: null,
        expected_quantity: Number(line.expected_quantity),
        metadata: line.metadata || {},
        product_id: Number(line.product_id),
        product_variant_id: line.product_variant_id ? Number(line.product_variant_id) : null,
        serial_number: line.serial_number || '',
        storage_location_id: Number(line.storage_location_id || this.selectedStorageLocationId || 1),
        system_quantity: Number(line.system_quantity),
        uom_id: Number(line.uom_id || 1),
        variance: Number(line.variance),
        variance_value: Number(line.variance_value)
      })),
      metadata: {
        draft: true,
        execution_mode: this.executionMode,
        partition_mode: this.partitionMode,
        storage_location_ids: this.selectedPartitionIds
      },
      scheduled_date: this.scheduledDate,
      status: 'planned',
      storage_location_id: Number(this.selectedStorageLocationId || 1),
      store_id: Number(this.selectedStoreId || 1)
    };

    this.stockCountService.createStockCount(payload).subscribe({
      next: () => {
        this.isSavingDraft = false;
        this.toastyService.success(`Count draft ${this.countNumber} saved.`, 'Draft Saved');
      },
      error: (err) => {
        this.isSavingDraft = false;
        const errMsg = err?.error?.message || err?.message || 'Failed to save stock count draft.';
        this.toastyService.error(errMsg, 'Draft Save Failed');
      }
    });
  }

  // Discard draft
  onDiscardDraft(): void {
    if (confirm('Are you sure you want to discard this stock count setup? All unsaved settings will be reset.')) {
      this.generateNewSessionId();
      this.clearAllLines();
      if (this.selectedStoreId) {
        this.fetchStoreProducts(this.selectedStoreId);
      }
      this.toastyService.info('Stock count configuration reset.', 'Draft Discarded');
    }
  }

  // Print Pre-Count Manifest / PDF
  openPreCountPreview(): void {
    this.isPreviewPdfOpen = true;
  }

  closePreCountPreview(): void {
    this.isPreviewPdfOpen = false;
  }

  triggerPrint(): void {
    window.print();
  }

  // Scroll to Item Simulator
  scrollToItems(): void {
    this.showLinesSection = true;
    setTimeout(() => {
      const el = document.getElementById('audit-lines-section');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
      }
    }, 100);
  }
}
