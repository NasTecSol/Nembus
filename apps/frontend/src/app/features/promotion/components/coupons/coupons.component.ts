import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, HostListener } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../../core/services/auth.service';
import { environment } from '../../../../../environments/environment';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

@Component({
  selector: 'app-coupons',
  imports: [CommonModule, TranslateModule, RouterModule, FormsModule, ...ERP_UI_KIT],
  templateUrl: './coupons.component.html'
})
export class CouponsComponent implements OnInit {
  private http = inject(HttpClient);
  private authService = inject(AuthService);
  private baseUrl = environment.baseUrl;
  public printCodes: string[] = [];
  public printDate: string = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  public printPromoValueNum = '0';
  public printIsPercentage = false;
  public printLimitText = '';
  public printPromoName = '';
  public printPromoDesc = '';
  public printStoreName = '';
  public printExpiryDate = '';

  public promotions: any[] = [];
  public activeRow: any = null;
  isPanelOpen = false;
  isPreparingPrint = false;
  batchName = 'Special Event Batch';
  batchQuantity = 10;
  batchCodeLength = 8;
  batchPrefix = '';
  batchSuffix = '';

  public _searchQuery: string = '';
  get searchQuery(): string { return this._searchQuery; }
  set searchQuery(val: string) { this._searchQuery = val; this.currentPage = 1; }
  public availableStatuses = ['Live', 'Inactive', 'Expired'];
  public selectedStatuses: string[] = [];
  public isStatusDropdownOpen = false;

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

  toggleStatusFilter(status: string) {
    const idx = this.selectedStatuses.indexOf(status);
    if (idx > -1) this.selectedStatuses.splice(idx, 1);
    else this.selectedStatuses.push(status);
  }

  clearFilters() {
    this.searchQuery = '';
    this.currentPage = 1;
    this.selectedStatuses = [];
  }

  get filteredPromotions(): any[] {
    return this.promotions.filter(p => {
      // 1. Search Query
      const query = (this.searchQuery || '').toLowerCase();
      const code = (p.coupon_code || p.code || '').toLowerCase();
      const name = (p.name || '').toLowerCase();
      const matchesSearch = !query || code.includes(query) || name.includes(query);
      
      // 2. Status
      let status = 'Inactive';
      if (this.isPromotionExpired(p)) status = 'Expired';
      else if (p.is_active) status = 'Live';

      const matchesStatus = this.selectedStatuses.length === 0 || this.selectedStatuses.includes(status);

      return matchesSearch && matchesStatus;
    });
  }

  public loading: boolean = true;
  
  public stats = {
    total: 0,
    active: 0,
    redemptionRate: 0,
    revenueImpact: 0
  };

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    const target = event.target as HTMLElement;
    if (!target.closest('.filter-dropdown-container')) {
      this.isStatusDropdownOpen = false;
    }
  }

  public copiedCode: string | null = null;
  copyCode(code: string, event: Event) {
    event.stopPropagation();
    navigator.clipboard.writeText(code).then(() => {
      this.copiedCode = code;
      setTimeout(() => this.copiedCode = null, 2000);
    });
  }

  public currentPage: number = 1;
  public itemsPerPage: number = 10;
  
  get paginatedPromotions(): any[] {
    const startIndex = (this.currentPage - 1) * this.itemsPerPage;
    return this.filteredPromotions.slice(startIndex, startIndex + this.itemsPerPage);
  }

  get totalPages(): number {
    return Math.ceil(this.filteredPromotions.length / this.itemsPerPage) || 1;
  }
  
  changePage(delta: number) {
    const newPage = this.currentPage + delta;
    if (newPage >= 1 && newPage <= this.totalPages) {
      this.currentPage = newPage;
    }
  }

  ngOnInit(): void {
    this.loadPromotions();
  }

  loadPromotions(): void {
    this.loading = true;
    const orgId = this.authService.getOrganizationId();
    this.http.get<any>(`${this.baseUrl}/api/promotions?organization_id=${orgId}`).subscribe({
      next: (res) => {
        if (res && res.statusCode === 200) {
          this.promotions = res.data || [];
          this.calculateStats();
          if (this.promotions.length > 0) {
            this.activeRow = this.promotions[0];
          }
        }
        this.loading = false;
      },
      error: (err) => {
        console.error('Error fetching promotions', err);
        this.loading = false;
      }
    });
  }

  calculateStats() {
    this.stats.total = this.promotions.length;
    this.stats.active = this.promotions.filter(p => p.is_active).length;
    
    let totalUsed = 0;
    let totalLimit = 0;
    
    this.promotions.forEach(p => {
      totalUsed += (p.usage_count || 0);
      if (p.usage_limit) {
        totalLimit += p.usage_limit;
      }
    });
    
    if (totalLimit > 0) {
      this.stats.redemptionRate = (totalUsed / totalLimit) * 100;
    }
  }

  setActiveRow(row: any) {
    this.activeRow = row;
    this.batchName = row.name;
    this.batchQuantity = 10;
    this.isPanelOpen = true;
  }

  closePanel() {
    this.isPanelOpen = false;
    this.isPreparingPrint = false;
  }

  generateAndPrintBatch() {
    if (!this.batchQuantity || this.batchQuantity <= 0) return;
    
    this.isPreparingPrint = true;
    
    const masterCode = this.activeRow?.coupon_code || this.activeRow?.code || 'VOUCHER';
    
    this.printCodes = [];
    for (let i = 0; i < this.batchQuantity; i++) {
      this.printCodes.push(masterCode);
    }
    
    const selectedPromo = this.activeRow;
    this.printPromoName = selectedPromo ? selectedPromo.name : 'Special Discount';
    this.printPromoDesc = selectedPromo ? (selectedPromo.description || '') : '';
    
    try {
      const storeDataStr = localStorage.getItem('store_data');
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        this.printStoreName = storeData.name || storeData.store_name || storeData.storeName || 'STORE RETAILS';
      }
    } catch (e) {
      console.error(e);
    }
    this.printPromoValueNum = selectedPromo?.discount_value != null ? selectedPromo.discount_value.toString() : '0';
    this.printIsPercentage = selectedPromo?.promotion_type === 'percentage_discount';
    this.printLimitText = selectedPromo?.usage_limit ? selectedPromo.usage_limit + '<br>PER CUST' : 'UNLIMITED<br>USES';
    this.printExpiryDate = selectedPromo?.valid_to ? new Date(selectedPromo.valid_to).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase() : 'NO EXPIRY';
    
    setTimeout(() => {
      this.isPreparingPrint = false;
      this.isPanelOpen = false;
      
      // Wait a tiny bit for the modal to close in the DOM before opening print dialog
      setTimeout(() => {
        window.print();
      }, 100);
    }, 400);
  }
}
