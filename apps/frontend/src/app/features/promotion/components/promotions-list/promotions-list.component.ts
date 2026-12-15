import { CommonModule } from "@angular/common";
import { Component, OnInit, OnDestroy, ElementRef, inject } from "@angular/core";
import { TranslateModule } from "@ngx-translate/core";
import { HttpClient } from "@angular/common/http";
import { DiscountOffersComponent } from "../discount-offers/discount-offers.component";
import { CouponsComponent } from "../coupons/coupons.component";
import { CouponTypesComponent } from "../coupon-types/coupon-types.component";
import { MembershipComponent } from "../membership/membership.component";
import { Router } from "@angular/router";
import { environment } from "../../../../../environments/environment";
import { FormsModule } from "@angular/forms";
import { ToastyService } from "../../../../core/services/toasty.service";
import { StoreService } from "../../../../core/services/store.service";
import { Subscription } from "rxjs";
import { CurrencyService } from "../../../../core/services/currency.service";

@Component({
  selector: "app-list",
  imports: [
    CommonModule,
    TranslateModule,
    FormsModule
  ],
  templateUrl: "./promotions-list.component.html",
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'onEscapeKey()',
  },
})
export class PromotionsListComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  private baseUrl = environment.baseUrl;
  private storeSub?: Subscription;

  public promotions: any[] = [];
  public searchQuery: string = "";
  public isFilterOpen: boolean = false;
  
  // Filter states
  public selectedStatuses: string[] = [];
  public selectedTypes: string[] = [];
  public isStatusDropdownOpen = false;
  public isTypeDropdownOpen = false;
  public availableStatuses = ['Live', 'Inactive', 'Expired'];

  get availableTypes(): string[] {
    if (!Array.isArray(this.promotions)) return [];
    const types = this.promotions.map(p => p.promotion_type).filter(t => !!t);
    return [...new Set(types)];
  }

  get filteredPromotions(): any[] {
    if (!Array.isArray(this.promotions)) return [];
    return this.promotions.filter(p => {
      // 1. Search Query
      const searchLower = (this.searchQuery || '').toLowerCase();
      const matchesSearch = !searchLower || 
                            p.name?.toLowerCase().includes(searchLower) || 
                            p.code?.toLowerCase().includes(searchLower) ||
                            p.coupon_code?.toLowerCase().includes(searchLower);
      
      // 2. Status
      let status = 'Inactive';
      if (this.isPromotionExpired(p)) status = 'Expired';
      else if (p.is_active) status = 'Live';

      const matchesStatus = this.selectedStatuses.length === 0 || this.selectedStatuses.includes(status);

      // 3. Type
      const matchesType = this.selectedTypes.length === 0 || this.selectedTypes.includes(p.promotion_type);

      return matchesSearch && matchesStatus && matchesType;
    });
  }

  toggleStatusFilter(status: string) {
    const idx = this.selectedStatuses.indexOf(status);
    if (idx > -1) this.selectedStatuses.splice(idx, 1);
    else this.selectedStatuses.push(status);
  }

  toggleTypeFilter(type: string) {
    const idx = this.selectedTypes.indexOf(type);
    if (idx > -1) this.selectedTypes.splice(idx, 1);
    else this.selectedTypes.push(type);
  }

  clearFilters() {
    this.searchQuery = '';
    this.selectedStatuses = [];
    this.selectedTypes = [];
  }

  constructor(
    private router: Router,
    private http: HttpClient,
    private storeService: StoreService,
    private toasty: ToastyService,
    private elementRef: ElementRef
  ) {}

  onDocumentClick(event: MouseEvent): void {
    const targetElement = event.target as HTMLElement;
    
    // Close dropdowns if click is outside of them
    if (this.isStatusDropdownOpen || this.isTypeDropdownOpen) {
      const clickedInsideDropdown = targetElement.closest('.filter-dropdown-container');
      if (!clickedInsideDropdown) {
        this.isStatusDropdownOpen = false;
        this.isTypeDropdownOpen = false;
      }
    }
  }

  onEscapeKey(): void {
    if (this.showViewModal) {
      this.closeViewModal();
    } else if (this.showPromotionModal) {
      this.closePromotionModal();
    } else if (this.showDeleteModal) {
      this.closeDeleteModal();
    }
  }

  ngOnInit(): void {
    this.storeSub = this.storeService.storeData$.subscribe((store) => {
      this.getPromotions(store);
    });
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
  }

  getPromotions(store?: any): void {
    let orgId = store?.organization_id;
    if (!orgId) {
      const storeData = JSON.parse(localStorage.getItem('store_data') || '{}');
      orgId = storeData?.organization_id || 1;
    }

    this.http
      .get<any>(`${this.baseUrl}/api/promotions`, {
        params: {
          organization_id: orgId
        }
      })
      .subscribe({
        next: (res) => {
          if (Array.isArray(res?.data?.data)) {
            this.promotions = res.data.data;
          } else if (Array.isArray(res?.data)) {
            this.promotions = res.data;
          } else if (Array.isArray(res)) {
            this.promotions = res;
          } else {
            this.promotions = [];
          }
          this.autoDeactivateExpiredPromotions();
        },
        error: (err) => {
          console.error('Error fetching promotions:', err);
          this.promotions = [];
          this.toasty.error("Failed to load promotions.", "Error");
        }
      });
  }

  isPromotionExpired(promotion: any): boolean {
    const now = new Date();
    
    // 1. Check Date Expiry
    if (promotion.valid_to) {
      const validToString = promotion.valid_to.endsWith('Z') ? promotion.valid_to : promotion.valid_to + 'Z';
      if (now > new Date(validToString)) {
        return true;
      }
    }

    // 2. Check Usage Limit Expiry
    if (promotion.usage_limit && promotion.usage_count >= promotion.usage_limit) {
      return true;
    }

    return false;
  }

  autoDeactivateExpiredPromotions(): void {
    if (!Array.isArray(this.promotions)) {
      this.promotions = [];
      return;
    }
    this.promotions.forEach((promotion: any) => {
      if (!promotion.is_active) return; // Already inactive
      
      if (this.isPromotionExpired(promotion)) {
        this.togglePromotionStatus(promotion, false, true); // true = skip validation since we are forcing deactivate
      }
    });
  }

  togglePromotionStatus(promotion: any, forceStatus?: boolean, skipValidation = false): void {
    const newStatus = forceStatus !== undefined ? forceStatus : !promotion.is_active;
    
    // Prevent activating an expired promotion
    if (newStatus === true && !skipValidation) {
      if (this.isPromotionExpired(promotion)) {
        this.toasty.error("Cannot activate this promotion. It has either expired or reached its usage limit.", "Activation Failed");
        
        // Force the checkbox in the UI to visually reset back to false
        const current = promotion.is_active;
        promotion.is_active = null; 
        setTimeout(() => promotion.is_active = current, 0);
        return;
      }
    }

    this.http.patch(`${this.baseUrl}/api/promotions/${promotion.id}/status`, {
      is_active: newStatus
    }).subscribe({
      next: () => {
        promotion.is_active = newStatus;
        if (!skipValidation) {
            this.toasty.success("Promotion status updated successfully.", "Success");
        }
      },
      error: (err) => {
        console.error('Failed to update promotion status', err);
        if (!skipValidation) {
            this.toasty.error("Failed to update promotion status.", "Error");
        }
        // Reset visually on failure
        const current = promotion.is_active;
        promotion.is_active = null; 
        setTimeout(() => promotion.is_active = current, 0);
      }
    });
  }

  addPromotion() {
    this.router.navigate(["/promotions/add-promotion"]);
  }
  addDiscountOffer() {
    this.router.navigate(["/promotions/add-discount-offer"]);
  }
  addCoupon() {
    this.router.navigate(["/promotions/add-coupon"]);
  }
  addCouponType() {
    this.router.navigate(["/promotions/add-coupon-type"]);
  }
  addMembershipOffer() {
    this.router.navigate(["/promotions/add-membership-offer"]);
  }

  newPromotion(): void {
  this.router.navigate(['/promotions-discount/promotion/new']);
}


  public showDeleteModal: boolean = false;
  public promotionToDelete: any = null;

  openDeleteModal(promotion: any): void {
    this.promotionToDelete = promotion;
    this.showDeleteModal = true;
  }

  closeDeleteModal(): void {
    this.showDeleteModal = false;
    this.promotionToDelete = null;
  }

  confirmDeletePromotion(): void {
    if (!this.promotionToDelete) return;
    
    this.http.delete(`${this.baseUrl}/api/promotions/${this.promotionToDelete.id}`).subscribe({
      next: () => {
        this.toasty.success("Promotion deleted successfully.", "Success");
        this.getPromotions();
        this.closeDeleteModal();
      },
      error: (err) => {
        console.error('Error deleting promotion:', err);
        this.toasty.error("Failed to delete promotion.", "Error");
        this.closeDeleteModal();
      }
    });
  }

  public showViewModal: boolean = false;
  public promotionToView: any = null;
  public productMap: Record<number, any> = {};
  public isLoadingProducts: boolean = false;

  private getOrganizationId(): number {
    const storeData = JSON.parse(localStorage.getItem('store_data') || '{}');
    return Number(storeData?.organization_id) || 1;
  }

  loadProductsForPromotion(promotion: any): void {
    if (!promotion) return;
    const idsToFetch = new Set<number>();

    // 1. Target Product IDs
    if (Array.isArray(promotion.target_product_ids)) {
      promotion.target_product_ids.forEach((id: any) => {
        const num = Number(id);
        if (num > 0 && !this.productMap[num]) {
          idsToFetch.add(num);
        }
      });
    }

    // 2. Buy X Get Y products
    if (promotion.action_metadata?.buy_id) {
      const buyId = Number(promotion.action_metadata.buy_id);
      if (buyId > 0 && !this.productMap[buyId]) {
        idsToFetch.add(buyId);
      }
    }
    if (promotion.action_metadata?.get_id) {
      const getId = Number(promotion.action_metadata.get_id);
      if (getId > 0 && !this.productMap[getId]) {
        idsToFetch.add(getId);
      }
    }

    // 3. Bucket combo items
    if (Array.isArray(promotion.action_metadata?.bucket_items)) {
      promotion.action_metadata.bucket_items.forEach((item: any) => {
        const pId = Number(item.product_id);
        if (pId > 0 && !this.productMap[pId]) {
          idsToFetch.add(pId);
        }
      });
    }

    if (idsToFetch.size === 0) return;

    this.isLoadingProducts = true;
    let completed = 0;
    const total = idsToFetch.size;
    const orgId = this.getOrganizationId();

    idsToFetch.forEach((id) => {
      this.http.get<any>(`${this.baseUrl}/api/products/master-catalog/product/${id}`, {
        params: { organization_id: orgId }
      }).subscribe({
        next: (res) => {
          const productData = res?.data?.data || res?.data || res;
          if (productData) {
            this.productMap[id] = productData;
          }
          completed++;
          if (completed >= total) {
            this.isLoadingProducts = false;
          }
        },
        error: (err) => {
          console.warn(`Failed to fetch master-catalog product details for ID ${id}:`, err);
          completed++;
          if (completed >= total) {
            this.isLoadingProducts = false;
          }
        }
      });
    });
  }

  getProductName(productId: number | string | null | undefined, fallback?: string): string {
    if (!productId) return fallback || '';
    const id = Number(productId);
    if (this.productMap[id]?.name) {
      return this.productMap[id].name;
    }
    if (fallback && !fallback.startsWith('Product #')) {
      return fallback;
    }
    if (this.isLoadingProducts && !this.productMap[id]) {
      return fallback || `Loading...`;
    }
    return fallback || `Product #${id}`;
  }

  getUniqueProductIds(ids: any[]): number[] {
    if (!Array.isArray(ids)) return [];
    return [...new Set(ids.map(Number).filter(id => Number.isFinite(id) && id > 0))];
  }

  openViewModal(promotion: any): void {
    this.promotionToView = promotion;
    this.showViewModal = true;
    this.loadProductsForPromotion(promotion);
  }

  closeViewModal(): void {
    this.showViewModal = false;
    this.promotionToView = null;
  }

  editFromViewModal(): void {
    if (!this.promotionToView) return;
    const promo = this.promotionToView;
    this.closeViewModal();
    this.viewPromotion(promo);
  }

  getUsagePercent(promotion: any): number {
    if (!promotion?.usage_limit || Number(promotion.usage_limit) <= 0) return 0;
    const count = Number(promotion.usage_count) || 0;
    return Math.min(100, Math.round((count / Number(promotion.usage_limit)) * 100));
  }

  formatTime(timeStr: string): string {
    if (!timeStr) return '';
    const parts = timeStr.split(':');
    if (parts.length < 2) return timeStr;

    let hour = parseInt(parts[0], 10);
    const minute = parts[1];
    if (isNaN(hour)) return timeStr;

    const ampm = hour >= 12 ? 'PM' : 'AM';
    hour = hour % 12;
    hour = hour ? hour : 12;

    return `${hour}:${minute} ${ampm}`;
  }

  getPromotionTypeIcon(type: string): string {
    switch (type) {
      case 'percentage_discount': return 'fa-percent';
      case 'fixed_discount': return 'fa-money-bill-wave';
      case 'buy_x_get_y': return 'fa-cart-plus';
      case 'happy_hour': return 'fa-clock';
      case 'bucket_combo': return 'fa-layer-group';
      default: return 'fa-tag';
    }
  }

  public showPromotionModal: boolean = false;
  public selectedPromotion: any = null;

  viewPromotion(promotion: any): void {
    this.selectedPromotion = { ...promotion };
    
    const toLocalDatetimeString = (isoDateStr: string) => {
      if (!isoDateStr) return null;
      const timeString = isoDateStr.endsWith('Z') ? isoDateStr : isoDateStr + 'Z';
      const d = new Date(timeString);
      const pad = (n: number) => n.toString().padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    this.selectedPromotion.valid_from = toLocalDatetimeString(this.selectedPromotion.valid_from);
    this.selectedPromotion.valid_to = toLocalDatetimeString(this.selectedPromotion.valid_to);
    
    this.showPromotionModal = true;
  }

  closePromotionModal(): void {
    this.showPromotionModal = false;
    this.selectedPromotion = null;
  }

  public isUpdatingPromotion: boolean = false;

  updatePromotion(): void {
    if (this.isUpdatingPromotion) return;
    this.isUpdatingPromotion = true;

    const storeId = Number(localStorage.getItem('store_id')) || 1;

    const payload = {
      ...this.selectedPromotion,
      store_ids: [storeId],
      discount_value: this.selectedPromotion.discount_value != null ? String(this.selectedPromotion.discount_value) : null,
      min_order_amount: this.selectedPromotion.min_order_amount != null ? String(this.selectedPromotion.min_order_amount) : null,
      min_quantity: this.selectedPromotion.min_quantity != null ? String(this.selectedPromotion.min_quantity) : null,
      valid_from: this.selectedPromotion.valid_from ? new Date(this.selectedPromotion.valid_from).toISOString() : null,
      valid_to: this.selectedPromotion.valid_to ? new Date(this.selectedPromotion.valid_to).toISOString() : null
    };

    this.http.put(`${this.baseUrl}/api/promotions/${this.selectedPromotion.id}`, payload).subscribe({
      next: () => {
        
        // endpoint to restore the promotion's correct active status after the update succeeds.
        const currentStatus = Boolean(this.selectedPromotion.is_active);
        
        this.http.patch(`${this.baseUrl}/api/promotions/${this.selectedPromotion.id}/status`, {
          is_active: currentStatus
        }).subscribe({
          next: () => {
            this.isUpdatingPromotion = false;
            this.toasty.success("Promotion updated successfully!", "Success");
            this.getPromotions();
            this.closePromotionModal();
          },
          error: (err) => {
            this.isUpdatingPromotion = false;
            console.error('Error restoring promotion status:', err);
            // Still close and refresh, but warn them
            this.toasty.success("Promotion updated, but status restore failed.", "Warning");
            this.getPromotions();
            this.closePromotionModal();
          }
        });
      },
      error: (err) => {
        this.isUpdatingPromotion = false;
        console.error('Error updating promotion:', err);
        this.toasty.error("Failed to update promotion.", "Error");
      }
    });
  }
}
