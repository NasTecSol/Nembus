import { CommonModule, Location } from "@angular/common";
import { Component, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { CreateEmployeeModalComponent } from "../../../../shared/create-employee-modal/create-employee-modal.component";
import { HttpClient } from "@angular/common/http";
import { environment } from "../../../../../environments/environment";
import { ToastrService } from "ngx-toastr";
import { Router } from "@angular/router";

interface Organization {
  id: number;
  name: string;
  code: string;
  is_active: boolean;
}

interface PriceList {
  id: number;
  code: string;
  name: string;
  currency_code: string;
  is_default: boolean;
  is_active: boolean;
  organization_id: number;
}

interface StorageLocation {
  code: string;
  name: string;
  location_type: string;
  parent_location_id: number | null;
  is_active: boolean;
}

interface PaymentOption {
  id: string;
  name: string;
  icon: string;
  enabled: boolean;
}

interface POSTerminal {
  terminal_code: string;
  terminal_name: string;
  device_id: string;
  is_active: boolean;
  payment_options?: PaymentOption[];
}

interface User {
  id: number;
  username: string;
  email: string;
  employee_code: string;
}

interface CashierFormData {
  cashier_code: string;
  drawer_limit: string;
  discount_limit: string;
  is_active: boolean;
  metadata: any;
}

interface CashierRegistrationData {
  user_id: number;
  cashier_code: string;
  drawer_limit: string;
  discount_limit: string;
  is_active: boolean;
  metadata: any;
}

@Component({
  selector: "app-add-store",
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TranslateModule
  ],
  templateUrl: "./add-store.component.html",
})
export class AddStoreComponent implements OnInit {
  public storeTabs: string[] = [
    "General",
    "POS Terminals",
    "Users",
    // "Shifts",
    // "Inventory",
  ];

  public storeTabTranslationMap: any = {
    General: "STORES_LOCATIONS.GENERAL",
    "Storage Locations": "Storage Locations",
    "POS Terminals": "POS Terminals",
    Users: "STORES_LOCATIONS.USERS",
    Shifts: "STORES_LOCATIONS.SHIFTS_TAB",
    Inventory: "STORES_LOCATIONS.INVENTORY",
  };


  public storeActiveTab: string = this.storeTabs[0];
  public isShiftAdded: boolean = false;
  public showModal = false;
  
  // Cashier Modal
  public showCashierModal: boolean = false;
  public selectedUserForCashier: User | null = null;
  public cashierFormData: CashierFormData = {
    cashier_code: '',
    drawer_limit: '',
    discount_limit: '',
    is_active: true,
    metadata: {}
  };

  // Cashier Registrations Map - stores data until store is created
  private cashierRegistrations: Map<number, CashierRegistrationData> = new Map();

  // API Data
  private apiUrl = environment.baseUrl;
  public organizations: Organization[] = [];
  public priceLists: PriceList[] = [];
  public isLoadingOrgs: boolean = false;
  public isLoadingPriceLists: boolean = false;
  public isSubmitting: boolean = false;

  // Storage Locations
  public storageLocations: StorageLocation[] = [];
  public newStorageLocation: StorageLocation = {
    code: '',
    name: '',
    location_type: 'shelf',
    parent_location_id: null,
    is_active: true
  };

  // Payment Options
  public availablePaymentOptions: PaymentOption[] = [
    { id: 'cash', name: 'Cash', icon: 'fa-money-bill', enabled: false },
    { id: 'credit_card', name: 'Credit Card', icon: 'fa-credit-card', enabled: false },
    { id: 'debit_card', name: 'Debit Card', icon: 'fa-credit-card', enabled: false },
    { id: 'mobile_wallet', name: 'Mobile Wallet', icon: 'fa-mobile-alt', enabled: false },
    { id: 'bank_transfer', name: 'Bank Transfer', icon: 'fa-university', enabled: false },
    { id: 'check', name: 'Check', icon: 'fa-file-invoice-dollar', enabled: false },
  ];

  // POS Terminals
  public posTerminals: POSTerminal[] = [];
  public newPOSTerminal: POSTerminal = {
    terminal_code: '',
    terminal_name: '',
    device_id: '',
    is_active: true,
    payment_options: []
  };

