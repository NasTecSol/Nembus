import { CommonModule } from "@angular/common";
import { Component, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { AccordionComponent } from "../../../../shared/accordion/accordion.component";
import { countries } from "../../../../utils/country-codes";
import { TranslateModule } from "@ngx-translate/core";
import { HttpClient } from "@angular/common/http";
import { environment } from "../../../../../environments/environment";
import { ToastrService } from "ngx-toastr";
import { PriceCheckQrModalComponent } from "../price-check-qr-modal/price-check-qr-modal.component";

interface Store {
  id: number;
  code: string;
  name: string;
  organization_id: number;
  store_type: string;
  is_warehouse: boolean;
  is_pos_enabled: boolean;
  is_active: boolean;
  timezone: string;
  parent_store_id: number | null;
  metadata: {
    location?: string;
    street_po_box?: string;
    state?: string;
    city?: string;
    address?: string;
    post_code?: string;
    vat_number?: string;
    gln?: string;
    tax_office?: string;
    address_2?: string;
    address_3?: string;
    payment_options?: any[];
    price_lists?: any[];
  };
}

interface StorageLocation {
  id: number;
  code: string;
  name: string;
  location_type: string;
  store_id: number;
  is_active: boolean;
}

interface POSTerminal {
  id: number;
  terminal_code: string;
  terminal_name: string;
  device_id: string;
  store_id: number;
  is_active: boolean;
  metadata?: {
    payment_options?: any[];
  };
}

interface User {
  id: number;
  username: string;
  email: string;
  employee_code?: string;
}

interface Cashier {
  id: number;
  cashier_code: string;
  discount_limit: string | null;
  drawer_limit: string | null;
  is_active: boolean;
  user_id: number;
  assignedUser?: {
    username: string;
    email: string;
    employee_code?: string;
  };
}

@Component({
  selector: "app-storeslist",
  imports: [CommonModule, FormsModule, TranslateModule, AccordionComponent, PriceCheckQrModalComponent],
  templateUrl: "./storeslist.component.html",
})
export class StoreslistComponent implements OnInit {
  private apiUrl = environment.baseUrl;
  isPriceCheckQrModalOpen = false;

  constructor(
    private router: Router,
    private http: HttpClient,
    private toasty: ToastrService
  ) {}

  public get visibleTabs(): string[] {
    if (!this.selectedStore) return ["General"];
    const t = ["General", "Payment Options", "Price Lists"];
    if (this.selectedStore.is_warehouse) {
      t.push("Storage Locations");
    }
    t.push("POS Terminals");
    if (this.selectedStore.is_pos_enabled) {
      t.push("Cashiers");
    }
    t.push("Users", "Settings");
    return t;
  }

  public tabTranslationMap: any = {
    "General": "GENERAL",
    "Payment Options": "PAYMENT_OPTIONS",
    "Price Lists": "PRICE_LISTS",
    "Storage Locations": "STORAGE_LOCATIONS",
    "POS Terminals": "POS_TERMINALS",
    "Cashiers": "CASHIERS",
    "Users": "USERS",
    "Settings": "SETTINGS"
  };

  public activeTab: string = "General";

  public showAddEmployeeForm: boolean = false;

  public countries: any[] = countries;
  public selectedDialCode: string = "+92";
  public phoneNumber: string = "";

  // API Data
  public stores: Store[] = [];
  public selectedStore: Store | null = null;
  public isLoadingStores: boolean = false;

  // Related Data
  public storageLocations: StorageLocation[] = [];
  public posTerminals: POSTerminal[] = [];
  public storeUsers: User[] = [];
  public cashiers: Cashier[] = [];

  // Loading states
  public isLoadingStorageLocations: boolean = false;
  public isLoadingPOSTerminals: boolean = false;
  public isLoadingUsers: boolean = false;
  public isLoadingCashiers: boolean = false;

  // Keep existing dummy data for non-implemented features
  public cashCounters = [
    {
      counterId: "C001",
      name: "Qadsiya Drawer",
      assignedTo: "Aamir",
      shifts: "12am-8am",
    },
    {
      counterId: "C002",
      name: "Qadsiya Drawer",
      assignedTo: "Kashif",
      shifts: "8am-4pm",
    },
  ];

  public shifts = [
    {
      shiftTime: "12am-8am",
      name: "Midnight Shift",
      assignedTo: "Aamir",
      setting: "Automatic",
    },
    {
      shiftTime: "8am-4pm",
      name: "Morning Shift",
      assignedTo: "Kashif",
      setting: "Manual",
    },
  ];

  activeIndex: number | null = null;

  settings = [
    {
      name: "Store Cart Settings",
      itemList: ["On Product Removal, is biometric required?"],
      enabled: true,
      open: false,
    },
    {
      name: "Store Employee Settings",
      itemList: ["On Product Removal, is biometric required?"],
      enabled: false,
      open: false,
    },
  ];

  async ngOnInit(): Promise<void> {
    await this.loadStores();
  }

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

      console.log('✅ Stores loaded:', this.stores.length);

      // Auto-select first store if available
      if (this.stores.length > 0 && !this.selectedStore) {
        await this.selectStore(this.stores[0]);
      }
    } catch (error) {
      console.error('❌ Error loading stores:', error);
      this.toasty.error('Failed to load stores');
      this.stores = [];
    } finally {
      this.isLoadingStores = false;
    }
  }

  async selectStore(store: Store): Promise<void> {
    this.selectedStore = store;
    
    // Reset related data
    this.storageLocations = [];
    this.posTerminals = [];
    this.storeUsers = [];
    this.cashiers = [];

    // Ensure activeTab is valid for the selected store
    if (!this.visibleTabs.includes(this.activeTab)) {
      this.activeTab = "General";
    }

    // Load related data for the selected store
    await this.loadStoreDetails(store.id);
  }

  async loadStoreDetails(storeId: number): Promise<void> {
    // Load storage locations if warehouse
    if (this.selectedStore?.is_warehouse) {
      await this.loadStorageLocations(storeId);
    }

    // Load POS terminals
    await this.loadPOSTerminals(storeId);

    // Load users with access to this store
    await this.loadStoreUsers(storeId);
    // Load cashiers only if POS is enabled
    if (this.selectedStore?.is_pos_enabled) {
      await this.loadCashiers(storeId);
    } else {
      this.cashiers = [];
    }
  }
