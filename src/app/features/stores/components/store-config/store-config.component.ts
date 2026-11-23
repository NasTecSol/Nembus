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
import { StoreService } from "../../../../core/services/store.service";
import { Subscription } from "rxjs";
import { OnDestroy } from "@angular/core";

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
    draft_settings?: {
      enabled: boolean;
      max_limit: number;
      expiry_hours: number;
    };
    cart_settings?: {
      barcode_only_mode: boolean;
    };
    [key: string]: any;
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
  selector: 'app-store-config',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, AccordionComponent],
  templateUrl: './store-config.component.html',
  styleUrl: './store-config.component.scss'
})
export class StoreConfigComponent implements OnInit, OnDestroy {
  private apiUrl = environment.baseUrl;
  
  private storeSub: Subscription | null = null;
  public originalStoreStr: string = "";
  public hasUnsavedChanges(): boolean {
    return this.selectedStore ? JSON.stringify(this.selectedStore) !== this.originalStoreStr : false;
  }

  submenuId = 18;
  submenuName = 'Store Configuration';
  submenuCode = 'store_config';

  constructor(
    private router: Router,
    private http: HttpClient,
    private toasty: ToastrService,
    private storeService: StoreService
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
  public countries: any[] = countries;

  // API Data
  public stores: Store[] = [];
  public selectedStore: Store | null = null;
  public isLoadingStores: boolean = false;

  // Global Data
  public allPriceLists: any[] = [];
  public allUsers: User[] = [];

  // Form Data for Additions
  public newStorageLocation = {
    code: '',
    name: '',
    location_type: 'shelf',
    is_active: true
  };

  public availablePaymentOptions = [
    { id: 'cash', name: 'Cash', icon: 'fa-money-bill', enabled: false },
    { id: 'card', name: 'Card', icon: 'fa-credit-card', enabled: false },
    { id: 'split_payment', name: 'Split Payment', icon: 'fa-columns', enabled: false },
  ];

  public newPOSTerminal = {
    terminal_code: '',
    terminal_name: '',
    device_id: '',
    is_active: true,
    payment_options: this.availablePaymentOptions.map(po => ({ ...po, enabled: false })),
    has_eft: false,
    eft_mode: 'network' as 'network' | 'serial',
    eft_ip: '192.168.1.100',
    eft_port: '80',
    eft_serial_port: 'COM1',
    eft_baud_rate: 9600,
    eft_tid: '',
    eft_mid: ''
  };

  public newCashier = {
    user_id: null as number | null,
    cashier_code: '',
    drawer_limit: '1000.00',
    discount_limit: '50.00',
    is_active: true
  };

  public userSearchTerm: string = '';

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
    await this.loadAllPriceLists();
    await this.loadAllUsers();
    
    this.storeSub = this.storeService.storeData$.subscribe(async (storeData) => {
      if (storeData) {
        // Fetch full details of the active store
        await this.onStoreSelected(storeData.id);
      }
    });
  }

  ngOnDestroy(): void {
    if (this.storeSub) {
      this.storeSub.unsubscribe();
    }
  }

  async loadAllPriceLists(): Promise<void> {
    try {
      const url = `${this.apiUrl}/api/price-lists/active`;
      const response: any = await this.http.get(url).toPromise();
      if (Array.isArray(response)) {
        this.allPriceLists = response;
      } else if (response.data && Array.isArray(response.data)) {
        this.allPriceLists = response.data;
      }
    } catch (error) {
      console.error('Error loading price lists:', error);
    }
  }

  async loadAllUsers(): Promise<void> {
    try {
      const url = `${this.apiUrl}/api/users`;
      const response: any = await this.http.get(url).toPromise();
      if (Array.isArray(response)) {
        this.allUsers = response;
      } else if (response.data && Array.isArray(response.data)) {
        this.allUsers = response.data;
      }
    } catch (error) {
      console.error('Error loading users:', error);
    }
  }



