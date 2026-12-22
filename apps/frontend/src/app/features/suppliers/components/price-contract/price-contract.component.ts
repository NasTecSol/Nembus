import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';
import { ToastyService } from '../../../../core/services/toasty.service';
import { AuthService } from '../../../../core/services/auth.service';

export interface CreateBPPriceContractRequest {
  contract_price: number;
  discount_percentage?: number;
  is_active: boolean;
  min_quantity: number;
  notes?: string;
  organization_id: number;
  partner_id: number;
  product_id: number;
  product_variant_id?: number;
  valid_from: string; // YYYY-MM-DD
  valid_to: string;   // YYYY-MM-DD
}

interface PriceContract {
  id: number;
  organization_id: number;
  partner_id: number;
  contract_type?: 'ITEM' | 'ORDER_TOTAL' | string;
  min_order_amount?: number | null;
  product_id: number;
  product_variant_id: number | null;
  uom_id?: number | null;
  uom_name?: string | null;
  uom_code?: string | null;

  contract_price: number;
  discount_type?: string | null;
  discount_percentage?: number | null;
  discount_amount?: number | null;
  min_quantity: number;

  valid_from: string;
  valid_to: string;

  is_active: boolean;
  notes: string | null;

  partner_name: string;
  partner_code: string;

  product_name: string;
  product_sku: string;

  variant_name: string | null;
  variant_sku: string | null;
}

interface BusinessPartner {
  id: number;
  organization_id: number;
  code: string;
  name: string;
  partner_role: string;
  is_active: boolean;
}

interface Product {
  product_id: number;
  id?: number;
  sku: string;
  name: string;
  is_active: boolean;
  is_purchasable: boolean;
  variants: ProductVariant[];
}

interface ProductVariant {
  id: number;
  variant_sku: string;
  variant_name: string;
}

interface PriceContractGroup {
  partner_id: number;
  partner_name: string;
  partner_code: string;
  contracts: PriceContract[];
  active_count: number;
}

import { TranslateModule } from '@ngx-translate/core';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

@Component({
  selector: 'app-price-contract',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: './price-contract.component.html',
})
export class PriceContractComponent implements OnInit {
  private readonly baseUrl = environment.baseUrl;

  currencyCode: string = localStorage.getItem('currency_code') || 'SAR';

  searchQuery = '';
  selectedStatusFilter = 'ALL';
  validThroughYear = '2025';

  stats = {
    activeContracts: 1428,
    activeGrowth: '+12.4%',
    avgDiscount: '8.42%',
    enterpriseClients: 84,
    expiringCount: 34,
    renewalPipeline: '$410k',
    totalValue: '$4.82M',
    targetPct: '92%',
  };

  // Dropdown options loaded from APIs
  partnersList: BusinessPartner[] = [];
  productsList: Product[] = [];

  // Product Search State
  productSearchTerm = '';
  showProductDropdown = false;

  // Table contracts
  priceContracts: PriceContract[] = [];
  isLoading = true;

  // Modal States
  showViewModal = false;
  showDeleteModal = false;
  isDeleting = false;

  selectedContract: PriceContract | null = null;
  contractToDelete: PriceContract | null = null;

  // Grouping state
  expandedPartnerId: number | null = null;

  // --------------------------------------------------------
  // Lifecycle & Constructor
  // --------------------------------------------------------
  constructor(
    private http: HttpClient,
    private toasty: ToastyService,
    private router: Router,
    private authService: AuthService
  ) {}

  ngOnInit(): void {
    this.fetchOrganizationCurrency();
    this.loadBusinessPartners();
    this.loadProducts();
    this.fetchPriceContracts();
  }

