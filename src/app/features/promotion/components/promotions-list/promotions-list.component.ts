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

@Component({
  selector: "app-list",
  imports: [
    CommonModule,
    TranslateModule,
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
}
