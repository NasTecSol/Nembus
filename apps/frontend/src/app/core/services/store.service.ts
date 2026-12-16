import { Injectable, Optional } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { NavPermissionService } from './nav-permission.service';
import { CurrencyService } from './currency.service';
import { AppCapabilitiesService } from '../config/app-capabilities';

export interface StoreData {
  id: number;
  organization_id?: number;
  name: string;
  code: string;
  store_type: string;
  timezone?: string;  // IANA timezone, e.g. 'Asia/Riyadh'
  metadata: {
    price_lists?: any[];
    payment_options?: any[];
    cart_settings?: {
      barcode_only_mode: boolean;
    };
    [key: string]: any;
  };
}

export interface PriceListTab {
  id: number;
  code: string;
  name: string;
  type: string; // 'retail', 'wholesale', 'promotional'
  label: string; // Display label for tab
  isDefault: boolean;
  currencyCode?: string;
}

export type SalesMode = 'retail' | 'wholesale' | 'all';

@Injectable({
  providedIn: 'root'
})
export class StoreService {
  private apiUrl = environment.baseUrl;
  private readonly SALES_MODE_KEY = 'sales_mode';
  
  private storeDataSubject = new BehaviorSubject<StoreData | null>(null);
  public storeData$: Observable<StoreData | null> = this.storeDataSubject.asObservable();

  private priceListTabsSubject = new BehaviorSubject<PriceListTab[]>([]);
  public priceListTabs$: Observable<PriceListTab[]> = this.priceListTabsSubject.asObservable();

  private activePriceListSubject = new BehaviorSubject<PriceListTab | null>(null);
  public activePriceList$: Observable<PriceListTab | null> = this.activePriceListSubject.asObservable();

  public isRestaurantMode$: Observable<boolean> = new Observable(observer => {
    this.storeData$.subscribe(store => {
      const type = (store?.store_type || '').toLowerCase();
      const hasType = type === 'cafe' || type === 'restaurant' || type === 'fast_food';
      observer.next(hasType && this.navPermission.hasAccess('restaurant-pos'));
    });
  });

  public isRestaurantMode(): boolean {
    const store = this.storeDataSubject.getValue();
    const type = (store?.store_type || '').toLowerCase();
    const hasType = type === 'cafe' || type === 'restaurant' || type === 'fast_food';
    return hasType && this.navPermission.hasAccess('restaurant-pos');
  }

  private selectedSalesModeSubject = new BehaviorSubject<SalesMode>(this.getStoredSalesMode());
  public selectedSalesMode$: Observable<SalesMode> = this.selectedSalesModeSubject.asObservable();

  private availableSalesModesSubject = new BehaviorSubject<Array<'retail' | 'wholesale'>>(['retail', 'wholesale']);
  public availableSalesModes$: Observable<Array<'retail' | 'wholesale'>> = this.availableSalesModesSubject.asObservable();

  private paymentOptionsSubject = new BehaviorSubject<any[]>([]);
  public paymentOptions$: Observable<any[]> = this.paymentOptionsSubject.asObservable();

  private allPriceListTabs: PriceListTab[] = [];
  private activeCurrencyStoreId: number | null = null;

  constructor(
    private http: HttpClient,
    private navPermission: NavPermissionService,
    @Optional() private currencyService?: CurrencyService,
    @Optional() private capabilities?: AppCapabilitiesService
  ) {
    this.loadStoreFromLocalStorage();
  }

  /**
   * Load store data from localStorage on service initialization
   */
  private loadStoreFromLocalStorage(): void {
    const storeId = localStorage.getItem('store_id');
    const storeDataStr = localStorage.getItem('store_data');

    if (storeDataStr) {
      try {
        const storeData: StoreData = JSON.parse(storeDataStr);
        this.setStoreData(storeData);
        console.log('✅ Store data loaded from localStorage:', storeData);
      } catch (error) {
        console.error('❌ Error parsing store data from localStorage:', error);
      }
    } else if (storeId) {
      // If we have store_id but no store_data, fetch it
      console.log('⚠️ Found store_id but no store_data, fetching from API...');
      this.fetchAndSetStoreData(parseInt(storeId));
    }
  }