  // Selected Price Lists (full objects)
  public selectedPriceLists: PriceList[] = [];

  // Cashiers/Users
  public users: User[] = [];
  public isLoadingUsers: boolean = false;
  public selectedCashiers: number[] = [];
  public registeredCashiers: number[] = [];
  public isRegisteringCashier: boolean = false;
  public cashierSearchTerm: string = '';

  // Form Data
  public storeData = {
    code: '',
    name: '',
    organization_id: null as number | null,
    store_type: 'retail',
    is_warehouse: false,
    is_pos_enabled: true,
    is_active: true,
    timezone: 'Asia/Karachi',
    parent_store_id: null as number | null,
    metadata: {
      location: '',
      street_po_box: '',
      state: '',
      city: '',
      address: '',
      post_code: '',
      vat_number: '',
      gln: '',
      tax_office: '',
      address_2: '',
      address_3: '',
      payment_options: [] as PaymentOption[]
    }
  };

  // Created store ID
  private createdStoreId: number | null = null;

  constructor(
    private location: Location,
    private http: HttpClient,
    private toasty: ToastrService,
    private router: Router
  ) {}

  async ngOnInit(): Promise<void> {
    await this.loadOrganizations();
    await this.loadPriceLists();
    await this.loadUsers();
  }

  // Handle store type change
  onStoreTypeChange(): void {
    // Auto-check warehouse if type is warehouse
    if (this.storeData.store_type === 'warehouse') {
      this.storeData.is_warehouse = true;
    } else {
      this.storeData.is_warehouse = false;
    }
    this.updateTabsForWarehouse();
  }

  // Update tabs when warehouse is selected
  updateTabsForWarehouse(): void {
    if (this.storeData.is_warehouse) {
      // Add Storage Locations tab after General if not already present
      if (!this.storeTabs.includes('Storage Locations')) {
        this.storeTabs.splice(1, 0, 'Storage Locations');
      }
    } else {
      // Remove Storage Locations tab
      const storageIndex = this.storeTabs.indexOf('Storage Locations');
      if (storageIndex > -1) {
        this.storeTabs.splice(storageIndex, 1);
        // If currently on Storage Locations tab, move to General
        if (this.storeActiveTab === 'Storage Locations') {
          this.storeActiveTab = 'General';
        }
      }
    }
  }

  async loadOrganizations(): Promise<void> {
    this.isLoadingOrgs = true;
    try {
      const url = `${this.apiUrl}/api/organizations`;
      const response: any = await this.http.get(url).toPromise();

      if (Array.isArray(response)) {
        this.organizations = response;
      } else if (response.data && Array.isArray(response.data)) {
        this.organizations = response.data;
      }

      this.organizations = this.organizations.filter(org => org.is_active);
    } catch (error) {
      console.error('❌ Error loading organizations:', error);
      this.toasty.error('Failed to load organizations');
    } finally {
      this.isLoadingOrgs = false;
    }
  }

  async loadPriceLists(): Promise<void> {
    this.isLoadingPriceLists = true;
    try {
      const url = `${this.apiUrl}/api/price-lists/active`;
      const response: any = await this.http.get(url).toPromise();

      if (Array.isArray(response)) {
        this.priceLists = response;
      } else if (response.data && Array.isArray(response.data)) {
        this.priceLists = response.data;
      }
    } catch (error) {
      console.error('❌ Error loading price lists:', error);
    } finally {
      this.isLoadingPriceLists = false;
    }
  }

  async loadUsers(): Promise<void> {
    this.isLoadingUsers = true;
    try {
      const url = `${this.apiUrl}/api/users`;
      const response: any = await this.http.get(url).toPromise();

      if (Array.isArray(response)) {
        this.users = response;
      } else if (response.data && Array.isArray(response.data)) {
        this.users = response.data;
      }

      console.log('✅ Users loaded:', this.users.length);
    } catch (error) {
      console.error('❌ Error loading users:', error);
      this.toasty.error('Failed to load users');
    } finally {
      this.isLoadingUsers = false;
    }
  }

  togglePriceList(priceList: PriceList): void {
    const index = this.selectedPriceLists.findIndex(pl => pl.id === priceList.id);
    if (index > -1) {
      this.selectedPriceLists.splice(index, 1);
    } else {
      this.selectedPriceLists.push(priceList);
    }
  }

