import { CommonModule } from "@angular/common";
import { Component, OnInit } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { TranslateModule } from "@ngx-translate/core";
import { ToastrService } from "ngx-toastr";
import { environment } from "../../../../../environments/environment";
import { AuthService } from "../../../../core/services/auth.service";
import { AddModalComponent } from "../add-modal/add-modal.component";
import { ERP_UI_KIT } from "../../../../shared/ui-kit";

export interface DiscountOfferRow {
  number: number;
  code: string;
  name: string;
}

const DISCOUNT_OFFER_TYPES = [
  "percentage_discount",
  "fixed_discount",
  "bucket_combo",
  "bundle_price",
];

@Component({
  selector: "app-discount-offers",
  imports: [CommonModule, TranslateModule, AddModalComponent, ...ERP_UI_KIT],
  templateUrl: "./discount-offers.component.html",
})
export class DiscountOffersComponent implements OnInit {
  private readonly baseUrl = environment.baseUrl;

  public discountOffers: DiscountOfferRow[] = [];
  public activeRow: DiscountOfferRow | null = null;
  public isLoading = false;
  public isSaving = false;
  public errorMessage = "";
  public isAddModalOpen = false;

  constructor(
    private http: HttpClient,
    private authService: AuthService,
    private toastr: ToastrService
  ) {}

  ngOnInit(): void {
    this.loadOffers();
  }

  loadOffers(): void {
    const orgId = this.authService.getOrganizationId();
    this.isLoading = true;
    this.errorMessage = "";
    this.http
      .get<any>(
        `${this.baseUrl}/api/promotions?organization_id=${orgId}&limit=200&offset=0`
      )
      .subscribe({
        next: (res) => {
          const rows: any[] = Array.isArray(res?.data) ? res.data : [];
          this.discountOffers = rows
            .filter((p) =>
              DISCOUNT_OFFER_TYPES.includes(String(p?.promotion_type || ""))
            )
            .map((p) => ({
              number: Number(p.id),
              code: String(p.code ?? ""),
              name: String(p.name ?? ""),
            }));
          this.activeRow = this.discountOffers[0] ?? null;
          this.isLoading = false;
        },
        error: (err) => {
          this.isLoading = false;
          this.discountOffers = [];
          this.activeRow = null;
          this.errorMessage =
            err?.error?.message || "Failed to load discount offers.";
        },
      });
  }

  setActiveRow(row: DiscountOfferRow): void {
    this.activeRow = row;
  }

  openAddModal(): void {
    this.isAddModalOpen = true;
  }

  closeAddModal(): void {
    this.isAddModalOpen = false;
  }

  onAddModalSubmit(payload: { product: any; discount: any }): void {
    const discountValue = Number(payload?.discount);
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      this.toastr.warning("Enter a valid discount percentage.", "Discount Offer");
      return;
    }
    const orgId = this.authService.getOrganizationId();
    const now = new Date();
    const validTo = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const product = payload?.product;
    const code = `DISC-${now.getTime()}`;
    const name = product?.name
      ? `${product.name} ${discountValue}%`
      : `Discount ${discountValue}%`;
    this.isSaving = true;
    this.http
      .post<any>(`${this.baseUrl}/api/promotions`, {
        organization_id: orgId,
        code,
        name,
        promotion_type: "percentage_discount",
        discount_value: discountValue.toFixed(2),
        valid_from: now.toISOString(),
        valid_to: validTo.toISOString(),
        applies_to: "product",
        target_product_ids: product?.id ? [Number(product.id)] : [],
        is_active: true,
      })
      .subscribe({
        next: () => {
          this.isSaving = false;
          this.isAddModalOpen = false;
          this.toastr.success(`Discount offer ${code} created.`, "Saved");
          this.loadOffers();
        },
        error: (err) => {
          this.isSaving = false;
          this.toastr.error(
            err?.error?.message || "Failed to create discount offer.",
            "Error"
          );
        },
      });
  }
}