  /**
   * Set store data and extract price lists and payment options
   */
  setStoreData(store: StoreData): void {
    this.storeDataSubject.next(store);
    
    // Save to localStorage
    localStorage.setItem('store_data', JSON.stringify(store));
    localStorage.setItem('store_id', store.id.toString());

    // Extract and set price lists
    this.extractPriceLists(store);

    // Extract and set payment options
    this.extractPaymentOptions(store);

    // Resolve display currency from the store's default (or first active) price list
    if (store?.id) {
      this.syncStoreCurrencyAndTabs(store);
    }
  }

  /**
   * Refresh store price lists & currency from backend for the currently bound store
   * (e.g. right after POS login once JWT is available).
   */
  refreshStorePriceLists(): void {
    const store = this.storeDataSubject.getValue();
    if (store?.id) {
      this.syncStoreCurrencyAndTabs(store);
    }
  }

  private syncStoreCurrencyAndTabs(store: StoreData): void {
    const storeId = Number(store.id);
    if (!Number.isInteger(storeId) || storeId <= 0 || !this.currencyService) {
      return;
    }
    this.activeCurrencyStoreId = storeId;

    // Immediate local resolution from metadata.price_lists if available
    const metaLists = Array.isArray(store.metadata?.price_lists) ? store.metadata.price_lists : [];
    const activeMetaLists = metaLists.filter((pl: any) => pl?.is_active !== false);
    const localDefault = activeMetaLists.find((pl: any) => pl?.is_default && pl?.currency_code);
    const localFirst = activeMetaLists.find((pl: any) => pl?.currency_code);
    const localCode = localDefault?.currency_code || localFirst?.currency_code;
    if (typeof localCode === 'string' && localCode.trim() !== '') {
      this.currencyService.setCurrency(localCode);
    }

    if (!localStorage.getItem('token')) {
      return;
    }

    this.getStoreDefaultPriceList(storeId).subscribe({
      next: (res) => {
        if (this.activeCurrencyStoreId !== storeId) return;
        const data = res?.data ?? res;
        const code =
          data?.price_list?.currency_code ??
          data?.currency_code ??
          res?.price_list?.currency_code ??
          res?.currency_code;
        if (typeof code === 'string' && code.trim() !== '') {
          this.currencyService?.setCurrency(code);
          console.info(`💱 [Currency] Store ${storeId} default price list currency: ${this.currencyService?.code}`);
          this.syncPosTabsFromStorePriceLists(storeId);
          return;
        }
        console.info(`💱 [Currency] Store ${storeId} price-list-default had no currency_code, checking store price lists...`);
        this.fallbackToStorePriceListsCurrency(storeId);
      },
      error: () => {
        if (this.activeCurrencyStoreId !== storeId) return;
        console.info(`💱 [Currency] Store ${storeId} price-list-default unavailable, checking store price lists...`);
        this.fallbackToStorePriceListsCurrency(storeId);
      },
    });
  }

  private syncPosTabsFromStorePriceLists(storeId: number): void {
    if (!this.capabilities?.isPos) return;
    this.getStorePriceLists(storeId).subscribe({
      next: (res) => {
        if (this.activeCurrencyStoreId !== storeId) return;
        const rows = this.unwrapPriceListRows(res);
        if (rows.length > 0) {
          this.applyPriceListRows(rows);
        }
      },
      error: () => {
        // Keep existing metadata tabs if offline/unavailable
      },
    });
  }