  isPriceListSelected(priceListId: number): boolean {
    return this.selectedPriceLists.some(pl => pl.id === priceListId);
  }

  // Payment Options Methods
  togglePaymentOption(paymentOption: PaymentOption): void {
    paymentOption.enabled = !paymentOption.enabled;
  }

  get enabledPaymentOptions(): PaymentOption[] {
    return this.availablePaymentOptions.filter(po => po.enabled);
  }

  toggleTerminalPaymentOption(terminalPaymentOption: PaymentOption): void {
    terminalPaymentOption.enabled = !terminalPaymentOption.enabled;
  }

  // Cashier Methods
  toggleCashier(userId: number): void {
    const index = this.selectedCashiers.indexOf(userId);
    if (index > -1) {
      this.selectedCashiers.splice(index, 1);
      // Also remove from registered cashiers if present
      const regIndex = this.registeredCashiers.indexOf(userId);
      if (regIndex > -1) {
        this.registeredCashiers.splice(regIndex, 1);
      }
      // Remove from cashier registrations
      this.cashierRegistrations.delete(userId);
    } else {
      this.selectedCashiers.push(userId);
    }
  }

  isCashierSelected(userId: number): boolean {
    return this.selectedCashiers.includes(userId);
  }

  isCashierRegistered(userId: number): boolean {
    return this.registeredCashiers.includes(userId);
  }

  getUserById(userId: number): User | undefined {
    return this.users.find(u => u.id === userId);
  }

  /**
   * Open modal to collect cashier details
   */
  openCashierModal(userId: number): void {
    const user = this.getUserById(userId);
    if (!user) {
      this.toasty.error('User not found');
      return;
    }

    this.selectedUserForCashier = user;
    
    // Check if there's already data for this user
    const existingData = this.cashierRegistrations.get(userId);
    
    if (existingData) {
      // Load existing data
      this.cashierFormData = {
        cashier_code: existingData.cashier_code,
        drawer_limit: existingData.drawer_limit,
        discount_limit: existingData.discount_limit,
        is_active: existingData.is_active,
        metadata: existingData.metadata
      };
    } else {
      // Auto-generate cashier code based on employee code
      this.cashierFormData = {
        cashier_code: `CASH-${user.employee_code}`,
        drawer_limit: '1000.00',
        discount_limit: '50.00',
        is_active: true,
        metadata: {}
      };
    }

    this.showCashierModal = true;
  }

  /**
   * Close cashier registration modal
   */
  closeCashierModal(): void {
    this.showCashierModal = false;
    this.selectedUserForCashier = null;
    this.cashierFormData = {
      cashier_code: '',
      drawer_limit: '',
      discount_limit: '',
      is_active: true,
      metadata: {}
    };
  }

  /**
   * Check if cashier form is valid
   */
  isCashierFormValid(): boolean {
    return !!(
      this.cashierFormData.cashier_code &&
      this.cashierFormData.drawer_limit &&
      this.cashierFormData.discount_limit &&
      parseFloat(this.cashierFormData.drawer_limit) >= 0 &&
      parseFloat(this.cashierFormData.discount_limit) >= 0
    );
  }

  /**
   * Confirm cashier registration (stores data, doesn't call API yet)
   * Actual API call happens in createStore() after store is created
   */
  confirmRegisterCashier(): void {
    if (!this.isCashierFormValid() || !this.selectedUserForCashier) {
      this.toasty.error('Please fill in all required fields');
      return;
    }

    // Store the cashier data for later registration
    const cashierData: CashierRegistrationData = {
      user_id: this.selectedUserForCashier.id,
      cashier_code: this.cashierFormData.cashier_code,
      discount_limit: this.cashierFormData.discount_limit,
      drawer_limit: this.cashierFormData.drawer_limit,
      is_active: this.cashierFormData.is_active,
      metadata: this.cashierFormData.metadata
    };

    // Add or update in cashierRegistrations map
    this.cashierRegistrations.set(this.selectedUserForCashier.id, cashierData);

    // Add to registered cashiers list for UI display
    if (!this.registeredCashiers.includes(this.selectedUserForCashier.id)) {
      this.registeredCashiers.push(this.selectedUserForCashier.id);
    }

    this.toasty.success(`${this.selectedUserForCashier.username} will be registered as cashier when store is created`);
    
    console.log(`✅ Cashier data stored for user ${this.selectedUserForCashier.id}:`, cashierData);

    // Close modal
    this.closeCashierModal();
  }

