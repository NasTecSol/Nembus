import { Component, OnInit, OnDestroy } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { HttpClient } from "@angular/common/http";
import { Router, ActivatedRoute } from "@angular/router";
import { TranslateModule, TranslateService } from "@ngx-translate/core";
import { Subscription, forkJoin, of, Observable } from "rxjs";
import { catchError, map } from "rxjs/operators";
import { environment } from "../../../../../environments/environment";
import {
  RestaurantApiService,
  MenuItem,
  MenuCategory
} from "../../../../core/services/restaurant-api.service";
import { StoreService } from "../../../../core/services/store.service";
import { AuthService } from "../../../../core/services/auth.service";
import { ToastyService } from "../../../../core/services/toasty.service";

// ═══════════════════════════════════════════════════════════════════════
// RESTAURANT PROMOTION DOMAIN INTERFACES
// ═══════════════════════════════════════════════════════════════════════

export interface ScheduleJson {
  days: string[];
  start_time: string;
  end_time: string;
}

export interface ActionMetadata {
  buy_id?: number | null;
  buy_qty?: number | null;
  get_id?: number | null;
  get_qty?: number | null;
  discount_percent?: number | null;
  [key: string]: any;
}

export interface TargetModifier {
  id: number;
  modifier_name: string;
  price_adjustment?: number | string;
}

export interface TargetModifierGroup {
  id: number;
  name: string;
  code: string;
  modifiers: TargetModifier[];
}

export interface PromotionMetadata {
  target_modifier_groups?: TargetModifierGroup[];
  [key: string]: any;
}

export interface RestaurantPromotion {
  id?: number;
  store_id: number;
  code: string;
  name: string;
  description: string;
  promotion_type: 'percentage_discount' | 'buy_x_get_y' | 'fixed_amount_discount' | 'happy_hour' | string;
  discount_value: string;
  applies_to: 'menu_item' | 'menu_category' | 'order' | 'all' | string;
  target_menu_item_ids: number[];
  target_menu_category_ids: number[];
  target_customer_types: string[];
  target_customer_tiers: string[];
  min_order_amount: string | null;
  min_quantity: string;
  coupon_code: string;
  valid_from: string;
  valid_to: string;
  schedule_json: ScheduleJson;
  action_metadata: ActionMetadata;
  usage_limit: number;
  usage_per_customer: number;
  is_stackable: boolean;
  is_active: boolean;
  created_by?: number;
  metadata: PromotionMetadata;
  created_at?: string;
  updated_at?: string;
}

export interface PromotionFormState {
  id?: number;
  store_id: number;
  code: string;
  name: string;
  description: string;
  promotion_type: string;
  discount_value: string;
  applies_to: string;
  target_menu_item_ids: number[];
  target_menu_category_ids: number[];
  target_customer_types: string[];
  target_customer_tiers: string[];
  min_order_amount: string | null;
  min_quantity: string;
  coupon_code: string;
  valid_from_date: string;
  valid_from_time: string;
  valid_to_date: string;
  valid_to_time: string;
  schedule_days: string[];
  schedule_start_time: string;
  schedule_end_time: string;
  buy_id: number | null;
  buy_qty: number;
  get_id: number | null;
  get_qty: number;
  discount_percent: number;
  usage_limit: number;
  usage_per_customer: number;
  is_stackable: boolean;
  is_active: boolean;
  created_by: number;
  target_modifier_groups: TargetModifierGroup[];
}

@Component({
  selector: "app-restaurant-promotion",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./restaurant-promotion.html",
})
export class RestaurantPromotionComponent implements OnInit, OnDestroy {
  // Master Lists & Data State
  public promotions: RestaurantPromotion[] = [];
  public filteredPromotions: RestaurantPromotion[] = [];
  public menuItems: MenuItem[] = [];
  public menuCategories: MenuCategory[] = [];
  public modifierGroupsCatalog: any[] = [];
  public loading: boolean = true;

  // Endpoint configuration for Restaurant Promotions
  private apiUrl: string = `${environment.baseUrl}/api/restaurant/promotions`;

  // Table Enhancements: Pagination, Bulk Selection
  public currentPage: number = 1;
  public pageSize: number = 10;
  public pageSizeOptions: number[] = [5, 10, 25, 50];
  public selectedPromoIds: Set<number | string> = new Set();
  public isRefreshing: boolean = false;