async loadCashiers(storeId: number): Promise<void> {
    this.isLoadingCashiers = true;
    try {
      const url = `${this.apiUrl}/api/cashiers/store/${storeId}`;
      const response: any = await this.http.get(url).toPromise();

      let data: any[] = [];
      if (Array.isArray(response)) {
        data = response;
      } else if (response.data && Array.isArray(response.data)) {
        data = response.data;
      }

      // Enrich cashiers with user details
      const enrichedCashiers = data.map(cashier => {
        const user = this.storeUsers.find(u => u.id === cashier.user_id);
        return {
          ...cashier,
          assignedUser: user ? {
            username: user.username,
            email: user.email,
            employee_code: user.employee_code
          } : undefined
        };
      });

      this.cashiers = enrichedCashiers;

      // Remove cashier users from the general users list to avoid duplication
      this.storeUsers = this.storeUsers.filter(
        user => !data.some(c => c.user_id === user.id)
      );

      console.log('✅ Cashiers loaded:', this.cashiers.length);
    } catch (error) {
      console.error('❌ Error loading cashiers:', error);
      this.cashiers = [];
    } finally {
      this.isLoadingCashiers = false;
    }
  }
  async loadStorageLocations(storeId: number): Promise<void> {
    this.isLoadingStorageLocations = true;
    try {
      const url = `${this.apiUrl}/api/stores/${storeId}/storage-locations/active`;
      const response: any = await this.http.get(url).toPromise();

      if (Array.isArray(response)) {
        this.storageLocations = response;
      } else if (response.data && Array.isArray(response.data)) {
        this.storageLocations = response.data;
      }

      console.log('✅ Storage locations loaded:', this.storageLocations.length);
    } catch (error) {
      console.error('❌ Error loading storage locations:', error);
      this.storageLocations = [];
    } finally {
      this.isLoadingStorageLocations = false;
    }
  }

  async loadPOSTerminals(storeId: number): Promise<void> {
    this.isLoadingPOSTerminals = true;
    try {
      const url = `${this.apiUrl}/api/pos/stores/${storeId}/terminals`;
      const response: any = await this.http.get(url).toPromise();

      if (Array.isArray(response)) {
        this.posTerminals = response;
      } else if (response.data && Array.isArray(response.data)) {
        this.posTerminals = response.data;
      }

      console.log('✅ POS terminals loaded:', this.posTerminals.length);
    } catch (error) {
      console.error('❌ Error loading POS terminals:', error);
      this.posTerminals = [];
    } finally {
      this.isLoadingPOSTerminals = false;
    }
  }

  async loadStoreUsers(storeId: number): Promise<void> {
    this.isLoadingUsers = true;
    try {
      const url = `${this.apiUrl}/api/users/store/${storeId}`;
      const response: any = await this.http.get(url).toPromise();

      if (Array.isArray(response)) {
        this.storeUsers = response;
      } else if (response.data && Array.isArray(response.data)) {
        this.storeUsers = response.data;
      } else if (response.users && Array.isArray(response.users)) {
        this.storeUsers = response.users;
      }

      console.log('✅ Store users loaded:', this.storeUsers.length);
    } catch (error) {
      console.error('❌ Error loading store users:', error);
      this.storeUsers = [];
    } finally {
      this.isLoadingUsers = false;
    }
  }

  addStore(): void {
    this.router.navigate(["/stores/add-store"]);
  }

  configureStore(): void {
    this.router.navigate(["/stores/config"]);
  }

  setFormActiveTab(tab: string): void {
    this.activeTab = tab;
  }

  onAddEmployeeClick(): void {
    this.showAddEmployeeForm = !this.showAddEmployeeForm;
  }

  // onAddCashClick(): void {
  //   this.showCashForm = !this.showCashForm;
  // }

  // onAddShiftClick(): void {
  //   this.showShiftForm = !this.showShiftForm;
  // }

  toggle(i: number): void {
    this.settings[i].open = !this.settings[i].open;
  }

  // Helper methods for display
  getPaymentOptions(): any[] {
    return this.selectedStore?.metadata?.payment_options || [];
  }

  getPriceLists(): any[] {
    return this.selectedStore?.metadata?.price_lists || [];
  }

  getStoreTypeDisplay(type: string): string {
    const typeMap: { [key: string]: string } = {
      'retail': 'Retail',
      'warehouse': 'Warehouse',
      'wholesale': 'Wholesale',
      'cafe': 'Cafe/Restaurant'
    };
    return typeMap[type] || type;
  }

  async updateStore(): Promise<void> {
    if (!this.selectedStore) {
      this.toasty.error('No store selected');
      return;
    }

    try {
      const url = `${this.apiUrl}/api/stores/${this.selectedStore.id}`;
      const payload = {
        name: this.selectedStore.name,
        store_type: this.selectedStore.store_type,
        is_warehouse: this.selectedStore.is_warehouse,
        is_pos_enabled: this.selectedStore.is_pos_enabled,
        is_active: this.selectedStore.is_active,
        timezone: this.selectedStore.timezone,
        metadata: this.selectedStore.metadata
      };
      await this.http.patch(url, payload).toPromise();
      
      this.toasty.success('Store updated successfully');
      await this.loadStores();
    } catch (error: any) {
      console.error('❌ Error updating store:', error);
      const errorMessage = error.error?.message || error.message || 'Failed to update store';
      this.toasty.error(errorMessage);
    }
  }

  async deleteStore(): Promise<void> {
    if (!this.selectedStore) {
      this.toasty.error('No store selected');
      return;
    }

    if (!confirm(`Are you sure you want to delete store "${this.selectedStore.name}"?`)) {
      return;
    }

    try {
      const url = `${this.apiUrl}/api/stores/${this.selectedStore.id}`;
      await this.http.delete(url).toPromise();
      
      this.toasty.success('Store deleted successfully');
      this.selectedStore = null;
      await this.loadStores();
    } catch (error: any) {
      console.error('❌ Error deleting store:', error);
      const errorMessage = error.error?.message || error.message || 'Failed to delete store';
      this.toasty.error(errorMessage);
    }
  }
}