  /**
   * Unregister a user as a cashier (removes from pending registrations)
   */
  unregisterCashier(userId: number): void {
    const user = this.getUserById(userId);
    if (!user) {
      this.toasty.error('User not found');
      return;
    }

    // Remove from cashier registrations
    this.cashierRegistrations.delete(userId);

    // Remove from registered cashiers list
    const index = this.registeredCashiers.indexOf(userId);
    if (index > -1) {
      this.registeredCashiers.splice(index, 1);
    }

    this.toasty.info(`${user.username} removed from cashier registrations`);
    console.log(`✅ User ${userId} removed from cashier registrations`);
  }

  get filteredUsers(): User[] {
    if (!this.cashierSearchTerm.trim()) {
      return this.users;
    }
    const searchTerm = this.cashierSearchTerm.toLowerCase();
    return this.users.filter(user => 
      user.username?.toLowerCase().includes(searchTerm) ||
      user.email?.toLowerCase().includes(searchTerm)
    );
  }

  // Validation checks
  get isGeneralFormValid(): boolean {
    return !!(
      this.storeData.code &&
      this.storeData.name &&
      this.storeData.organization_id &&
      this.enabledPaymentOptions.length > 0
    );
  }

  get isStorageLocationsValid(): boolean {
    // If not warehouse, skip this validation
    if (!this.storeData.is_warehouse) return true;
    // If warehouse, at least one storage location required
    return this.storageLocations.length > 0;
  }

  get isPOSTerminalsValid(): boolean {
    // At least one POS terminal required
    return this.posTerminals.length > 0;
  }

  get isUsersValid(): boolean {
    // At least one user must be selected
    return this.selectedCashiers.length > 0;
  }

  get canProceedFromGeneral(): boolean {
    return this.isGeneralFormValid;
  }

  get canProceedFromStorageLocations(): boolean {
    return this.isStorageLocationsValid;
  }

  get canProceedFromPOSTerminals(): boolean {
    return this.isPOSTerminalsValid;
  }

  get canCreateStore(): boolean {
    return this.isGeneralFormValid && 
           this.isStorageLocationsValid && 
           this.isPOSTerminalsValid &&
           this.isUsersValid;
  }

  get isLastRequiredTab(): boolean {
    return this.storeActiveTab === 'Users';
  }

  // Storage Location Methods
  addStorageLocation(): void {
    if (!this.newStorageLocation.code || !this.newStorageLocation.name) {
      this.toasty.error('Please fill in all required fields');
      return;
    }

    this.storageLocations.push({ ...this.newStorageLocation });
    
    this.newStorageLocation = {
      code: '',
      name: '',
      location_type: 'shelf',
      parent_location_id: null,
      is_active: true
    };

    this.toasty.success('Storage location added');
  }

  removeStorageLocation(index: number): void {
    this.storageLocations.splice(index, 1);
    this.toasty.info('Storage location removed');
  }

  // POS Terminal Methods
  addPOSTerminal(): void {
    if (!this.newPOSTerminal.terminal_code || !this.newPOSTerminal.terminal_name || !this.newPOSTerminal.device_id) {
      this.toasty.error('Please fill in all required fields');
      return;
    }

    const enabledTerminalPayments = this.newPOSTerminal.payment_options?.filter(po => po.enabled) || [];
    
    if (enabledTerminalPayments.length === 0) {
      this.toasty.error('Please select at least one payment option for this terminal');
      return;
    }

    this.posTerminals.push({ 
      ...this.newPOSTerminal,
      payment_options: enabledTerminalPayments.map(po => ({ ...po }))
    });
    
    this.newPOSTerminal = {
      terminal_code: '',
      terminal_name: '',
      device_id: '',
      is_active: true,
      payment_options: this.enabledPaymentOptions.map(po => ({ ...po, enabled: false }))
    };

    this.toasty.success('POS Terminal added');
  }

  removePOSTerminal(index: number): void {
    this.posTerminals.splice(index, 1);
    this.toasty.info('POS Terminal removed');
  }