  private fallbackToStorePriceListsCurrency(storeId: number): void {
    const logOrgOrDefaultFallback = (reason: string) => {
      const hasStoredCurrency = Boolean(localStorage.getItem('currency_code'));
      const source = hasStoredCurrency ? 'organization/stored currency' : 'default fallback';
      console.info(`💱 [Currency] ${reason} for store ${storeId} — using ${source}: ${this.currencyService?.code}`);
    };

    this.getStorePriceLists(storeId).subscribe({
      next: (res) => {
        if (this.activeCurrencyStoreId !== storeId) return;
        const rows = this.unwrapPriceListRows(res);
        if (this.capabilities?.isPos && rows.length > 0) {
          this.applyPriceListRows(rows);
        }
        const activeRows = rows.filter((pl: any) => pl?.is_active !== false);
        const def = activeRows.find((pl: any) => pl?.is_default && pl?.currency_code);
        const first = activeRows.find((pl: any) => pl?.currency_code);
        const code = def?.currency_code || first?.currency_code;
        if (typeof code === 'string' && code.trim() !== '') {
          this.currencyService?.setCurrency(code);
          console.info(
            `💱 [Currency] Store ${storeId} ${def ? 'default' : 'first active'} price list currency: ${this.currencyService?.code}`
          );
        } else {
          logOrgOrDefaultFallback('No currency_code found in store price lists');
        }
      },
      error: () => {
        logOrgOrDefaultFallback('Failed to load store price lists');
      },
    });
  }

  private unwrapPriceListRows(res: any): any[] {
    return Array.isArray(res)
      ? res
      : Array.isArray(res?.data)
        ? res.data
        : Array.isArray(res?.data?.price_lists)
          ? res.data.price_lists
          : [];
  }

  /**
   * Extract price lists from store metadata and create tabs
   */
  private extractPriceLists(store: StoreData): void {
    const priceLists = store.metadata?.price_lists || [];
    this.applyPriceListRows(priceLists);
  }

  private applyPriceListRows(priceLists: any[]): void {
    // Filter active price lists only
    const activePriceLists = priceLists.filter((pl: any) => pl.is_active);

    // Map to PriceListTab format
    const tabs: PriceListTab[] = activePriceLists.map((pl: any) => ({
      id: pl.id,
      code: pl.code,
      name: pl.name,
      type: pl.price_list_type || 'retail',
      label: this.getPriceListLabel(pl.price_list_type || 'retail'),
      isDefault: pl.is_default || false,
      currencyCode: pl.currency_code
    }));

    // Sort: default first, then by type
    tabs.sort((a, b) => {
      if (a.isDefault) return -1;
      if (b.isDefault) return 1;
      return a.type.localeCompare(b.type);
    });

    this.allPriceListTabs = tabs;
    this.availableSalesModesSubject.next(this.resolveAvailableSalesModes(tabs));
    this.syncSalesModeAndTabs();

    console.log('✅ Price list tabs extracted:', tabs);
    console.log('✅ Visible price list tabs:', this.priceListTabsSubject.value);
    console.log('✅ Active price list:', this.activePriceListSubject.value);
  }

  /**
   * Get display label for price list type
   */
  private getPriceListLabel(type: string): string {
    const labels: { [key: string]: string } = {
      'retail': 'Retail',
      'wholesale': 'Wholesale',
      'promotional': 'Promotion',
      'member': 'Member',
      'vip': 'VIP'
    };
    return labels[type] || type.charAt(0).toUpperCase() + type.slice(1);
  }

  /**
   * Extract payment options from store metadata
   */
  private extractPaymentOptions(store: StoreData): void {
    const paymentOptions = store.metadata?.payment_options || [];
    
    // Filter enabled payment options only
    const enabledOptions = paymentOptions.filter((opt: any) => opt.enabled);

    this.paymentOptionsSubject.next(enabledOptions);

    console.log('✅ Payment options extracted:', enabledOptions);
  }

  /**
   * Set active price list
   */
  setActivePriceList(priceList: PriceListTab): void {
    this.activePriceListSubject.next(priceList);
    if (priceList?.currencyCode) {
      this.currencyService?.setCurrency(priceList.currencyCode);
    }
    console.log('✅ Active price list changed to:', priceList);
  }
  /**
   * Set sales mode filter for price lists
   */
  setSalesMode(mode: SalesMode): void {
    this.selectedSalesModeSubject.next(mode);
    localStorage.setItem(this.SALES_MODE_KEY, mode);
    this.syncSalesModeAndTabs();
    console.log('✅ Sales mode changed to:', mode);
  }

  /**
   * Get current store data
   */
  getCurrentStore(): StoreData | null {
    return this.storeDataSubject.value;
  }

  /**
   * Get current store data
   */
  getStoreData(): StoreData | null {
    return this.storeDataSubject.value;
  }

