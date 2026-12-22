import { CommonModule } from "@angular/common";
import { Component, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { HttpClient } from "@angular/common/http";
import { environment } from "../../../../../environments/environment";
import { ToastrService } from "ngx-toastr";
import { Router } from "@angular/router";
import { ERP_UI_KIT } from "../../../../shared/ui-kit";

interface StorageLocation {
  id?: number;
  store_id: number;
  name: string;
  code: string;
  location_type?: string;
  aisle?: string;
  shelf?: string;
  bin?: string;
  is_active: boolean;
  metadata?: any;
  created_at?: string;
  updated_at?: string;
}

interface Store {
  id: number;
  name: string;
  code: string;
  is_active: boolean;
}

@Component({
  selector: 'app-location-list',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule, ...ERP_UI_KIT],
  templateUrl: './location-list.component.html',
  styleUrl: './location-list.component.scss'
})
export class LocationListComponent {
  submenuId = 19;
  submenuName = 'Location List';
  submenuCode = 'location_list';
  private apiUrl = environment.baseUrl;

  // Data
  public storageLocations: StorageLocation[] = [];
  public stores: Store[] = [];
  public filteredStorageLocations: StorageLocation[] = [];

  // UI State
  public loading: boolean = false;
  public actionMenuOpen: number | null = null;
  public confirmDeleteLocation: StorageLocation | null = null;
  public showViewModal: boolean = false;
  public showEditModal: boolean = false;
  public selectedLocation: StorageLocation | null = null;

  // Edit form data
  public editFormData: StorageLocation = {
    store_id: 0,
    name: '',
    code: '',
    location_type: 'shelf',
    aisle: '',
    shelf: '',
    bin: '',
    is_active: true,
    metadata: {}
  };

  // Filters
  public searchQuery: string = '';
  public selectedStoreId: number | null = null;
  public filterStatus: string = 'all';
  public filterLocationType: string = 'all';

  constructor(
    private http: HttpClient,
    private toasty: ToastrService,
    private router: Router
  ) {}

  async ngOnInit(): Promise<void> {
    await this.loadStores();
    await this.fetchStorageLocations();
  }

  /**
   * Load all stores for the dropdown filter
   */
  async loadStores(): Promise<void> {
    try {
      const url = `${this.apiUrl}/api/stores`;
      const response: any = await this.http.get(url).toPromise();

      if (Array.isArray(response)) {
        this.stores = response;
      } else if (response.data && Array.isArray(response.data)) {
        this.stores = response.data;
      }

      // Filter only active stores
      this.stores = this.stores.filter(store => store.is_active);

      console.log('✅ Stores loaded:', this.stores.length);
    } catch (error) {
      console.error('❌ Error loading stores:', error);
      this.toasty.error('Failed to load stores');
    }
  }

  /**
   * Fetch storage locations based on selected store
   * If no store selected, fetch all locations
   */
  async fetchStorageLocations(): Promise<void> {
    this.loading = true;

    try {
      let url: string;

      if (this.selectedStoreId) {
        // Fetch locations for specific store
        url = `${this.apiUrl}/api/stores/${this.selectedStoreId}/storage-locations`;
      } else {
        // Fetch all locations
        url = `${this.apiUrl}/api/storage-locations`;
      }

      console.log('🔵 Fetching storage locations from:', url);

      const response: any = await this.http.get(url).toPromise();

      if (Array.isArray(response)) {
        this.storageLocations = response;
      } else if (response.data && Array.isArray(response.data)) {
        this.storageLocations = response.data;
      }

      console.log('✅ Storage locations loaded:', this.storageLocations.length);

      this.applyFilters();
    } catch (error) {
      console.error('❌ Error fetching storage locations:', error);
      this.toasty.error('Failed to load storage locations');
      this.storageLocations = [];
      this.filteredStorageLocations = [];
    } finally {
      this.loading = false;
    }
  }

  /**
   * Handle store filter change
   */
  onStoreFilterChange(): void {
    this.fetchStorageLocations();
  }

