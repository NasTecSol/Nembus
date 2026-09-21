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

  // Pagination State
  public currentPage: number = 1;
  public pageSize: number = 50;
  public totalCount: number = 0;
  public totalPages: number = 1;
  public readonly pageSizeOptions: number[] = [10, 25, 50, 100];
  public isLoading: boolean = false;

  constructor(
    private router: Router,
    private http: HttpClient,
    private toasty: ToastyService,
  ) {}

  ngOnInit(): void {
    this.getBusinessPartners(1);
  }

  getBusinessPartners(page: number = this.currentPage): void {
    const storeData = JSON.parse(localStorage.getItem('store_data') || '{}');
    const orgId = storeData.organization_id || 1;
    this.currentPage = page;
    this.isLoading = true;

    this.http
      .get<any>(`${this.baseUrl}/api/business-partners`, {
        params: {
          organization_id: orgId,
          page: this.currentPage,
          limit: this.pageSize,
        },
      })
      .subscribe({
        next: (res) => {
          this.isLoading = false;
          let dataList: any[] = [];

          if (res?.data && Array.isArray(res.data.data)) {
            // Paginated format: { statusCode: 200, data: { data: [...], total_count: 5, page: 1, limit: 50, total_pages: 1 } }
            dataList = res.data.data;
            this.totalCount = res.data.total_count ?? dataList.length;
            this.currentPage = res.data.page ?? page;
            this.pageSize = res.data.limit ?? this.pageSize;
            this.totalPages = res.data.total_pages ?? (Math.ceil(this.totalCount / (this.pageSize || 1)) || 1);
          } else if (res?.data && Array.isArray(res.data)) {
            dataList = res.data;
            this.totalCount = res.total_count ?? res.total ?? dataList.length;
            this.currentPage = res.page ?? page;
            this.pageSize = res.limit ?? this.pageSize;
            this.totalPages = res.total_pages ?? (Math.ceil(this.totalCount / (this.pageSize || 1)) || 1);
          } else if (Array.isArray(res)) {
            dataList = res;
            this.totalCount = dataList.length;
            this.totalPages = Math.ceil(this.totalCount / (this.pageSize || 1)) || 1;
          }

          this.partners = dataList.map((p) => this.mapPartnerToUI(p));
          this.updateSummaryStats();
        },
        error: (err) => {
          this.isLoading = false;
          console.error('Failed to load partners', err);
          this.toasty.error('Failed to load business partners');
        },
      });
  }

  public get showingFrom(): number {
    if (this.totalCount === 0 || this.partners.length === 0) return 0;
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  public get showingTo(): number {
    if (this.totalCount === 0) return 0;
    return Math.min(this.currentPage * this.pageSize, this.totalCount);
  }

  public get pageTokens(): Array<number | '...'> {
    const total = this.totalPages;
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const tokens: Array<number | '...'> = [1];
    const start = Math.max(2, this.currentPage - 1);
    const end = Math.min(total - 1, this.currentPage + 1);
    
    if (start > 2) tokens.push('...');
    for (let page = start; page <= end; page++) {
      tokens.push(page);
    }
    if (end < total - 1) tokens.push('...');
    tokens.push(total);
    return tokens;
  }

  public setPage(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.currentPage || this.isLoading) return;
    this.getBusinessPartners(page);
  }

  public onPageSizeChange(newSize?: any): void {
    if (newSize) {
      this.pageSize = Number(newSize);
    }
    this.currentPage = 1;
    this.getBusinessPartners(1);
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