  /**
   * Get draft order settings from store metadata.
   * Returns null if draft settings are not configured.
   */
  getDraftSettings(): { enabled: boolean; max_limit: number; expiry_hours: number } | null {
    const store = this.storeDataSubject.value;
    if (!store?.metadata?.['draft_settings']) return null;
    return store.metadata['draft_settings'];
  }

  /**
   * Checks if an order or draft cart has reached/exceeded the maximum hour limit (expiry_hours)
   * set in store metadata under draft_settings.
   */
  isCartExpired(createdAtStr: string | Date | null | undefined): boolean {
    if (!createdAtStr) return false;
    const settings = this.getDraftSettings();
    if (!settings || !settings.enabled || !settings.expiry_hours || settings.expiry_hours <= 0) {
      return false;
    }
    const createdTime = typeof createdAtStr === 'string'
      ? new Date(/[Zz]|[+-]\d{2}:\d{2}$/.test(createdAtStr) ? createdAtStr : createdAtStr + 'Z').getTime()
      : new Date(createdAtStr).getTime();
    if (isNaN(createdTime)) return false;
    const now = Date.now();
    const diffHours = (now - createdTime) / (1000 * 60 * 60);
    return diffHours >= settings.expiry_hours;
  }

  /**
   * Get the store's IANA timezone string (e.g. 'Asia/Riyadh').
   * Falls back to 'UTC' if not configured.
   * Use this with Angular's date pipe: {{ value | date:'short':'':storeTimezone }}
   */
  getStoreTimezone(): string {
    return this.storeDataSubject.value?.timezone || 'UTC';
  }

  /**
   * Get current active price list
   */
  getCurrentActivePriceList(): PriceListTab | null {
    return this.activePriceListSubject.value;
  }
  /**
   * Get current sales mode
   */
  getCurrentSalesMode(): SalesMode {
    return this.selectedSalesModeSubject.value;
  }

  /**
   * Get available sales modes for current store
   */
  getAvailableSalesModes(): Array<'retail' | 'wholesale'> {
    return this.availableSalesModesSubject.value;
  }

  /**
   * Get all price list tabs
   */
  getPriceListTabs(): PriceListTab[] {
    return this.priceListTabsSubject.value;
  }

  /**
   * Get payment options
   */
  getPaymentOptions(): any[] {
    return this.paymentOptionsSubject.value;
  }

  /**
   * Clear store data
   */
  clearStoreData(): void {
    this.storeDataSubject.next(null);
    this.priceListTabsSubject.next([]);
    this.activePriceListSubject.next(null);
    this.selectedSalesModeSubject.next('all');
    this.availableSalesModesSubject.next(['retail', 'wholesale']);
    this.paymentOptionsSubject.next([]);
    this.allPriceListTabs = [];
    
    localStorage.removeItem('store_data');
    localStorage.removeItem('store_id');
    localStorage.removeItem(this.SALES_MODE_KEY);
    
    console.log('✅ Store data cleared');
  }

  /**
   * Fetch store data from API and set it
   * Call this after login to load store configuration
   */
  async fetchAndSetStoreData(storeId: number): Promise<void> {
    try {
      console.log(`🔵 Fetching store data for store_id: ${storeId}`);
      
      const response: any = await this.http.get(`${this.apiUrl}/api/stores/${storeId}`).toPromise();
      
      let storeData: StoreData | null = null;
      
      // Handle different response formats
      if (response && response.id) {
        storeData = response;
      } else if (response.data && response.data.id) {
        storeData = response.data;
      }
      
      if (storeData) {
        this.setStoreData(storeData);
        console.log('✅ Store data fetched and set successfully:', storeData.name);
      } else {
        console.error('❌ Invalid store data format:', response);
        throw new Error('Invalid store data format received from API');
      }
    } catch (error) {
      console.error('❌ Error fetching store data:', error);
      throw error;
    }
  }

  /**
   * Reload store data from API
   * Useful when store configuration might have changed
   */
  async reloadStoreData(): Promise<void> {
    const storeId = localStorage.getItem('store_id');
    if (storeId) {
      await this.fetchAndSetStoreData(parseInt(storeId));
    } else {
      console.warn('⚠️ No store_id found in localStorage');
    }
  }