  fetchOrganizationCurrency(orgIdParam?: number): void {
    const orgId = orgIdParam || this.getOrganizationId() || 1;
    this.http.get<any>(`${this.baseUrl}/api/organizations/${orgId}`).subscribe({
      next: (res) => {
        let org = res?.data ?? res;
        if (Array.isArray(org) && org.length > 0) {
          org = org[0];
        }
        const code = org?.currency_code || org?.currency || org?.currencyCode;
        if (code) {
          this.currencyCode = String(code).trim().toUpperCase();
          localStorage.setItem('currency_code', this.currencyCode);
        }
      },
      error: () => {
        // Fallback: query /api/organizations list if single ID route differs
        this.http.get<any>(`${this.baseUrl}/api/organizations`).subscribe({
          next: (res) => {
            let list: any[] = [];
            if (Array.isArray(res?.data)) list = res.data;
            else if (Array.isArray(res)) list = res;
            const match = list.find((o: any) => Number(o.id) === Number(orgId)) || list[0];
            const code = match?.currency_code || match?.currency || match?.currencyCode;
            if (code) {
              this.currencyCode = String(code).trim().toUpperCase();
              localStorage.setItem('currency_code', this.currencyCode);
            }
          },
          error: (err) => console.warn('Failed to load organization currency:', err)
        });
      }
    });
  }

  toggleExpand(partnerId: number): void {
    this.expandedPartnerId =
      this.expandedPartnerId === partnerId ? null : partnerId;
  }

  get filteredGroupedContracts(): PriceContractGroup[] {
    let contracts = [...this.priceContracts];

    const query = this.searchQuery.trim().toLowerCase();

    if (query) {
      contracts = contracts.filter(
        (contract) =>
          contract.partner_name?.toLowerCase().includes(query) ||
          contract.product_name?.toLowerCase().includes(query),
      );
    }
    
    if (this.selectedStatusFilter !== 'ALL') {
          const isActive = this.selectedStatusFilter === 'ACTIVE';
          contracts = contracts.filter(
            (contract) => contract.is_active === isActive,
          );
        }

    const groups = new Map<number, PriceContractGroup>();    
    
    for (const contract of contracts) {
      let group = groups.get(contract.partner_id);

      if (!group) {
        group = {
          partner_id: contract.partner_id,
          partner_name: contract.partner_name,
          partner_code: contract.partner_code,
          contracts: [],
          active_count: 0,
        };

        groups.set(contract.partner_id, group);
      }

      group.contracts.push(contract);

      if (contract.is_active) {
        group.active_count++;
      }
    }

    return Array.from(groups.values());
  }

  // --------------------------------------------------------
  // API Calls & Data Fetching
  // --------------------------------------------------------
  getOrganizationId(): number {
    return this.authService.getOrganizationId();
  }

  loadBusinessPartners(): void {
    const organizationId = this.getOrganizationId();

    this.http
      .get<any>(`${this.baseUrl}/api/business-partners`, {
        params: { organization_id: organizationId },
      })
      .subscribe({
        next: (response) => {
          const list = response?.data?.data || response?.data || response;
          this.partnersList = Array.isArray(list) ? list : [];
        },
        error: (error) => {
          console.error('Failed to fetch business partners:', error);
          this.partnersList = [];
        },
      });
  }

  loadProducts(): void {
    const organizationId = this.getOrganizationId();

    this.http
      .get<any>(`${this.baseUrl}/api/products/master-catalog`, {
        params: { organization_id: organizationId },
      })
      .subscribe({
        next: (response) => {
          this.productsList = response.data.data;
        },
        error: (error) => {
          console.error('Failed to fetch products:', error);
        },
      });
  }

  fetchPriceContracts(): void {
    const organizationId = this.getOrganizationId();
    this.isLoading = true;

    this.http
      .get<any>(`${this.baseUrl}/api/bp-price-contracts`, {
        params: { organization_id: organizationId },
      })
      .subscribe({
        next: (response) => {
          const raw = Array.isArray(response.data) ? response.data : (Array.isArray(response) ? response : []);
          this.priceContracts = raw.map((c: any) => {
            const isOrderTotal = c.contract_type === 'ORDER_TOTAL' || (!c.product_id && c.product_id !== 0);
            return {
              ...c,
              contract_type: isOrderTotal ? 'ORDER_TOTAL' : (c.contract_type || 'ITEM'),
              min_order_amount: Number(c.min_order_amount) || 0,
              product_name: isOrderTotal ? 'All Products (Order Total Threshold)' : (c.product_name || 'Item'),
              uom_id: c.uom_id ? Number(c.uom_id) : null,
              uom_name: c.uom_name || c.uom_code || null,
              uom_code: c.uom_code || c.uom_name || null
            };
          });
          this.isLoading = false;
        },
        error: (error) => {
          console.warn(
            'Using existing price contracts list (API returned error):',
            error,
          );
          this.isLoading = false;
        },
      });
  }


