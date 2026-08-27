import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';
import { ToastyService } from '../../../../core/services/toasty.service';

@Component({
  selector: 'app-supplier-list',
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './supplier-list.component.html',
})
export class SupplierListComponent implements OnInit {
  private baseUrl = environment.baseUrl;

  public summaryStats = {
    totalActive: '0',
    activeGrowth: '',
    totalOutstanding: 'SAR 0.00',
    nearCreditLimit: 0,
  };

  public partners: any[] = [];
  public searchQuery: string = '';
  public selectedRole: string = 'All';
  public selectedStatus: string = 'Active';

  constructor(
    private router: Router,
    private http: HttpClient,
    private toasty: ToastyService,
  ) {}

  ngOnInit() {
    this.getPartners();
  }

  getPartners(): void {
    const storeData = JSON.parse(localStorage.getItem('store_data') || '{}');
    if (!storeData.organization_id) return;

    this.http
      .get<any>(`${this.baseUrl}/api/business-partners`, {
        params: {
          organization_id: storeData.organization_id,
        },
      })
      .subscribe({
        next: (res) => {
          // Handle standard list wrapping.
          const dataList = res.data || res;
          this.partners = Array.isArray(dataList)
            ? dataList.map((p) => this.mapPartnerToUI(p))
            : [];
          this.updateSummaryStats();
        },
        error: (err) => {
          console.error('Failed to load partners', err);
          this.toasty.error('Failed to load business partners');
        },
      });
  }

  deletePartner(id: number | string): void {
    if (!confirm('Are you sure you want to delete this business partner?')) {
      return;
    }
    this.http.delete(`${this.baseUrl}/api/business-partners/${id}`).subscribe({
      next: () => {
        this.toasty.success('Business partner deleted successfully');
        this.getPartners(); // Refresh list
      },
      error: (err) => {
        console.error('Failed to delete partner', err);
        this.toasty.error('Failed to delete business partner');
      },
    });
  }

  public selectedPartner: any = null;
  public editForm: any = {};

  viewDetails(p: any): void {
    if (this.selectedPartner && this.selectedPartner.id === p.id) {
      this.cancelEdit();
      return;
    }
    this.selectedPartner = p;
    this.editForm = {
      name: p.rawPartner.name,
      code: p.rawPartner.code,
      partner_role: p.rawPartner.partner_role,
      tax_id: p.rawPartner.tax_id,
      credit_limit: parseFloat(p.rawPartner.credit_limit || 0),
      is_active: p.rawPartner.is_active,
    };
  }

  cancelEdit(): void {
    this.selectedPartner = null;
    this.editForm = {};
  }

  saveEdit(): void {
    if (!this.selectedPartner) return;

    // Explicitly pick the fields to update so we don't send nested arrays like contacts/addresses
    const payload = {
      name: this.editForm.name,
      code: this.editForm.code,
      partner_role: this.editForm.partner_role,
      tax_id: this.editForm.tax_id,
      credit_limit: this.editForm.credit_limit.toString(),
      is_active: this.editForm.is_active,
      organization_id: this.selectedPartner.rawPartner.organization_id,
      currency_code: this.selectedPartner.rawPartner.currency_code,
      payment_terms_id: this.selectedPartner.rawPartner.payment_terms_id,
      sales_rep_user_id: this.selectedPartner.rawPartner.sales_rep_user_id,
      metadata: this.selectedPartner.rawPartner.metadata,
    };

    this.http
      .put(
        `${this.baseUrl}/api/business-partners/${this.selectedPartner.id}`,
        payload,
      )
      .subscribe({
        next: () => {
          this.toasty.success('Business partner updated successfully');
          this.selectedPartner = null;
          this.getPartners();
        },
        error: (err) => {
          console.error('Failed to update partner', err);
          this.toasty.error('Failed to update business partner');
        },
      });
  }

  mapPartnerToUI(p: any): any {
    let roleClass = 'bg-gray-200 text-gray-800';
    if (p.partner_role?.toLowerCase() === 'supplier')
      roleClass = 'bg-blue-100 text-blue-800';
    else if (p.partner_role?.toLowerCase() === 'customer')
      roleClass = 'bg-purple-100 text-purple-800';

    let status = p.is_active ? 'Active' : 'Hold';
    let statusClass = p.is_active
      ? 'bg-green-100 text-green-700'
      : 'bg-orange-100 text-orange-700';

    const balance = parseFloat(p.outstanding_balance || 0);
    const limit = parseFloat(p.credit_limit || 0);
    const currency = p.currency_code || 'SAR';

    // Extract primary contact and default address
    const primaryContact =
      p.contacts?.find((c: any) => c.is_primary) || p.contacts?.[0] || null;
    const primaryAddress =
      p.addresses?.find((a: any) => a.is_default) || p.addresses?.[0] || null;

    return {
      id: p.id,
      initials: (p.name || 'BP').substring(0, 2).toUpperCase(),
      name: p.name,
      code: p.code,
      role: p.partner_role || 'Both',
      roleClass,
      taxId: p.tax_id || '-',
      creditLimit: `${currency} ${limit.toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
      outstandingBalance: `${currency} ${balance.toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
      isOutstandingHigh: limit > 0 && balance >= limit * 0.8,
      status,
      statusClass,
      rawBalance: balance,
      rawLimit: limit,
      primaryContact,
      primaryAddress,
      createdAt: p.created_at,
      rawPartner: p,
    };
  }

  updateSummaryStats() {
    const activeCount = this.partners.filter(
      (p) => p.status === 'Active',
    ).length;
    const totalOut = this.partners.reduce((sum, p) => sum + p.rawBalance, 0);
    const nearLimit = this.partners.filter((p) => p.isOutstandingHigh).length;

    this.summaryStats = {
      totalActive: activeCount.toLocaleString(),
      activeGrowth: '+0 this month', // Placeholder for now
      totalOutstanding: `SAR ${(totalOut / 1000000).toFixed(1)}M`,
      nearCreditLimit: nearLimit,
    };
  }

  createPartner() {
    this.router.navigate(['/suppliers/add-supplier']);
  }
}