  /**
   * Apply all filters to the storage locations list
   */
  applyFilters(): void {
    let filtered = [...this.storageLocations];

    // Search filter
    if (this.searchQuery.trim()) {
      const query = this.searchQuery.toLowerCase();
      filtered = filtered.filter(location =>
        location.name?.toLowerCase().includes(query) ||
        location.code?.toLowerCase().includes(query) ||
        location.aisle?.toLowerCase().includes(query) ||
        location.shelf?.toLowerCase().includes(query) ||
        location.bin?.toLowerCase().includes(query)
      );
    }

    // Status filter
    if (this.filterStatus === 'active') {
      filtered = filtered.filter(location => location.is_active);
    } else if (this.filterStatus === 'inactive') {
      filtered = filtered.filter(location => !location.is_active);
    }

    // Location type filter
    if (this.filterLocationType !== 'all') {
      filtered = filtered.filter(location => location.location_type === this.filterLocationType);
    }

    this.filteredStorageLocations = filtered;
  }

  /**
   * Get store name by ID
   */
  getStoreName(storeId: number): string {
    const store = this.stores.find(s => s.id === storeId);
    return store?.name || 'Unknown Store';
  }

  /**
   * Get store code by ID
   */
  getStoreCode(storeId: number): string {
    const store = this.stores.find(s => s.id === storeId);
    return store?.code || '';
  }

  /**
   * Toggle dropdown menu for a location
   */
  toggleDropdown(locationId: number): void {
    if (this.actionMenuOpen === locationId) {
      this.actionMenuOpen = null;
    } else {
      this.actionMenuOpen = locationId;
    }
  }

  /**
   * Check if dropdown is open for a location
   */
  isDropdownOpen(locationId: number): boolean {
    return this.actionMenuOpen === locationId;
  }

  /**
   * Close dropdown menu
   */
  closeDropdown(): void {
    this.actionMenuOpen = null;
  }

  /**
   * Navigate to add storage location page
   */
  navigateToAddStorageLocation(): void {
    this.router.navigate(['/stores/locations/new']);
  }

  /**
   * Navigate to edit storage location page
   */
  navigateToEditLocation(location: StorageLocation): void {
    this.closeDropdown();
    this.selectedLocation = location;
    this.editFormData = {
      ...location,
      aisle: location.aisle || '',
      shelf: location.shelf || '',
      bin: location.bin || '',
      location_type: location.location_type || 'shelf'
    };
    this.showEditModal = true;
  }

  /**
   * Close edit modal
   */
  closeEditModal(): void {
    this.showEditModal = false;
    this.selectedLocation = null;
    this.editFormData = {
      store_id: 0,
      name: '',
      code: '',
      location_type: 'shelf',
      aisle: '',
      shelf: '',
      bin: '',
      is_active: true,
      metadata: {}
    };
  }

  /**
   * Check if edit form is valid
   */
  isEditFormValid(): boolean {
    return !!(
      this.editFormData.name &&
      this.editFormData.code &&
      this.editFormData.store_id
    );
  }

  /**
   * Save edited location
   */
  async saveEditedLocation(): Promise<void> {
    if (!this.isEditFormValid() || !this.selectedLocation) {
      this.toasty.error('Please fill in all required fields');
      return;
    }

    try {
      const url = `${this.apiUrl}/api/storage-locations/${this.selectedLocation.id}`;
      
      const payload = {
        name: this.editFormData.name,
        code: this.editFormData.code,
        location_type: this.editFormData.location_type,
        aisle: this.editFormData.aisle || null,
        shelf: this.editFormData.shelf || null,
        bin: this.editFormData.bin || null,
        is_active: this.editFormData.is_active,
        metadata: this.editFormData.metadata || {}
      };

      console.log('🔵 Updating storage location:', payload);

      const response: any = await this.http.put(url, payload).toPromise();

      this.toasty.success('Storage location updated successfully');

      // Update in local array
const index = this.storageLocations.findIndex(
  loc => loc.id === this.selectedLocation?.id
);

if (index > -1) {
  const normalizedPayload = {
    ...payload,
    aisle: payload.aisle ?? undefined,
    shelf: payload.shelf ?? undefined,
    bin: payload.bin ?? undefined
  };

  this.storageLocations[index] = {
    ...this.storageLocations[index],
    ...normalizedPayload
  };
}

      this.applyFilters();
      this.closeEditModal();

      console.log('✅ Storage location updated successfully');
    } catch (error: any) {
      console.error('❌ Error updating storage location:', error);
      const errorMessage = error.error?.message || error.message || 'Failed to update storage location';
      this.toasty.error(errorMessage);
    }
  }

