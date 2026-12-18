import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { AuthService } from '../../../../core/services/auth.service';

export interface MembershipOfferRow {
  number: number;
  code: string;
  name: string;
}

@Component({
  selector: 'app-membership',
  imports: [CommonModule, TranslateModule],
  templateUrl: './membership.component.html',
})
export class MembershipComponent implements OnInit {
  private readonly baseUrl = environment.baseUrl;

  public discountOffers: MembershipOfferRow[] = [];
  public activeRow: MembershipOfferRow | null = null;
  public isLoading = false;
  public errorMessage = '';

  constructor(private http: HttpClient, private authService: AuthService) {}

  ngOnInit(): void {
    this.loadMembershipOffers();
  }

  loadMembershipOffers(): void {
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
                String(p?.promotion_type || '').toLowerCase().includes('member') ||
                (Array.isArray(p?.target_customer_tiers) &&
                  p.target_customer_tiers.length > 0)
            )
            .map((p) => ({
              number: Number(p.id),
              code: String(p.code ?? ''),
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
            err?.error?.message || 'Failed to load membership offers.';
        },
      });
  }

  setActiveRow(row: MembershipOfferRow): void {
    this.activeRow = row;
  }
}
