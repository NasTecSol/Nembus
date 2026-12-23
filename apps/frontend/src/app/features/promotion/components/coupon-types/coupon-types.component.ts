import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { AuthService } from '../../../../core/services/auth.service';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

export interface CouponTypeRow {
  number: number;
  code: string;
  name: string;
}

@Component({
  selector: 'app-coupon-types',
  imports: [CommonModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: './coupon-types.component.html',
})
export class CouponTypesComponent implements OnInit {
  private readonly baseUrl = environment.baseUrl;

  public discountOffers: CouponTypeRow[] = [];
  public activeRow: CouponTypeRow | null = null;
  public isLoading = false;
  public errorMessage = '';

  constructor(private http: HttpClient, private authService: AuthService) {}

  ngOnInit(): void {
    this.loadCouponTypes();
  }

  loadCouponTypes(): void {
    const orgId = this.authService.getOrganizationId();
    this.isLoading = true;
    this.errorMessage = '';
    this.http
      .get<any>(
        `${this.baseUrl}/api/promotions?organization_id=${orgId}&limit=200&offset=0`
      )
      .subscribe({
        next: (res) => {
          const rows: any[] = Array.isArray(res?.data) ? res.data : [];
          this.discountOffers = rows
            .filter(
              (p) =>
                !!p?.coupon_code ||
                String(p?.promotion_type || '').toLowerCase().includes('coupon')
            )
            .map((p) => ({
              number: Number(p.id),
              code: String(p.coupon_code || p.code || ''),
              name: String(p.name ?? ''),
            }));
          this.activeRow = this.discountOffers[0] ?? null;
          this.isLoading = false;
        },
        error: (err) => {
          this.isLoading = false;
          this.discountOffers = [];
          this.activeRow = null;
          this.errorMessage =
            err?.error?.message || 'Failed to load coupon types.';
        },
      });
  }

  setActiveRow(row: CouponTypeRow): void {
    this.activeRow = row;
  }
}