  private syncSalesModeAndTabs(): void {
    const availableModes = this.availableSalesModesSubject.value;
    const currentMode = this.selectedSalesModeSubject.value;
    const resolvedMode = this.resolveSalesMode(currentMode, availableModes, this.allPriceListTabs);

    if (resolvedMode !== currentMode) {
      this.selectedSalesModeSubject.next(resolvedMode);
      localStorage.setItem(this.SALES_MODE_KEY, resolvedMode);
    }

    let visibleTabs = this.allPriceListTabs;

    if (resolvedMode === 'retail' || resolvedMode === 'wholesale') {
      const filteredTabs = this.allPriceListTabs.filter(tab => tab.type === resolvedMode);
      visibleTabs = filteredTabs.length > 0 ? filteredTabs : this.allPriceListTabs;
    }

    this.priceListTabsSubject.next(visibleTabs);

    const currentActive = this.activePriceListSubject.value;
    const isCurrentStillVisible = !!currentActive && visibleTabs.some(tab => tab.id === currentActive.id);

    if (!isCurrentStillVisible) {
      const defaultPriceList = visibleTabs.find(tab => tab.isDefault) || visibleTabs[0] || null;
      this.activePriceListSubject.next(defaultPriceList);
    }
  }

  private resolveAvailableSalesModes(tabs: PriceListTab[]): Array<'retail' | 'wholesale'> {
    let modes: Array<'retail' | 'wholesale'> = [];
    
    const hasRetail = tabs.length === 0 || tabs.some(tab => tab.type === 'retail');
    const hasWholesale = tabs.length === 0 || tabs.some(tab => tab.type === 'wholesale');
    
    if (hasRetail) modes.push('retail');
    if (hasWholesale) modes.push('wholesale');

    // Filter by permissions
    modes = modes.filter(mode => {
      if (mode === 'retail') {
        return this.navPermission.hasAccess('retail-pos');
      }
      if (mode === 'wholesale') {
        return this.navPermission.hasAccess('wholesale-pos');
      }
      return true;
    });

    if (modes.length === 0) {
      // Fallback if no permissions loaded yet
      return ['retail', 'wholesale'];
    }

    return modes;
  }

  private resolveSalesMode(
    requestedMode: SalesMode,
    availableModes: Array<'retail' | 'wholesale'>,
    tabs: PriceListTab[]
  ): SalesMode {
    if (tabs.length === 0) {
      return requestedMode;
    }

    if (requestedMode === 'retail' && availableModes.includes('retail')) {
      return 'retail';
    }

    if (requestedMode === 'wholesale' && availableModes.includes('wholesale')) {
      return 'wholesale';
    }

    if (availableModes.length === 1) {
      return availableModes[0];
    }

    return requestedMode === 'all' ? 'all' : requestedMode;
  }

  getStorePriceLists(storeId: number): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/api/stores/${storeId}/price-lists`);
  }

  getStoreDefaultPriceList(storeId: number): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/api/stores/${storeId}/price-list-default`);
  }

  replaceStorePriceLists(
    storeId: number,
    priceListIds: number[],
    defaultPriceListId?: number | null
  ): Observable<any> {
    const payload: { price_list_ids: number[]; default_price_list_id?: number } = {
      price_list_ids: priceListIds,
    };
    if (defaultPriceListId !== undefined && defaultPriceListId !== null && defaultPriceListId > 0) {
      payload.default_price_list_id = defaultPriceListId;
    }
    return this.http.put<any>(`${this.apiUrl}/api/stores/${storeId}/price-lists`, payload);
  }

  setStoreDefaultPriceList(storeId: number, priceListId: number): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/api/stores/${storeId}/price-list-default`, {
      price_list_id: priceListId,
    });
  }

  private getStoredSalesMode(): SalesMode {
    const mode = localStorage.getItem(this.SALES_MODE_KEY);

    if (mode === 'retail' || mode === 'wholesale' || mode === 'all') {
      return mode;
    }

    return 'all';
  }
}