  getContractStatus(isActive: boolean): 'ACTIVE' | 'INACTIVE' {
    return isActive ? 'ACTIVE' : 'INACTIVE';
  }

  toggleStatus(contract: PriceContract): void {
    const isActive = !contract.is_active;

    this.http
      .patch(
        `${this.baseUrl}/api/bp-price-contracts/${contract.id}/toggle`,
        { is_active: isActive },
      )
      .subscribe({
        next: () => {
          contract.is_active = isActive;
          this.toasty.success('Contract status updated');
        },
        error: (error) => {
          console.error('Error toggling status:', error);
          this.toasty.error('Failed to update contract status');
        },
      });
  }

  get filteredContracts(): PriceContract[] {
    const query = this.searchQuery.trim().toLowerCase();

    return this.priceContracts.filter((contract) => {
      if (
        this.selectedStatusFilter === 'ACTIVE' &&
        !contract.is_active
      ) {
        return false;
      }

      if (
        this.selectedStatusFilter === 'INACTIVE' &&
        contract.is_active
      ) {
        return false;
      }

      if (
        query &&
        !contract.partner_name?.toLowerCase().includes(query) &&
        !contract.product_name?.toLowerCase().includes(query)
      ) {
        return false;
      }

      return true;
    });
  }

  // --------------------------------------------------------
  // Computed Properties & Helpers
  // --------------------------------------------------------
  get filteredProductsList(): Product[] {
    const term = this.productSearchTerm.toLowerCase().trim();

    if (!term) {
      return this.productsList.slice(0, 50);
    }

    return this.productsList
      .filter(
        product =>
          product.name.toLowerCase().includes(term) ||
          product.sku.toLowerCase().includes(term)
      )
      .slice(0, 50);
  }

  hideProductDropdown(): void {
    setTimeout(() => {
      this.showProductDropdown = false;
    }, 200); // Small delay to allow click event to fire on dropdown item
  }





  newPriceContract(): void {
    this.router.navigate(['/suppliers/priceContract/new']);
  }


  openEditModal(contract: any): void {
    this.router.navigate(['/suppliers/priceContract/edit', contract.partner_id], { 
      state: { partnerName: contract.partner_name, partnerId: contract.partner_id } 
    });
  }

  openViewModal(contract: PriceContract): void {
    this.selectedContract = contract;
    this.showViewModal = true;
  }

  closeViewModal(): void {
    this.showViewModal = false;
    this.selectedContract = null;
  }

  openDeleteModal(contract: PriceContract): void {
    this.contractToDelete = contract;
    this.showDeleteModal = true;
  }

  closeDeleteModal(): void {
    this.showDeleteModal = false;
    this.contractToDelete = null;
  }

  confirmDelete(): void {
    if (!this.contractToDelete) {
      return;
    }
    const id = this.contractToDelete.id;
    this.isDeleting = true;
    this.http.delete(`${this.baseUrl}/api/bp-price-contracts/${id}`).subscribe({
      next: () => {
        this.priceContracts = this.priceContracts.filter(
          (contract) => contract.id !== id,
        );
        this.toasty.success('Price contract deleted successfully');
        this.closeDeleteModal();
      },
      error: (err) => {
        console.error('Error deleting price contract:', err);
        this.toasty.error('Failed to delete price contract');
      },
      complete: () => {
        this.isDeleting = false;
      },
    });
  }
}