  // Initialize payment options for new terminal based on store's enabled options
  initializeTerminalPaymentOptions(): void {
    this.newPOSTerminal.payment_options = this.enabledPaymentOptions.map(po => ({
      ...po,
      enabled: false
    }));
  }

  // API Methods
  async createStorageLocations(storeId: number): Promise<void> {
    if (this.storageLocations.length === 0) return;

    const url = `${this.apiUrl}/api/storage-locations`;
    
    for (const location of this.storageLocations) {
      const payload = {
        ...location,
        store_id: storeId
      };

      console.log('🔵 Creating storage location:', payload);
      await this.http.post(url, payload).toPromise();
    }

    console.log('✅ All storage locations created');
  }

  async createPOSTerminals(storeId: number): Promise<void> {
    if (this.posTerminals.length === 0) return;

    const url = `${this.apiUrl}/api/pos/terminals`;
    
    for (const terminal of this.posTerminals) {
      const payload = {
        terminal_code: terminal.terminal_code,
        terminal_name: terminal.terminal_name,
        device_id: terminal.device_id,
        is_active: terminal.is_active,
        store_id: storeId,
        metadata: {
          payment_options: terminal.payment_options || []
        }
      };

      console.log('🔵 Creating POS terminal:', payload);
      await this.http.post(url, payload).toPromise();
    }

    console.log('✅ All POS terminals created');
  }

  async grantStoreAccessToCashiers(storeId: number): Promise<void> {
    if (this.selectedCashiers.length === 0) return;

    for (const userId of this.selectedCashiers) {
      const url = `${this.apiUrl}/api/users/grantStore/${userId}`;
      const payload = { store_id: storeId };

      try {
        console.log(`🔵 Granting store access to user ${userId}:`, payload);
        await this.http.post(url, payload).toPromise();
      } catch (error) {
        console.error(`❌ Error granting access to user ${userId}:`, error);
        this.toasty.warning(`Failed to grant access to user ID: ${userId}`);
      }
    }

    console.log('✅ Store access granted to selected cashiers');
  }

  /**
   * Register cashiers AFTER store is created
   * Endpoint: POST /api/cashiers
   */
  async registerCashiers(storeId: number): Promise<void> {
    if (this.cashierRegistrations.size === 0) {
      console.log('ℹ️ No cashiers to register');
      return;
    }

    const url = `${this.apiUrl}/api/cashiers`;
    
    for (const [userId, cashierData] of this.cashierRegistrations.entries()) {
      const payload = {
        ...cashierData,
        store_id: storeId
      };

      try {
        console.log(`🔵 Registering cashier for user ${userId}:`, payload);
        await this.http.post(url, payload).toPromise();
        console.log(`✅ User ${userId} registered as cashier successfully`);
      } catch (error: any) {
        console.error(`❌ Error registering cashier for user ${userId}:`, error);
        const errorMessage = error.error?.message || error.message || 'Failed to register cashier';
        this.toasty.warning(`Failed to register cashier for user ID ${userId}: ${errorMessage}`);
      }
    }

    console.log('✅ All cashiers registered');
  }

