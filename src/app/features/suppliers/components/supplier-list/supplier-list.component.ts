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
  private readonly baseUrl = environment.baseUrl;

  public summaryStats = {
    totalActive: '0',
    activeGrowth: '',
    totalOutstanding: 'SAR 0.00',
    nearCreditLimit: 0,
  };

  public partners: any[] = [];
  public searchQuery = '';
  public selectedRole = 'All';
  public selectedStatus = 'Active';

  constructor(
    private router: Router,
    private http: HttpClient,
    private toasty: ToastyService,
  ) {}

  ngOnInit(): void {
    this.getBusinessPartners();
  }

  getBusinessPartners(): void {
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
        this.getBusinessPartners(); // Refresh list
      },
      error: (err) => {
        console.error('Failed to delete partner', err);
        this.toasty.error('Failed to delete business partner');
      },
    });
  }

  public selectedPartner: any = null;

  mapPartnerToUI(p: any): any {
    const role = p.partner_role?.toLowerCase();
    const roleClass =
      role === 'supplier'
        ? 'bg-blue-100 text-blue-800'
        : role === 'customer'
          ? 'bg-purple-100 text-purple-800'
          : 'bg-gray-200 text-gray-800';

    const status = p.is_active ? 'Active' : 'Hold';
    const statusClass = p.is_active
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
    this.router.navigate(['/suppliers/new']);
  }

  editPartner(id: number): void {
    this.router.navigate(['/suppliers/update-supplier', id]);
  }
}
