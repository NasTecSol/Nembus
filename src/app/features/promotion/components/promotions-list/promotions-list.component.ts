import { CommonModule } from "@angular/common";
import { Component, OnInit } from "@angular/core";
import { TranslateModule } from "@ngx-translate/core";
import { HttpClient } from "@angular/common/http";
import { DiscountOffersComponent } from "../discount-offers/discount-offers.component";
import { CouponsComponent } from "../coupons/coupons.component";
import { CouponTypesComponent } from "../coupon-types/coupon-types.component";
import { MembershipComponent } from "../membership/membership.component";
import { Router } from "@angular/router";
import { environment } from "../../../../../environments/environment";
import { FormsModule } from "@angular/forms";

@Component({
  selector: "app-list",
  imports: [
    CommonModule,
    TranslateModule,
    FormsModule
  ],
  templateUrl: "./promotions-list.component.html",
})
export class PromotionsListComponent implements OnInit {
  private baseUrl = environment.baseUrl;
  public tabs: string[] = [
    "Promotions",
    "Discount Offers",
    "Coupons",
    "Membership Points",
  ];

  public promotionsTab: any = {
    "Promotions": "PROMOTIONS.PROMOTIONS",
    "Discount Offers": "PROMOTIONS.DISCOUNT_OFFERS",
    "Coupons": "PROMOTIONS.COUPONS",
    "Membership Points": "PROMOTIONS.MEMBERSHIP_POINTS"
};


  public activeTab: string = this.tabs[0];

  public couponTabs: string[] = ["Coupons", "Coupon Types"];

  public couponActiveTab: string = this.couponTabs[0];

  public promotions: any[] = [];

  constructor(private router: Router,
    private http: HttpClient
  ) {}

  ngOnInit(): void {
    this.getPromotions();
  }

  getPromotions(): void {
  const storeData = JSON.parse(localStorage.getItem('store_data') || '{}');

  this.http
    .get<any>(`${this.baseUrl}/api/promotions`, {
      params: {
        organization_id: storeData.organization_id
      }
    })
    .subscribe({
      next: (res) => {
        this.promotions = res.data;
        console.log(this.promotions);
      },
      error: (err) => {
        console.error(err);
      }
    });
}

  setActiveTab(tab: string) {
    this.activeTab = tab;
  }
  setCouponActiveTab(tab: string) {
    this.couponActiveTab = tab;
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

  public showPromotionModal: boolean = false;
  public selectedPromotion: any = null;

  deletePromotion(id: number): void {
    if (confirm('Are you sure you want to delete this promotion?')) {
      this.http.delete(`${this.baseUrl}/api/promotions/${id}`).subscribe({
        next: () => {
          this.getPromotions();
        },
        error: (err) => {
          console.error('Error deleting promotion:', err);
        }
      });
    }
  }

  viewPromotion(promotion: any): void {
    this.selectedPromotion = { ...promotion };
    if (this.selectedPromotion.valid_from) {
      this.selectedPromotion.valid_from = new Date(this.selectedPromotion.valid_from).toISOString().slice(0, 16);
    }
    if (this.selectedPromotion.valid_to) {
      this.selectedPromotion.valid_to = new Date(this.selectedPromotion.valid_to).toISOString().slice(0, 16);
    }
    this.showPromotionModal = true;
  }

  closePromotionModal(): void {
    this.showPromotionModal = false;
    this.selectedPromotion = null;
  }

  updatePromotion(): void {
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
        alert('Promotion updated successfully!');
        this.getPromotions();
        this.closePromotionModal();
      },
      error: (err) => {
        console.error('Error updating promotion:', err);
        alert('Failed to update promotion. Please check the console for details.');
      }
    });
  }
}