  async onStoreSelected(storeId: number): Promise<void> {
    this.isLoadingStores = true;
    try {
      const url = `${this.apiUrl}/api/stores/${storeId}`;
      const response: any = await this.http.get(url).toPromise();
      const store = response.data || response;
      if (!store) return;
    
      this.selectedStore = store;
      if (this.selectedStore) {
        if (!this.selectedStore.metadata) {
          this.selectedStore.metadata = {};
        }
        if (!this.selectedStore.metadata.payment_options) {
          this.selectedStore.metadata.payment_options = [];
        }
        if (!this.selectedStore.metadata.price_lists) {
          this.selectedStore.metadata.price_lists = [];
          }
        if (!this.selectedStore.metadata.draft_settings) {
          this.selectedStore.metadata.draft_settings = {
            enabled: false,
            max_limit: 10,
            expiry_hours: 2
          };
        }
        if (!this.selectedStore.metadata.cart_settings) {
          this.selectedStore.metadata.cart_settings = {
            barcode_only_mode: false
          };
        }
      }
    
    // Reset related data
    this.storageLocations = [];
    this.posTerminals = [];
    this.storeUsers = [];
    this.cashiers = [];

    // Ensure activeTab is valid for the selected store
    if (!this.visibleTabs.includes(this.activeTab)) {
      this.activeTab = "General";
    }

    this.originalStoreStr = JSON.stringify(this.selectedStore);

    // Load related data for the selected store
    await this.loadStoreDetails(store.id);
    } catch (error) {
      console.error('Error fetching full store details', error);
      this.toasty.error('Failed to load store configuration');
    } finally {
      this.isLoadingStores = false;
    }
  }