  /**
   * View location details
   */
  viewLocationDetails(location: StorageLocation): void {
    this.closeDropdown();
    this.selectedLocation = location;
    this.showViewModal = true;
  }

  /**
   * Close view modal
   */
  closeViewModal(): void {
    this.showViewModal = false;
    this.selectedLocation = null;
  }

  /**
   * Open delete confirmation modal
   */
  deleteLocation(location: StorageLocation): void {
    this.closeDropdown();
    this.confirmDeleteLocation = location;
  }

  /**
   * Perform the actual delete operation
   */
  async performDelete(): Promise<void> {
    if (!this.confirmDeleteLocation) return;

    const locationId = this.confirmDeleteLocation.id;
    const locationName = this.confirmDeleteLocation.name;

    try {
      const url = `${this.apiUrl}/api/storage-locations/${locationId}`;
      
      console.log('🔵 Deleting storage location:', locationId);
      
      await this.http.delete(url).toPromise();

      this.toasty.success(`Storage location "${locationName}" deleted successfully`);
      
      // Remove from local array
      this.storageLocations = this.storageLocations.filter(loc => loc.id !== locationId);
      this.applyFilters();

      console.log('✅ Storage location deleted successfully');
    } catch (error: any) {
      console.error('❌ Error deleting storage location:', error);
      const errorMessage = error.error?.message || error.message || 'Failed to delete storage location';
      this.toasty.error(errorMessage);
    } finally {
      this.confirmDeleteLocation = null;
    }
  }

  /**
   * Export storage locations data
   */
  onExport(): void {
    try {
      // Prepare data for export
      const exportData = this.filteredStorageLocations.map(location => ({
        Code: location.code,
        Name: location.name,
        Store: this.getStoreName(location.store_id),
        'Store Code': this.getStoreCode(location.store_id),
        Type: location.location_type || 'N/A',
        Aisle: location.aisle || '',
        Shelf: location.shelf || '',
        Bin: location.bin || '',
        Status: location.is_active ? 'Active' : 'Inactive',
        'Created At': location.created_at ? new Date(location.created_at).toLocaleDateString() : ''
      }));

      // Convert to CSV
      const headers = Object.keys(exportData[0] || {});
      const csv = [
        headers.join(','),
        ...exportData.map(row => 
          headers.map(header => {
            const value = row[header as keyof typeof row];
            // Escape commas and quotes in values
            return typeof value === 'string' && (value.includes(',') || value.includes('"'))
              ? `"${value.replace(/"/g, '""')}"`
              : value;
          }).join(',')
        )
      ].join('\n');

      // Create and download file
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      
      link.setAttribute('href', url);
      link.setAttribute('download', `storage-locations-${new Date().toISOString().split('T')[0]}.csv`);
      link.style.visibility = 'hidden';
      
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      this.toasty.success('Storage locations exported successfully');
    } catch (error) {
      console.error('❌ Error exporting data:', error);
      this.toasty.error('Failed to export data');
    }
  }

  /**
   * Watch for search query changes
   */
  ngDoCheck(): void {
    // Apply filters when search query changes
    // Note: In production, you might want to use a debounce here
    if (this.searchQuery !== undefined) {
      this.applyFilters();
    }
  }
}