  // Store & Context
  public storeId: number = 8;
  public currentStoreName: string = "Downtown Restaurant";
  private subscriptions: Subscription = new Subscription();


  // Filters & Search
  public searchTerm: string = "";
  public selectedTypeFilter: string = "all";
  public selectedStatusFilter: string = "all";
  public selectedChannelFilter: string = "all";
  public quickFilter: "all" | "live_today" | "happy_hour" | "expiring_soon" | "inactive" = "all";

  // Modals
  public selectedPromoForDetails: RestaurantPromotion | null = null;
  public promoToDelete: RestaurantPromotion | null = null;
  public showDeleteModal: boolean = false;

  public readonly allDaysOfWeek: string[] = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ];

  public isScheduleDayActive(promo: RestaurantPromotion | null, day: string): boolean {
    return !!(promo?.schedule_json?.days && promo.schedule_json.days.includes(day));
  }

  // Organization Currency (from organization response, fallback SAR)
  public currencyCode: string = localStorage.getItem('currency_code') || 'SAR';

  constructor(
    private http: HttpClient,
    private restaurantService: RestaurantApiService,
    private storeService: StoreService,
    private authService: AuthService,
    private toasty: ToastyService,
    private router: Router,
    private route: ActivatedRoute,
    private translate: TranslateService
  ) {}

  ngOnInit(): void {
    this.fetchOrganizationCurrency();
    // Subscribe to store context
    this.subscriptions.add(
      this.storeService.storeData$.subscribe((store: any) => {
        if (store && store.id) {
          this.storeId = Number(store.id);
          this.currentStoreName = store.name || "Downtown Restaurant";
        } else {
          const storedStoreId = localStorage.getItem("store_id");
          this.storeId = storedStoreId ? parseInt(storedStoreId, 10) : 6;
        }
        if (store?.organization_id) {
          this.fetchOrganizationCurrency(Number(store.organization_id));
        }
        this.loadAllData();
      })
    );
  }

  /**
   * Fetch organization details to obtain currency_code from the organization response.
   */
  public fetchOrganizationCurrency(orgIdParam?: number): void {
    const orgId = orgIdParam || this.authService.getOrganizationId() || 1;
    this.http.get<any>(`${environment.baseUrl}/api/organizations/${orgId}`).subscribe({
      next: (res) => {
        let org = res?.data ?? res;
        if (Array.isArray(org) && org.length > 0) {
          org = org[0];
        }
        const code = org?.currency_code || org?.currency || org?.currencyCode;
        if (code) {
          this.currencyCode = String(code).trim().toUpperCase();
          localStorage.setItem('currency_code', this.currencyCode);
        }
      },
      error: () => {
        // Fallback: query /api/organizations list if single ID route differs
        this.http.get<any>(`${environment.baseUrl}/api/organizations`).subscribe({
          next: (res) => {
            let list: any[] = [];
            if (Array.isArray(res?.data)) list = res.data;
            else if (Array.isArray(res)) list = res;
            const match = list.find((o) => Number(o.id) === Number(orgId)) || list[0];
            const code = match?.currency_code || match?.currency || match?.currencyCode;
            if (code) {
              this.currencyCode = String(code).trim().toUpperCase();
              localStorage.setItem('currency_code', this.currencyCode);
            }
          },
          error: (err) => console.warn('Failed to load organization currency:', err)
        });
      }
    });
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  // ═══════════════════════════════════════════════════════════════════════
  // HTTP PROMOTION API CALLS
  // ═══════════════════════════════════════════════════════════════════════

  public fetchPromotions(storeId?: number): Observable<RestaurantPromotion[]> {
    let url = this.apiUrl;
    if (storeId) {
      url += `?store_id=${storeId}`;
    }
    return this.http.get<any>(url).pipe(
      map((res) => {
        const data = res?.data !== undefined ? res.data : res;
        return Array.isArray(data) ? data : (data ? [data] : []);
      }),
      catchError((err) => {
        console.error("Error fetching promotions:", err);
        return of([]);
      })
    );
  }

  public deletePromotionApi(id: number | string): Observable<any> {
    return this.http.delete(`${this.apiUrl}/${id}`);
  }

  public togglePromotionStatusApi(id: number | string, active: boolean): Observable<any> {
    return this.http.patch(`${this.apiUrl}/${id}/status`, { is_active: active });
  }

  // ═══════════════════════════════════════════════════════════════════════
  // DATA LOADING & FILTERING
  // ═══════════════════════════════════════════════════════════════════════

  public loadAllData(onComplete?: () => void): void {
    this.loading = true;
    forkJoin({
      promotions: this.fetchPromotions(this.storeId),
      menuItems: this.restaurantService.getStoreMenu(this.storeId),
      categories: this.restaurantService.getMenuCategories(this.storeId),
      modifierGroups: this.restaurantService.getModifierGroupsByStore(this.storeId),
    }).subscribe({
      next: (res) => {
        this.promotions = res.promotions || [];
        this.menuItems = res.menuItems || [];
        this.menuCategories = res.categories || [];
        this.modifierGroupsCatalog = res.modifierGroups || [];
        this.applyFilters();
        this.loading = false;
        onComplete?.();
      },
      error: (err) => {
        console.error("Failed to load promotion data:", err);
        this.loading = false;
        this.toasty.error("Failed to load promotion catalog.");
        onComplete?.();
      },
    });
  }

  public applyFilters(): void {
    let result = [...this.promotions];

    // Search query filter
    if (this.searchTerm.trim()) {
      const term = this.searchTerm.toLowerCase().trim();
      result = result.filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          p.code.toLowerCase().includes(term) ||
          (p.coupon_code && p.coupon_code.toLowerCase().includes(term))
      );
    }

    // Type filter
    if (this.selectedTypeFilter !== "all") {
      result = result.filter((p) => p.promotion_type === this.selectedTypeFilter);
    }

    // Status filter
    if (this.selectedStatusFilter === "active") {
      result = result.filter((p) => p.is_active);
    } else if (this.selectedStatusFilter === "inactive") {
      result = result.filter((p) => !p.is_active);
    }

    // Channel filter
    if (this.selectedChannelFilter !== "all") {
      result = result.filter(
        (p) =>
          Array.isArray(p.target_customer_types) &&
          p.target_customer_types.includes(this.selectedChannelFilter)
      );
    }

    // Quick filter from stats cards
    if (this.quickFilter === "live_today") {
      result = result.filter((p) => this.isPromoLiveToday(p));
    } else if (this.quickFilter === "happy_hour") {
      result = result.filter((p) => p.promotion_type === "happy_hour");
    } else if (this.quickFilter === "expiring_soon") {
      result = result.filter((p) => this.isPromoExpiringSoon(p));
    } else if (this.quickFilter === "inactive") {
      result = result.filter((p) => !p.is_active);
    }

    this.filteredPromotions = result;
    this.currentPage = 1;
  }

  public onSearchChange(): void {
    this.applyFilters();
  }

  public onFilterChange(): void {
    this.applyFilters();
  }

  public resetFilters(): void {
    this.searchTerm = "";
    this.selectedTypeFilter = "all";
    this.selectedStatusFilter = "all";
    this.selectedChannelFilter = "all";
    this.quickFilter = "all";
    this.applyFilters();
  }

  // ═══════════════════════════════════════════════════════════════════════
  // PAGINATION
  // ═══════════════════════════════════════════════════════════════════════

  public get totalPages(): number {
    return Math.ceil(this.filteredPromotions.length / this.pageSize) || 1;
  }

  public get paginatedPromotions(): RestaurantPromotion[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredPromotions.slice(start, start + this.pageSize);
  }

  public get paginationStart(): number {
    if (this.filteredPromotions.length === 0) return 0;
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  public get paginationEnd(): number {
    const end = this.currentPage * this.pageSize;
    return end > this.filteredPromotions.length ? this.filteredPromotions.length : end;
  }

  public goToPage(page: number): void {
    if (page >= 1 && page <= this.totalPages) {
      this.currentPage = page;
    }
  }

  public nextPage(): void {
    if (this.currentPage < this.totalPages) {
      this.currentPage++;
    }
  }

  public prevPage(): void {
    if (this.currentPage > 1) {
      this.currentPage--;
    }
  }

  public onPageSizeChange(): void {
    this.currentPage = 1;
  }

  public refreshData(): void {
    this.isRefreshing = true;
    this.loadAllData(() => {
      this.isRefreshing = false;
    });
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROW SELECTION & BULK ACTIONS
  // ═══════════════════════════════════════════════════════════════════════

  public isAllSelected(): boolean {
    if (this.paginatedPromotions.length === 0) return false;
    return this.paginatedPromotions.every((p) => this.selectedPromoIds.has(p.id ?? p.code));
  }

  public toggleSelectAll(): void {
    if (this.isAllSelected()) {
      this.paginatedPromotions.forEach((p) => this.selectedPromoIds.delete(p.id ?? p.code));
    } else {
      this.paginatedPromotions.forEach((p) => this.selectedPromoIds.add(p.id ?? p.code));
    }
  }

  public toggleSelectPromo(promo: RestaurantPromotion, event: Event): void {
    event.stopPropagation();
    const id = promo.id ?? promo.code;
    if (this.selectedPromoIds.has(id)) {
      this.selectedPromoIds.delete(id);
    } else {
      this.selectedPromoIds.add(id);
    }
  }

  public isPromoSelected(promo: RestaurantPromotion): boolean {
    return this.selectedPromoIds.has(promo.id ?? promo.code);
  }

  public clearSelection(): void {
    this.selectedPromoIds.clear();
  }

  public bulkToggleStatus(active: boolean): void {
    if (this.selectedPromoIds.size === 0) return;
    const ids = Array.from(this.selectedPromoIds);
    const updates = ids.map((id) => this.togglePromotionStatusApi(id, active));
    forkJoin(updates).subscribe({
      next: () => {
        this.toasty.success(
          `Updated status for ${ids.length} promotions to ${active ? "Active" : "Inactive"}.`
        );
        this.clearSelection();
        this.loadAllData();
      },
      error: () => {
        this.toasty.error("Failed to update some promotions.");
        this.loadAllData();
      },
    });
  }

  public bulkDelete(): void {
    if (this.selectedPromoIds.size === 0) return;
    if (!confirm(`Are you sure you want to delete ${this.selectedPromoIds.size} selected promotions?`)) return;
    const ids = Array.from(this.selectedPromoIds);
    const deletes = ids.map((id) => this.deletePromotionApi(id));
    forkJoin(deletes).subscribe({
      next: () => {
        this.toasty.success(`Deleted ${ids.length} promotions.`);
        this.clearSelection();
        this.loadAllData();
      },
      error: () => {
        this.toasty.error("Failed to delete some promotions.");
        this.loadAllData();
      },
    });
  }

  // ═══════════════════════════════════════════════════════════════════════
  // TABLE FORMATTING HELPERS
  // ═══════════════════════════════════════════════════════════════════════

  public getValidityStatus(promo: RestaurantPromotion): { label: string; class: string; icon: string } {
    if (!promo.valid_to) {
      return { label: "Ongoing", class: "bg-slate-100 text-slate-700 border-slate-200", icon: "all_inclusive" };
    }
    const now = new Date().getTime();
    const start = promo.valid_from ? new Date(promo.valid_from).getTime() : 0;
    const end = new Date(promo.valid_to).getTime();

    if (now > end) {
      return { label: "Expired", class: "bg-rose-50 text-rose-700 border-rose-200", icon: "event_busy" };
    }
    if (start && now < start) {
      return { label: "Upcoming", class: "bg-amber-50 text-amber-700 border-amber-200", icon: "update" };
    }
    return { label: "Live Now", class: "bg-emerald-50 text-emerald-700 border-emerald-200", icon: "check_circle" };
  }

  public getTargetItemsSummary(promo: RestaurantPromotion): string {
    if (promo.applies_to === "menu_category") {
      const catCount = promo.target_menu_category_ids?.length || 0;
      if (catCount === 1) {
        return this.getCategoryName(promo.target_menu_category_ids[0]);
      }
      return `${catCount} Categories`;
    }
    if (promo.applies_to === "order") {
      return "Entire Order / Ticket";
    }
    const itemCount = promo.target_menu_item_ids?.length || 0;
    if (itemCount === 1) {
      return this.getItemName(promo.target_menu_item_ids[0]);
    }
    if (itemCount > 1) {
      const first = this.getItemName(promo.target_menu_item_ids[0]);
      return `${first} (+${itemCount - 1} more)`;
    }
    return "All Menu Items";
  }

  public getBogoDealDescription(promo: RestaurantPromotion): string {
    if (promo.promotion_type !== "buy_x_get_y") return "";
    const buyQty = promo.action_metadata?.buy_qty || 2;
    const buyName = this.getItemName(promo.action_metadata?.buy_id);
    const getQty = promo.action_metadata?.get_qty || 1;
    const getName = this.getItemName(promo.action_metadata?.get_id);
    const discount = promo.action_metadata?.discount_percent ?? 100;
    const offText = discount === 100 ? "FREE" : `${discount}% OFF`;
    return `Buy ${buyQty}x ${buyName} → Get ${getQty}x ${getName} (${offText})`;
  }

  public getItemName(itemId?: number | null): string {
    if (!itemId) return "N/A";
    const found = this.menuItems.find((i) => i.id === itemId);
    return found ? found.name : `Item #${itemId}`;
  }

  public getCategoryName(catId?: number | null): string {
    if (!catId) return "General";
    const found = this.menuCategories.find((c) => c.id === catId);
    return found ? found.name : `Category #${catId}`;
  }

  // ═══════════════════════════════════════════════════════════════════════
  // STATS COMPUTATION & QUICK FILTERS
  // ═══════════════════════════════════════════════════════════════════════

  public isPromoLiveToday(p: RestaurantPromotion): boolean {
    if (!p.is_active) return false;
    const now = new Date();
    if (p.valid_from) {
      const from = this.parseUtcDate(p.valid_from);
      if (from && from > now) return false;
    }
    if (p.valid_to) {
      const to = this.parseUtcDate(p.valid_to);
      if (to && to < now) return false;
    }
    if (
      p.promotion_type === "happy_hour" &&
      p.schedule_json?.days &&
      Array.isArray(p.schedule_json.days) &&
      p.schedule_json.days.length > 0
    ) {
      const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
      const currentDayName = days[now.getDay()];
      if (!p.schedule_json.days.includes(currentDayName)) {
        return false;
      }
    }
    return true;
  }

  public isPromoExpiringSoon(p: RestaurantPromotion): boolean {
    if (!p.is_active || !p.valid_to) return false;
    const now = new Date();
    const to = this.parseUtcDate(p.valid_to);
    if (!to || isNaN(to.getTime())) return false;
    const diffMs = to.getTime() - now.getTime();
    const diffDays = diffMs / (1000 * 60 * 60 * 24);
    return diffDays >= 0 && diffDays <= 7;
  }

  public get liveTodayPromosCount(): number {
    return this.promotions.filter((p) => this.isPromoLiveToday(p)).length;
  }

  public get happyHourPromosCount(): number {
    return this.promotions.filter((p) => p.promotion_type === "happy_hour").length;
  }

  public get expiringSoonPromosCount(): number {
    return this.promotions.filter((p) => this.isPromoExpiringSoon(p)).length;
  }

  public get inactivePromosCount(): number {
    return this.promotions.filter((p) => !p.is_active).length;
  }

  public toggleQuickFilter(filter: "live_today" | "happy_hour" | "expiring_soon" | "inactive"): void {
    if (this.quickFilter === filter) {
      this.quickFilter = "all";
    } else {
      this.quickFilter = filter;
    }
    this.currentPage = 1;
    this.applyFilters();
  }

  public clearQuickFilter(): void {
    this.quickFilter = "all";
    this.currentPage = 1;
    this.applyFilters();
  }

  public get activePromosCount(): number {
    return this.promotions.filter((p) => p.is_active).length;
  }

  public get bogoPromosCount(): number {
    return this.promotions.filter((p) => p.promotion_type === "buy_x_get_y").length;
  }

  public get percentagePromosCount(): number {
    return this.promotions.filter((p) => p.promotion_type === "percentage_discount").length;
  }

  public get totalRedemptionsQuota(): number {
    return this.promotions.reduce((acc, curr) => acc + (curr.usage_limit || 0), 0);
  }

  // ═══════════════════════════════════════════════════════════════════════
  // NAVIGATION TO CREATE / EDIT COMPONENT
  // ═══════════════════════════════════════════════════════════════════════

  public openCreateForm(): void {
    this.router.navigate(["create"], { relativeTo: this.route }).catch(() => {
      this.router.navigate(["/backoffice/restaurant/catalog/promotion/create"]);
    });
  }

  public openEditForm(promo: RestaurantPromotion): void {
    this.router.navigate(["edit", promo.id], { relativeTo: this.route, state: { promo } }).catch(() => {
      this.router.navigate(["/backoffice/restaurant/catalog/promotion/edit", promo.id], { state: { promo } });
    });
  }


  // ═══════════════════════════════════════════════════════════════════════
  // STATUS TOGGLE & DELETE ACTIONS
  // ═══════════════════════════════════════════════════════════════════════

  public togglePromotionStatus(promo: RestaurantPromotion, event: Event): void {
    event.stopPropagation();
    const newStatus = !promo.is_active;
    promo.is_active = newStatus;

    if (promo.id) {
      this.togglePromotionStatusApi(promo.id, newStatus).subscribe({
        next: () => {
          this.toasty.success(
            this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.STATUS_UPDATED")
          );
        },
        error: () => {
          promo.is_active = !newStatus;
          this.toasty.error(
            this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.STATUS_FAILED")
          );
        },
      });
    }
  }

  public confirmDelete(promo: RestaurantPromotion, event: Event): void {
    event.stopPropagation();
    this.promoToDelete = promo;
    this.showDeleteModal = true;
  }

  public executeDelete(): void {
    if (!this.promoToDelete) return;
    const target = this.promoToDelete;

    if (target.id) {
      this.deletePromotionApi(target.id).subscribe({
        next: () => {
          this.toasty.success(
            this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.DELETED_SUCCESS")
          );
          this.showDeleteModal = false;
          this.promoToDelete = null;
          this.loadAllData();
        },
        error: () => {
          this.toasty.error(
            this.translate.instant("RESTAURANT.PROMOTIONS.TOASTS.DELETE_FAILED")
          );
        },
      });
    } else {
      this.showDeleteModal = false;
      this.promoToDelete = null;
    }
  }

  public cancelDelete(): void {
    this.showDeleteModal = false;
    this.promoToDelete = null;
  }

  // ═══════════════════════════════════════════════════════════════════════
  // MODALS & DETAIL DRAWERS
  // ═══════════════════════════════════════════════════════════════════════

  public openDetailsModal(promo: RestaurantPromotion): void {
    this.selectedPromoForDetails = promo;
  }

  public closeDetailsModal(): void {
    this.selectedPromoForDetails = null;
  }

  public hasModifierGroups(promo: RestaurantPromotion): boolean {
    return (
      Boolean(promo.metadata?.target_modifier_groups) &&
      Array.isArray(promo.metadata.target_modifier_groups) &&
      promo.metadata.target_modifier_groups.length > 0
    );
  }

  public getModifierGroups(promo: RestaurantPromotion): TargetModifierGroup[] {
    if (!this.hasModifierGroups(promo)) return [];
    return promo.metadata.target_modifier_groups as TargetModifierGroup[];
  }

  public getModifierGroupsCount(promo: RestaurantPromotion): number {
    return this.getModifierGroups(promo).length;
  }

  public getAppliesToLabel(promo: RestaurantPromotion): string {
    switch (promo.applies_to) {
      case "menu_item":
        return "Specific Item(s)";
      case "menu_category":
        return "Menu Category";
      case "order":
        return "Entire Order";
      case "all":
        return "All Items";
      default:
        return promo.applies_to || "Item Level";
    }
  }

  public getPromotionTypeBadge(type: string): { label: string; class: string; icon: string } {
    switch (type) {
      case "percentage_discount":
        return {
          label: "Percentage Discount",
          class: "bg-emerald-50 text-emerald-700 border-emerald-200",
          icon: "percent",
        };
      case "buy_x_get_y":
        return {
          label: "Buy X Get Y (BOGO)",
          class: "bg-purple-50 text-purple-700 border-purple-200",
          icon: "redeem",
        };
      case "fixed_amount_discount":
        return {
          label: "Fixed Discount",
          class: "bg-blue-50 text-blue-700 border-blue-200",
          icon: "attach_money",
        };
      case "happy_hour":
        return {
          label: "Happy Hour",
          class: "bg-orange-50 text-orange-700 border-orange-200",
          icon: "sports_bar",
        };
      default:
        return {
          label: type || "Discount",
          class: "bg-slate-100 text-slate-700 border-slate-200",
          icon: "local_offer",
        };
    }
  }

  public getBenefitLabel(promo: RestaurantPromotion): string {
    if (promo.promotion_type === "percentage_discount") {
      return `${parseFloat(promo.discount_value || "0")}% OFF`;
    }
    if (promo.promotion_type === "happy_hour") {
      const discount = parseFloat(promo.discount_value || "0");
      return `${discount > 0 ? `${discount}% OFF ` : ""}(Happy Hour)`;
    }
    if (promo.promotion_type === "buy_x_get_y") {
      const buyQty = promo.action_metadata?.buy_qty || 2;
      const getQty = promo.action_metadata?.get_qty || 1;
      const getDiscount = promo.action_metadata?.discount_percent ?? 100;
      return `Buy ${buyQty} Get ${getQty} ${getDiscount === 100 ? "FREE" : `${getDiscount}% OFF`}`;
    }
    if (promo.promotion_type === "fixed_amount_discount") {
      return `${this.currencyCode} ${parseFloat(promo.discount_value || "0").toFixed(2)} OFF`;
    }
    return `${this.currencyCode} ${promo.discount_value || "0.00"}`;
  }

  public parseUtcDate(isoString?: string): Date | null {
    if (!isoString || !isoString.trim()) return null;
    const s = isoString.trim();
    const hasTz = s.endsWith("Z") || /[+-]\d{2}(:\d{2})?$/.test(s);
    const utcStr = hasTz ? s : (s.includes("T") ? s + "Z" : s.replace(" ", "T") + "Z");
    const d = new Date(utcStr);
    return isNaN(d.getTime()) ? new Date(s) : d;
  }

  public formatDateDisplay(isoString?: string): string {
    if (!isoString) return "-";
    try {
      const d = this.parseUtcDate(isoString);
      if (!d || isNaN(d.getTime())) return isoString;
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    } catch {
      return isoString;
    }
  }

  public formatDateTimeDisplay(isoString?: string): string {
    if (!isoString) return "-";
    try {
      const d = this.parseUtcDate(isoString);
      if (!d || isNaN(d.getTime())) return isoString;
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return isoString;
    }
  }

  public formatScheduleTime(utcTimeStr?: string, defaultTime: string = "00:00"): string {
    if (!utcTimeStr || !utcTimeStr.trim()) return defaultTime;
    const cleanTime = utcTimeStr.trim();
    const utcIso = cleanTime.includes("T")
      ? cleanTime
      : `2026-01-01T${cleanTime.length === 5 ? cleanTime + ":00" : cleanTime}${cleanTime.endsWith("Z") ? "" : "Z"}`;
    const d = this.parseUtcDate(utcIso);
    if (!d || isNaN(d.getTime())) return utcTimeStr;
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  public getChannelLabel(channelId: string): string {
    const map: Record<string, string> = {
      dine_in: "Dine-In",
      takeaway: "Takeaway",
      online: "Online",
      delivery: "Delivery",
    };
    return map[channelId] || channelId;
  }

  public getChannelIcon(channelId: string): string {
    const map: Record<string, string> = {
      dine_in: "table_restaurant",
      takeaway: "takeout_dining",
      online: "language",
      delivery: "delivery_dining",
    };
    return map[channelId] || "storefront";
  }

  public getCustomerTierBadge(tierId: string): { label: string; class: string } {
    switch (tierId) {
      case "bronze":
        return { label: "Bronze", class: "bg-amber-100 text-amber-800 border-amber-300" };
      case "silver":
        return { label: "Silver", class: "bg-slate-200 text-slate-800 border-slate-300" };
      case "gold":
        return { label: "Gold", class: "bg-yellow-100 text-yellow-800 border-yellow-300" };
      case "platinum":
        return { label: "Platinum", class: "bg-indigo-100 text-indigo-800 border-indigo-300" };
      default:
        return { label: tierId, class: "bg-slate-100 text-slate-700 border-slate-200" };
    }
  }
}