  async loadStoreDetails(storeId: number): Promise<void> {
    if (this.selectedStore?.is_warehouse) {
      await this.loadStorageLocations(storeId);
    }
    await this.loadPOSTerminals(storeId);
    await this.loadStoreUsers(storeId);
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

      const enrichedCashiers = data.map(cashier => {
        const user = this.storeUsers.find(u => u.id === cashier.user_id) || this.allUsers.find(u => u.id === cashier.user_id);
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
    } catch (error) {
      console.error('❌ Error loading store users:', error);
      this.storeUsers = [];
    } finally {
      this.isLoadingUsers = false;
    }
  }

  setFormActiveTab(tab: string): void {
    this.activeTab = tab;
  }

  toggle(i: number): void {
    this.settings[i].open = !this.settings[i].open;
  }

  getPaymentOptions(): any[] {
    return this.selectedStore?.metadata?.payment_options || [];
  }

  getPriceLists(): any[] {
    return this.selectedStore?.metadata?.price_lists || [];
  }

  async updateStore(showToast = true): Promise<void> {
    if (!this.selectedStore) {
      if (showToast) this.toasty.error('No store selected');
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
      this.originalStoreStr = JSON.stringify(this.selectedStore);
      if (showToast) this.toasty.success('Store updated successfully');
      
      this.storeService.setStoreData(this.selectedStore);
    } catch (error: any) {
      console.error('❌ Error updating store:', error);
      const errorMessage = error.error?.message || error.message || 'Failed to update store';
      if (showToast) this.toasty.error(errorMessage);
    }
  }

  // --- CONFIGURATION METHODS ---

  // Payment Options
  isPaymentOptionEnabled(optionId: string): boolean {
    return this.getPaymentOptions().some(po => po.id === optionId && po.enabled);
  }

  async togglePaymentOption(option: any): Promise<void> {
    if (!this.selectedStore || !this.selectedStore.metadata) return;
    if (!this.selectedStore.metadata.payment_options) {
      this.selectedStore.metadata.payment_options = [];
    }
    const currentOptions = this.selectedStore.metadata.payment_options;
    const existingIndex = currentOptions.findIndex(po => po.id === option.id);
    
    if (existingIndex >= 0) {
      currentOptions.splice(existingIndex, 1);
    } else {
      currentOptions.push({ ...option, enabled: true });
    }
    this.toasty.info('Payment options modified. Click Update Store to save.');
  }

  // Price Lists
  isPriceListSelected(priceListId: number): boolean {
    return this.getPriceLists().some(pl => pl.id === priceListId);
  }

  async togglePriceList(priceList: any): Promise<void> {
    if (!this.selectedStore || !this.selectedStore.metadata) return;
    if (!this.selectedStore.metadata.price_lists) {
      this.selectedStore.metadata.price_lists = [];
    }
    const currentLists = this.selectedStore.metadata.price_lists;
    const existingIndex = currentLists.findIndex(pl => pl.id === priceList.id);
    
    if (existingIndex >= 0) {
      currentLists.splice(existingIndex, 1);
    } else {
      currentLists.push(priceList);
    }
    this.toasty.info('Price lists modified. Click Update Store to save.');
  }

  // Storage Locations
  async addStorageLocation(): Promise<void> {
    if (!this.selectedStore) return;
    if (!this.newStorageLocation.code || !this.newStorageLocation.name) {
      this.toasty.error('Please fill all required fields');
      return;
    }
    try {
      const payload = { ...this.newStorageLocation, store_id: this.selectedStore.id, parent_location_id: null };
      const url = `${this.apiUrl}/api/storage-locations`;
      await this.http.post(url, payload).toPromise();
      this.toasty.success('Storage location added');
      this.newStorageLocation = { code: '', name: '', location_type: 'shelf', is_active: true };
      await this.loadStorageLocations(this.selectedStore.id);
    } catch (error: any) {
      this.toasty.error('Failed to add storage location');
    }
  }

  async removeStorageLocation(locationId: number): Promise<void> {
    if (!confirm('Are you sure you want to remove this storage location?')) return;
    try {
      const url = `${this.apiUrl}/api/storage-locations/${locationId}`;
      await this.http.delete(url).toPromise();
      this.toasty.success('Storage location removed');
      if (this.selectedStore) await this.loadStorageLocations(this.selectedStore.id);
    } catch (error: any) {
      this.toasty.error('Failed to remove storage location');
    }
  }

  // POS Terminals
  toggleTerminalPaymentOption(option: any): void {
    option.enabled = !option.enabled;
  }

  async addPOSTerminal(): Promise<void> {
    if (!this.selectedStore) return;
    if (!this.newPOSTerminal.terminal_code || !this.newPOSTerminal.terminal_name || !this.newPOSTerminal.device_id) {
      this.toasty.error('Please fill all required fields');
      return;
    }
    const enabledPayments = this.newPOSTerminal.payment_options.filter(po => po.enabled);
    if (enabledPayments.length === 0) {
      this.toasty.error('Please select at least one payment option');
      return;
    }

    try {
      const metadata: any = { payment_options: enabledPayments };
      if (this.newPOSTerminal.has_eft) {
        metadata.eft_terminal = {
          mode: this.newPOSTerminal.eft_mode,
          ip: this.newPOSTerminal.eft_ip,
          port: this.newPOSTerminal.eft_port,
          serial_port: this.newPOSTerminal.eft_serial_port,
          baud_rate: Number(this.newPOSTerminal.eft_baud_rate) || 9600,
          terminal_id: this.newPOSTerminal.eft_tid,
          merchant_id: this.newPOSTerminal.eft_mid
        };
      }

      const payload = {
        terminal_code: this.newPOSTerminal.terminal_code,
        terminal_name: this.newPOSTerminal.terminal_name,
        device_id: this.newPOSTerminal.device_id,
        is_active: this.newPOSTerminal.is_active,
        store_id: this.selectedStore.id,
        metadata: metadata
      };
      const url = `${this.apiUrl}/api/pos/terminals`;
      await this.http.post(url, payload).toPromise();
      this.toasty.success('POS Terminal added');
      
      this.newPOSTerminal = {
        terminal_code: '',
        terminal_name: '',
        device_id: '',
        is_active: true,
        payment_options: this.availablePaymentOptions.map(po => ({ ...po, enabled: false })),
        has_eft: false,
        eft_mode: 'network' as 'network' | 'serial',
        eft_ip: '192.168.1.100',
        eft_port: '80',
        eft_serial_port: 'COM1',
        eft_baud_rate: 9600,
        eft_tid: '',
        eft_mid: ''
      };
      await this.loadPOSTerminals(this.selectedStore.id);
    } catch (error: any) {
      this.toasty.error('Failed to add POS terminal');
    }
  }

  async removePOSTerminal(terminalId: number): Promise<void> {
    if (!confirm('Are you sure you want to remove this POS terminal?')) return;
    try {
      const url = `${this.apiUrl}/api/pos/terminals/${terminalId}`;
      await this.http.delete(url).toPromise();
      this.toasty.success('POS Terminal removed');
      if (this.selectedStore) await this.loadPOSTerminals(this.selectedStore.id);
    } catch (error: any) {
      this.toasty.error('Failed to remove POS terminal');
    }
  }

  // Users
  get filteredUsersForAssignment(): User[] {
    let users = this.allUsers;
    if (this.userSearchTerm.trim()) {
      const term = this.userSearchTerm.toLowerCase();
      users = users.filter(u => u.username?.toLowerCase().includes(term) || u.email?.toLowerCase().includes(term));
    }
    return users;
  }

  hasStoreAccess(userId: number): boolean {
    return this.storeUsers.some(u => u.id === userId);
  }

  async toggleStoreAccess(userId: number): Promise<void> {
    if (!this.selectedStore) return;
    const hasAccess = this.hasStoreAccess(userId);
    try {
      if (hasAccess) {
        const url = `${this.apiUrl}/api/users/revokeStore/${userId}`;
        await this.http.post(url, { store_id: this.selectedStore.id }).toPromise();
        this.toasty.success('Store access revoked');
      } else {
        const url = `${this.apiUrl}/api/users/grantStore/${userId}`;
        await this.http.post(url, { store_id: this.selectedStore.id }).toPromise();
        this.toasty.success('Store access granted');
      }
      await this.loadStoreUsers(this.selectedStore.id);
      if (this.selectedStore.is_pos_enabled) await this.loadCashiers(this.selectedStore.id);
    } catch (error: any) {
      this.toasty.error('Failed to update store access');
    }
  }

  // Cashiers
  isUserCashier(userId: number): boolean {
    return this.cashiers.some(c => c.user_id === userId);
  }

  onCashierUserChange(userId: any): void {
    const user = this.storeUsers.find(u => u.id == userId);
    if (user && user.employee_code) {
      this.newCashier.cashier_code = `CASH-${user.employee_code}`;
    }
  }

  async registerCashier(): Promise<void> {
    if (!this.selectedStore) return;
    if (!this.newCashier.user_id || !this.newCashier.cashier_code || !this.newCashier.drawer_limit || !this.newCashier.discount_limit) {
      this.toasty.error('Please fill all required fields');
      return;
    }
    try {
      const payload = {
        ...this.newCashier,
        store_id: this.selectedStore.id,
        metadata: {}
      };
      const url = `${this.apiUrl}/api/cashiers`;
      await this.http.post(url, payload).toPromise();
      this.toasty.success('Cashier registered successfully');
      
      this.newCashier = {
        user_id: null,
        cashier_code: '',
        drawer_limit: '1000.00',
        discount_limit: '50.00',
        is_active: true
      };
      await this.loadCashiers(this.selectedStore.id);
    } catch (error: any) {
      this.toasty.error(error.error?.message || 'Failed to register cashier');
    }
  }

  async unregisterCashier(cashierId: number): Promise<void> {
    if (!confirm('Are you sure you want to unregister this cashier?')) return;
    try {
      const url = `${this.apiUrl}/api/cashiers/${cashierId}`;
      await this.http.delete(url).toPromise();
      this.toasty.success('Cashier unregistered');
      if (this.selectedStore) await this.loadCashiers(this.selectedStore.id);
    } catch (error: any) {
      this.toasty.error('Failed to unregister cashier');
    }
  }

}
