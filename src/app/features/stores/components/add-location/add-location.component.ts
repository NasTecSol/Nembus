import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { environment } from '../../../../../environments/environment';

interface Store {
  id: number;
  name: string;
  code: string;
  is_active: boolean;
}

interface StorageLocationData {
  store_id: number | null;
  name: string;
  code: string;
  location_type: string;
  aisle: string;
  shelf: string;
  bin: string;
  is_active: boolean;
  metadata: {
    capacity?: number | null;
    weight_limit?: number | null;
    temperature_zone?: string;
    notes?: string;
  };
}

@Component({
  selector: 'app-add-location',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './add-location.component.html',
  styleUrl: './add-location.component.scss'
})
export class AddLocationComponent implements OnInit {
  submenuId = 20;
  submenuName = 'Add Location';
  submenuCode = 'add_location';

  private apiUrl = environment.baseUrl;

  // Data
  public stores: Store[] = [];
  public isLoadingStores: boolean = false;
  public isSubmitting: boolean = false;

  // Form Data
  public locationData: StorageLocationData = {
    store_id: null,
    name: '',
    code: '',
    location_type: 'shelf',
    aisle: '',
    shelf: '',
    bin: '',
    is_active: true,
    metadata: {
      capacity: null,
      weight_limit: null,
      temperature_zone: '',
      notes: ''
    }
  };

  constructor(
    private http: HttpClient,
    private router: Router,
    private toasty: ToastrService
  ) {}

  async ngOnInit(): Promise<void> {
    await this.loadStores();
  }

  /**
   * Load all active stores for the dropdown
   */
  async loadStores(): Promise<void> {
    this.isLoadingStores = true;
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
    } finally {
      this.isLoadingStores = false;
    }
  }

  /**
   * Validate if form can be submitted
   */
  get canCreateLocation(): boolean {
    return !!(
      this.locationData.store_id &&
      this.locationData.code &&
      this.locationData.name &&
      this.locationData.location_type
    );
  }

  /**
   * Create storage location
   */
  async createStorageLocation(): Promise<void> {
    if (!this.canCreateLocation || this.isSubmitting) {
      this.toasty.error('Please fill in all required fields');
      return;
    }

    this.isSubmitting = true;

    try {
      const url = `${this.apiUrl}/api/storage-locations`;

      // Prepare payload
      const payload = {
        store_id: Number(this.locationData.store_id),
        name: this.locationData.name,
        code: this.locationData.code,
        location_type: this.locationData.location_type,
        aisle: this.locationData.aisle || null,
        shelf: this.locationData.shelf || null,
        bin: this.locationData.bin || null,
        is_active: this.locationData.is_active,
        metadata: {
          ...(this.locationData.metadata.capacity && { capacity: this.locationData.metadata.capacity }),
          ...(this.locationData.metadata.weight_limit && { weight_limit: this.locationData.metadata.weight_limit }),
          ...(this.locationData.metadata.temperature_zone && { temperature_zone: this.locationData.metadata.temperature_zone }),
          ...(this.locationData.metadata.notes && { notes: this.locationData.metadata.notes })
        }
      };

      console.log('🔵 Creating storage location with payload:', JSON.stringify(payload, null, 2));

      const response: any = await this.http.post(url, payload).toPromise();

      console.log('✅ Storage location created successfully:', response);

      this.toasty.success('Storage location created successfully');

      // Navigate back to locations list
      this.router.navigate(['/stores/locations']);

    } catch (error: any) {
      console.error('❌ Error creating storage location:', error);
      const errorMessage = error.error?.message || error.message || 'Failed to create storage location';
      this.toasty.error(errorMessage);
    } finally {
      this.isSubmitting = false;
    }
  }

  /**
   * Cancel and navigate back
   */
  cancel(): void {
    this.router.navigate(['/stores/locations']);
  }

  /**
   * Reset form
   */
  resetForm(): void {
    this.locationData = {
      store_id: null,
      name: '',
      code: '',
      location_type: 'shelf',
      aisle: '',
      shelf: '',
      bin: '',
      is_active: true,
      metadata: {
        capacity: null,
        weight_limit: null,
        temperature_zone: '',
        notes: ''
      }
    };
  }
}