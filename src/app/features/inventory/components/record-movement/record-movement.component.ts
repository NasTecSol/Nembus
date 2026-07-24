import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { environment } from '../../../../../environments/environment';
import { AuthService } from '../../../../core/services/auth.service';
import { ToastyService } from '../../../../core/services/toasty.service';

interface Store {
  id: number;
  name: string;
  is_active?: boolean;
}

interface StorageLocation {
  id: number;
  store_id: number;
  name: string;
  code: string;
  is_active?: boolean;
}

interface MovementLine {
  id: number;
  sku: string;
  name: string;
  currentStock: number;
  quantity: number;
  uomId: number;
  uomName: string;
  cost: number;
  totalValue: number;
  batchNumber?: string;
  serialNumber?: string;
}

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

  private readonly apiUrl = environment.baseUrl;

  // Form selections
  public stores: Store[] = [];
  public storageLocations: StorageLocation[] = [];
  public destinationStorageLocations: StorageLocation[] = [];
  
  public movementType: 'Inbound' | 'Outbound' | 'Transfer' = 'Inbound';
  public selectedStoreId: number | null = null;
  public selectedLocationId: number | null = null;
  public selectedDestinationStoreId: number | null = null;
  public selectedDestinationLocationId: number | null = null;
  
  public referenceNumber = '';
  public movementDate = '';
  public reasonCode = 'Purchase Restock';
  public remarks = '';

  // Products and lines
  public storeProducts: any[] = [];
  public searchQuery = '';
  public filteredProducts: any[] = [];
  public movementLines: MovementLine[] = [];

  // Loading and error states
  public isLoadingStores = false;
  public isLoadingLocations = false;
  public isLoadingDestinationLocations = false;
  public isLoadingProducts = false;
  public isSubmitting = false;
  public submissionErrorMessage = '';

  constructor(
    private readonly http: HttpClient,
    private readonly auth: AuthService,
    private readonly toasty: ToastyService
  ) {}

  ngOnInit(): void {
    // Set default local time for input datetime-local
    const now = new Date();
    const tzoffset = now.getTimezoneOffset() * 60000;
    this.movementDate = new Date(now.getTime() - tzoffset).toISOString().slice(0, 16);

    this.fetchStores();
    this.generateReferenceNumber();
  }

  // Generate a mock reference number if empty
  public generateReferenceNumber(): void {
    const timestamp = Date.now().toString().slice(-6);
    const random = Math.floor(100 + Math.random() * 900);
    this.referenceNumber = `MOV-${timestamp}-${random}`;
  }

  public get reasonOptions(): string[] {
    if (this.movementType === 'Inbound') {
      return ['Purchase Restock', 'Sales Return', 'Manual Correction'];
    }
    if (this.movementType === 'Outbound') {
      return ['Damaged Stock', 'Scrap / Write-off', 'Sales Delivery', 'Manual Correction'];
    }
    return ['Internal Transfer', 'Store replenishment'];
  }

  public onMovementTypeChange(type: 'Inbound' | 'Outbound' | 'Transfer'): void {
    this.movementType = type;
    this.reasonCode = this.reasonOptions[0];
    this.movementLines = [];
    this.searchQuery = '';
    this.filteredProducts = [];
    
    if (type === 'Transfer') {
      // Set default destination store to second store if available
      if (this.stores.length > 1) {
        const otherStore = this.stores.find(s => s.id !== this.selectedStoreId);
        this.selectedDestinationStoreId = otherStore ? otherStore.id : this.stores[1].id;
        this.onDestinationStoreChange();
      } else {
        this.selectedDestinationStoreId = this.selectedStoreId;
        this.destinationStorageLocations = [...this.storageLocations];
        if (this.destinationStorageLocations.length > 1) {
          this.selectedDestinationLocationId = this.destinationStorageLocations[1].id;
        } else {
          this.selectedDestinationLocationId = this.selectedLocationId;
        }
      }
    }
  }

  public fetchStores(): void {
    this.isLoadingStores = true;
    this.http.get<any>(`${this.apiUrl}/api/stores`).subscribe({
      next: (response) => {
        const data = response?.data || response || [];
        this.stores = (Array.isArray(data) ? data : []).filter(
          (store: any) => store?.id && store?.name && store.is_active !== false
        );
        this.isLoadingStores = false;
        
        if (this.stores.length > 0) {
          this.selectedStoreId = this.stores[0].id;
          this.onStoreChange();
        }
      },
      error: (error) => {
        console.error('Failed to fetch stores:', error);
        this.isLoadingStores = false;
        this.toasty.error('Failed to load stores. Please check server connection.', 'Error');
      }
    });
  }

  public onStoreChange(): void {
    if (!this.selectedStoreId) return;

    this.isLoadingLocations = true;
    this.storageLocations = [];
    this.selectedLocationId = null;

    // Fetch storage locations
    this.http.get<any>(`${this.apiUrl}/api/stores/${this.selectedStoreId}/storage-locations`).subscribe({
      next: (response) => {
        const data = response?.data || response || [];
        this.storageLocations = (Array.isArray(data) ? data : []).filter(
          (loc: any) => loc?.id && loc?.name && loc.is_active !== false
        );
        this.isLoadingLocations = false;
        
        if (this.storageLocations.length > 0) {
          this.selectedLocationId = this.storageLocations[0].id;
        }
      },
      error: (error) => {
        console.error('Failed to fetch storage locations:', error);
        this.isLoadingLocations = false;
      }
    });

    // Fetch products
    this.isLoadingProducts = true;
    this.storeProducts = [];
    this.movementLines = [];
    
    this.http.get<any>(`${this.apiUrl}/api/pos/stores/${this.selectedStoreId}/products`).subscribe({
      next: (response) => {
        this.storeProducts = response?.data || response || [];
        this.isLoadingProducts = false;
      },
      error: (error) => {
        console.error('Failed to fetch store products:', error);
        this.isLoadingProducts = false;
      }
    });
  }

  public onDestinationStoreChange(): void {
    if (!this.selectedDestinationStoreId) return;

    this.isLoadingDestinationLocations = true;
    this.destinationStorageLocations = [];
    this.selectedDestinationLocationId = null;

    this.http.get<any>(`${this.apiUrl}/api/stores/${this.selectedDestinationStoreId}/storage-locations`).subscribe({
      next: (response) => {
        const data = response?.data || response || [];
        this.destinationStorageLocations = (Array.isArray(data) ? data : []).filter(
          (loc: any) => loc?.id && loc?.name && loc.is_active !== false
        );
        this.isLoadingDestinationLocations = false;
        
        if (this.destinationStorageLocations.length > 0) {
          this.selectedDestinationLocationId = this.destinationStorageLocations[0].id;
        }
      },
      error: (error) => {
        console.error('Failed to fetch destination storage locations:', error);
        this.isLoadingDestinationLocations = false;
      }
    });
  }

  public onSearchQueryChange(): void {
    const query = this.searchQuery.trim().toLowerCase();
    if (!query) {
      this.filteredProducts = [];
      return;
    }

    this.filteredProducts = this.storeProducts.filter(p => {
      const name = (p.name || p.product_name || '').toLowerCase();
      const sku = (p.sku || p.barcode || '').toLowerCase();
      return name.includes(query) || sku.includes(query);
    }).slice(0, 8);
  }

  public addProductLine(product: any): void {
    const productId = product.product_id || product.id;
    const existing = this.movementLines.find(line => line.id === productId);
    
    if (existing) {
      existing.quantity++;
      existing.totalValue = existing.quantity * existing.cost;
      this.searchQuery = '';
      this.filteredProducts = [];
      return;
    }

    const uomId = product.uom_id || product.unit_id || product.package_n_price?.[0]?.uom_id || product.package_n_price?.[0]?.unitId || 0;
    const uomName = product.uom_name || product.uom_code || product.package_n_price?.[0]?.uom || 'Units';
    const cost = product.effective_price || product.retail_price || product.package_n_price?.[0]?.price || 0;
    const currentStock = product.quantity_on_hand !== undefined ? product.quantity_on_hand : (product.quantity_available || 0);

    this.movementLines.push({
      id: productId,
      sku: product.sku || product.barcode || `SKU-${productId}`,
      name: product.name || product.product_name || 'Unnamed Product',
      currentStock: currentStock,
      quantity: 1,
      uomId: uomId,
      uomName: uomName,
      cost: cost,
      totalValue: cost
    });

    this.searchQuery = '';
    this.filteredProducts = [];
  }

  public removeProductLine(index: number): void {
    this.movementLines.splice(index, 1);
  }

  public updateLineQuantity(index: number, qty: number): void {
    const line = this.movementLines[index];
    line.quantity = Math.max(1, qty);
    line.totalValue = line.quantity * line.cost;
  }

  public get totalItemsCount(): number {
    return this.movementLines.length;
  }

  public get totalQuantity(): number {
    return this.movementLines.reduce((sum, line) => sum + line.quantity, 0);
  }

  public get totalValueSum(): number {
    return this.movementLines.reduce((sum, line) => sum + line.totalValue, 0);
  }

  public resetForm(): void {
    this.movementLines = [];
    this.remarks = '';
    this.generateReferenceNumber();
    this.searchQuery = '';
    this.filteredProducts = [];
    this.submissionErrorMessage = '';
  }

  private parseReferenceId(): number {
    const direct = Number(this.referenceNumber);
    if (Number.isFinite(direct)) {
      return direct;
    }

    const digitsOnly = Number(
      String(this.referenceNumber).replace(/\D+/g, "")
    );
    return Number.isFinite(digitsOnly) ? digitsOnly : Math.floor(100000 + Math.random() * 900000);
  }

  private getLoggedInUserId(): number {
    const decoded = this.auth.getDecodedToken?.();
    const raw = decoded?.['user_id'] ?? decoded?.['userId'] ?? null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  }

  public onSubmitMovement(): void {
    if (this.isSubmitting) return;
    this.submissionErrorMessage = '';

    if (!this.selectedStoreId || !this.selectedLocationId) {
      this.submissionErrorMessage = 'Please select origin store and storage location.';
      return;
    }

    if (this.movementType === 'Transfer' && (!this.selectedDestinationStoreId || !this.selectedDestinationLocationId)) {
      this.submissionErrorMessage = 'Please select destination store and storage location.';
      return;
    }

    if (this.movementLines.length === 0) {
      this.submissionErrorMessage = 'Please add at least one product line to record.';
      return;
    }

    // Validate quantities
    for (const line of this.movementLines) {
      if (line.quantity <= 0) {
        this.submissionErrorMessage = `Quantity for ${line.name} must be greater than 0.`;
        return;
      }
      if (this.movementType === 'Outbound' && line.quantity > line.currentStock) {
        this.submissionErrorMessage = `Quantity for ${line.name} exceeds available stock (${line.currentStock}).`;
        return;
      }
      if (this.movementType === 'Transfer' && line.quantity > line.currentStock) {
        this.submissionErrorMessage = `Quantity for ${line.name} exceeds available stock (${line.currentStock}).`;
        return;
      }
    }

    const postedBy = this.getLoggedInUserId();
    const referenceId = this.parseReferenceId();
    const movementDateIso = new Date(this.movementDate).toISOString();

    const originStoreName = this.stores.find(s => s.id === this.selectedStoreId)?.name || 'Store';
    const originLocationName = this.storageLocations.find(l => l.id === this.selectedLocationId)?.name || 'Location';
    
    let destStoreName = originStoreName;
    let destLocationName = originLocationName;
    let toStoreId = this.selectedStoreId;
    let toLocationId = this.selectedLocationId;

    if (this.movementType === 'Transfer') {
      toStoreId = this.selectedDestinationStoreId || this.selectedStoreId;
      toLocationId = this.selectedDestinationLocationId || this.selectedLocationId;
      destStoreName = this.stores.find(s => s.id === toStoreId)?.name || 'Store';
      destLocationName = this.destinationStorageLocations.find(l => l.id === toLocationId)?.name || 'Location';
    }

    this.isSubmitting = true;

    // Create movement requests for each line item
    const requests = this.movementLines.map(line => {
      // Inbound quantity is positive, outbound quantity is negative, Transfer is positive to destination and negative from origin
      let finalQty = line.quantity;
      if (this.movementType === 'Outbound') {
        finalQty = -line.quantity;
      }

      const payload = {
        batch_number: line.batchNumber || null,
        cost_per_unit: String(line.cost),
        from_location_id: this.selectedLocationId || 0,
        from_store_id: this.selectedStoreId || 0,
        metadata: {
          remarks: this.remarks || '',
          origin_store: originStoreName,
          destination_store: destStoreName,
          origin_location: originLocationName,
          destination_location: destLocationName,
          reason_code: this.reasonCode,
          movement_mode: 'manual'
        },
        movement_date: movementDateIso,
        movement_type: this.movementType,
        posted_by: postedBy,
        product_id: line.id,
        product_variant_id: null,
        quantity: String(finalQty),
        reference_id: referenceId,
        reference_type: this.reasonCode,
        serial_number: line.serialNumber || null,
        status: 'Completed',
        from_store_name: originStoreName,
        from_location_name: originLocationName,
        to_store_name: destStoreName,
        to_location_name: destLocationName,
        to_location_id: toLocationId || 0,
        to_store_id: toStoreId || 0,
        total_value: String(line.cost * line.quantity),
        uom_id: line.uomId || 0
      };

      return this.http.post(`${this.apiUrl}/api/stock-movements`, payload).pipe(
        catchError(error => {
          console.error(`Failed to submit line item ${line.name}:`, error);
          return of({ error: true, line });
        })
      );
    });

    forkJoin(requests).subscribe({
      next: (results) => {
        const failed = results.filter((res: any) => res?.error);
        
        if (failed.length > 0) {
          const failedNames = failed.map((f: any) => f.line.name).join(', ');
          this.submissionErrorMessage = `Failed to record some items: ${failedNames}. Please try again.`;
          this.toasty.error('Failed to record some stock movement lines.', 'Error');
        } else {
          this.toasty.success('Stock movement recorded successfully!', 'Success');
          this.resetForm();
        }
        this.isSubmitting = false;
      },
      error: (err) => {
        console.error('Submit movements failed:', err);
        this.submissionErrorMessage = 'Network error: Failed to submit movements. Please try again.';
        this.toasty.error('Unable to submit stock movement right now.', 'Error');
        this.isSubmitting = false;
      }
    });
  }
}