  async createStore(): Promise<void> {
    if (!this.canCreateStore || this.isSubmitting) {
      this.toasty.error('Please complete all required steps');
      return;
    }

    this.isSubmitting = true;

    try {
      // 1. Create Store
      const storeUrl = `${this.apiUrl}/api/stores`;
      
      const storePayload = {
        code: this.storeData.code,
        name: this.storeData.name,
        organization_id: Number(this.storeData.organization_id),
        store_type: this.storeData.store_type,
        is_warehouse: this.storeData.is_warehouse,
        is_pos_enabled: this.storeData.is_pos_enabled,
        is_active: this.storeData.is_active,
        timezone: this.storeData.timezone,
        parent_store_id: this.storeData.parent_store_id,
        metadata: {
          ...this.storeData.metadata,
          price_lists: this.selectedPriceLists,
          payment_options: this.enabledPaymentOptions
        }
      };

      console.log('🔵 Creating store with payload:', JSON.stringify(storePayload, null, 2));

      const storeResponse: any = await this.http.post(storeUrl, storePayload).toPromise();
      
      console.log('✅ Store created successfully:', storeResponse);
      
      // Extract store ID
      this.createdStoreId = storeResponse?.id || storeResponse?.data?.id;

      if (!this.createdStoreId) {
        throw new Error('Store ID not returned from API');
      }

      // 2. Create Storage Locations (if warehouse)
      if (this.storeData.is_warehouse && this.storageLocations.length > 0) {
        await this.createStorageLocations(this.createdStoreId);
      }

      // 3. Create POS Terminals
      await this.createPOSTerminals(this.createdStoreId);

      // 4. Grant store access to selected cashiers
      if (this.selectedCashiers.length > 0) {
        await this.grantStoreAccessToCashiers(this.createdStoreId);
      }

      // 5. Register cashiers (AFTER store is created and access is granted)
      if (this.cashierRegistrations.size > 0) {
        await this.registerCashiers(this.createdStoreId);
      }

      this.toasty.success('Store created successfully with all configurations');
      
      // Navigate back to stores list
      this.router.navigate(['/stores']);

    } catch (error: any) {
      console.error('❌ Error creating store:', error);
      const errorMessage = error.error?.message || error.message || 'Failed to create store';
      this.toasty.error(errorMessage);
    } finally {
      this.isSubmitting = false;
    }
  }

  // Tab Navigation
  setActiveTab(tab: string): void {
    // Only allow navigation if previous tabs are valid
    const currentIndex = this.storeTabs.indexOf(this.storeActiveTab);
    const targetIndex = this.storeTabs.indexOf(tab);

    if (targetIndex <= currentIndex) {
      // Allow backward navigation
      this.storeActiveTab = tab;
      
      // Initialize terminal payment options when navigating to POS Terminals tab
      if (tab === 'POS Terminals') {
        this.initializeTerminalPaymentOptions();
      }
      
      return;
    }

    // Check if can proceed forward
    if (this.storeActiveTab === 'General' && !this.canProceedFromGeneral) {
      this.toasty.error('Please complete General information and select at least one payment option');
      return;
    }

    if (this.storeActiveTab === 'Storage Locations' && !this.canProceedFromStorageLocations) {
      this.toasty.error('Please add at least one storage location');
      return;
    }

    if (this.storeActiveTab === 'POS Terminals' && !this.canProceedFromPOSTerminals) {
      this.toasty.error('Please add at least one POS terminal');
      return;
    }

    this.storeActiveTab = tab;
    
    // Initialize terminal payment options when navigating to POS Terminals tab
    if (tab === 'POS Terminals') {
      this.initializeTerminalPaymentOptions();
    }
  }

  nextTab(): void {
    const currentIndex = this.storeTabs.indexOf(this.storeActiveTab);
    
    // Validate current tab before proceeding
    if (this.storeActiveTab === 'General' && !this.canProceedFromGeneral) {
      this.toasty.error('Please fill in all required fields and select at least one payment option');
      return;
    }

    if (this.storeActiveTab === 'Storage Locations' && !this.canProceedFromStorageLocations) {
      this.toasty.error('Please add at least one storage location for warehouse');
      return;
    }

    if (this.storeActiveTab === 'POS Terminals' && !this.canProceedFromPOSTerminals) {
      this.toasty.error('Please add at least one POS terminal');
      return;
    }

    if (currentIndex < this.storeTabs.length - 1) {
      this.storeActiveTab = this.storeTabs[currentIndex + 1];
      
      // Initialize terminal payment options when navigating to POS Terminals tab
      if (this.storeActiveTab === 'POS Terminals') {
        this.initializeTerminalPaymentOptions();
      }
    }
  }

  previousTab(): void {
    const index = this.storeTabs.indexOf(this.storeActiveTab);
    if (index > 0) {
      this.storeActiveTab = this.storeTabs[index - 1];
    }
  }

  cancel(): void {
    this.router.navigate(['/stores']);
  }

  goBack(): void {
    this.location.back();
  }

  addShift(): void {
    this.isShiftAdded = true;
  }

  deleteShift(): void {
    this.isShiftAdded = !this.isShiftAdded;
  }

  openModal(): void {
    this.showModal = true;
  }

  confirmCreateEmployee(confirmed: boolean): void {
    this.showModal = false;
    if (confirmed) {
      console.log("Employee is added");
    }
  }
}