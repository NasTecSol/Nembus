import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router, ActivatedRoute } from '@angular/router';
import { forkJoin, Observable, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { environment } from '../../../../../environments/environment';
import { ToastyService } from '../../../../core/services/toasty.service';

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
  sku: string;
  name: string;
  is_active: boolean;
  is_purchasable: boolean;
}

import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-add-price-contract',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './add-price-contract.component.html'
})
export class AddPriceContractComponent implements OnInit {
  // --------------------------------------------------------
  // State Variables
  // --------------------------------------------------------
  private baseUrl = environment.baseUrl;
  
  isEditMode = false;
  isSubmitting = false;

  // Partner State
  partnerId: number | undefined = undefined;
  partnerName: string = '';
  
  // List State
  pendingContracts: any[] = [];
  deletedContractIds: string[] = [];
  editingIndex: number = -1; 
  
  // Current Form State (Product Entry)
  formModel: any = this.getEmptyFormModel();
  
  partnersList: BusinessPartner[] = [];
  productsList: any[] = [];
  availableVariants: any[] = [];
  
  productSearchTerm: string = '';
  showProductDropdown: boolean = false;
  
  // --------------------------------------------------------
  // Lifecycle & Constructor
  // --------------------------------------------------------
  constructor(
    private http: HttpClient,
    private toasty: ToastyService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.loadBusinessPartners();
    this.loadProducts();
    
    this.route.paramMap.subscribe(params => {
      const id = params.get('id'); // Now represents Partner ID
      if (id) {
        this.isEditMode = true;
        this.partnerId = Number(id);
        
        const state = history.state;
        if (state && state.partnerName) {
          this.partnerName = state.partnerName;
        }
        
        this.loadPartnerContracts(this.partnerId);
      }
    });
  }

  // --------------------------------------------------------
  // API Calls & Data Fetching
  // --------------------------------------------------------
  getOrganizationId(): number {
  const storeData = JSON.parse(
    localStorage.getItem('store_data') || '{}'
  );

  if (!storeData.organization_id) {
    throw new Error('Organization ID not found in store_data');
  }

  return parseInt(storeData.organization_id, 10);
}

  // --------------------------------------------------------
  // Form & Interaction Management
  // --------------------------------------------------------
  getEmptyFormModel(): any {
    return {
      id: null, // null means new
      productId: undefined,
      productName: '',
      sku: '',
      variantId: null,
      variant: '',
      contractPrice: null,
      discountPct: 0,
      minQty: 1,
      validFrom: '',
      validTo: '',
      validityNote: '',
      status: 'ACTIVE'
    };
  }

  loadBusinessPartners(): void {
    const orgId = this.getOrganizationId();
    this.http.get<any>(`${this.baseUrl}/api/business-partners`, {
      params: { organization_id: orgId }
    }).subscribe({
      next: (res) => {
        this.partnersList = Array.isArray(res.data) ? res.data : [];
        if (this.isEditMode && this.partnerId && !this.partnerName) {
          const p = this.partnersList.find(x => x.id === this.partnerId);
          if (p) this.partnerName = p.name;
        }
      }
    });
  }

  loadProducts(): void {
    const orgId = this.getOrganizationId();
    this.http.get<any>(`${this.baseUrl}/api/products/master-catalog`, {
      params: { organization_id: orgId }
    }).subscribe({
      next: (res) => {
        const list = res.data?.data || res.data || res.products || res.items || res;
        this.productsList = Array.isArray(list) ? list : [];
      }
    });
  }
  
  loadPartnerContracts(partnerId: number): void {
    const orgId = this.getOrganizationId();
    this.http.get<any>(`${this.baseUrl}/api/bp-price-contracts`, {
      params: { organization_id: orgId }
    }).subscribe({
      next: (res) => {
        const all = Array.isArray(res.data) ? res.data : (Array.isArray(res) ? res : []);
        // Filter out contracts for this partner
        const partnerContracts = all.filter((c: any) => c.partner_id === partnerId);
        
        this.pendingContracts = partnerContracts.map((c: any) => ({
          id: c.id,
          productId: c.product_id,
          productName: c.product_name,
          sku: c.product_sku,
          variantId: c.product_variant_id,
          variant: c.variant_name || 'Base',
          contractPrice: c.contract_price,
          discountPct: c.discount_percentage,
          minQty: c.min_quantity,
          validFrom: c.valid_from ? c.valid_from.split('T')[0] : '',
          validTo: c.valid_to ? c.valid_to.split('T')[0] : '',
          validityNote: c.notes || '',
          status: c.is_active ? 'ACTIVE' : 'INACTIVE'
        }));
      }
    });
  }

  onPartnerSelect(partnerId: number): void {
    const partner = this.partnersList.find((p: any) => p.id === Number(partnerId));
    if (partner) {
      this.partnerId = partner.id;
      this.partnerName = partner.name;
    }
  }

  // --------------------------------------------------------
  // Computed Properties & Helpers
  // --------------------------------------------------------
  get filteredProductsList(): any[] {
    const term = this.productSearchTerm.toLowerCase().trim();
    if (!term) return this.productsList.slice(0, 50);
    return this.productsList.filter((p: any) => 
      (p.name || p.product_name || '').toLowerCase().includes(term) ||
      (p.sku || p.itemNo || '').toLowerCase().includes(term)
    ).slice(0, 50);
  }

  clearProductSelection(): void {
    this.formModel.productId = undefined;
    this.formModel.productName = '';
    this.formModel.sku = '';
    this.formModel.variantId = null;
    this.formModel.variant = '';
    this.availableVariants = [];
    this.productSearchTerm = '';
  }

  hideProductDropdown(): void {
    setTimeout(() => { this.showProductDropdown = false; }, 200);
  }

  selectProduct(prod: any): void {
    this.productSearchTerm = `${prod.name || prod.product_name} (${prod.sku || prod.itemNo || 'ID:' + (prod.id || prod.product_id)})`;
    this.showProductDropdown = false;
    this.onProductSelect(prod.id || prod.product_id);
  }

  onProductSelect(productIdStr: any): void {
    const productId = Number(productIdStr);
    const found = this.productsList.find((p: any) => p.id === productId || p.product_id === productId);
    if (found) {
      this.formModel.productId = found.id || found.product_id;
      this.formModel.productName = found.name || found.product_name;
      this.formModel.sku = found.sku || found.itemNo || '';
      this.availableVariants = found.variants || [];
      this.formModel.variantId = null;
      this.formModel.variant = '';
    } else {
      this.availableVariants = [];
      this.formModel.variantId = null;
      this.formModel.variant = '';
    }
  }

  onVariantSelect(variantIdStr: any): void {
    if (!variantIdStr) {
      this.formModel.variantId = null;
      this.formModel.variant = '';
      return;
    }
    const variantId = Number(variantIdStr);
    const found = this.availableVariants.find((v: any) => v.id === variantId || v.variant_id === variantId);
    if (found) {
      this.formModel.variantId = variantId;
      this.formModel.variant = found.name || found.variant_name;
    } else {
      this.formModel.variantId = null;
      this.formModel.variant = '';
    }
  }
  
  addToList(): void {
    if (!this.formModel.productId) {
      this.toasty.error('Please select a product');
      return;
    }
    if (this.formModel.contractPrice === null || this.formModel.contractPrice === undefined) {
      this.toasty.error('Please enter a contract price');
      return;
    }
    if (!this.formModel.validFrom || !this.formModel.validTo) {
      this.toasty.error('Please select validity dates');
      return;
    }

    const itemToSave = { ...this.formModel };
    
    if (this.editingIndex >= 0) {
      this.pendingContracts[this.editingIndex] = itemToSave;
      this.toasty.success('Updated item in list');
    } else {
      this.pendingContracts.push(itemToSave);
    }
    
    this.resetForm();
  }
  
  editListItem(index: number): void {
    this.editingIndex = index;
    this.formModel = { ...this.pendingContracts[index] };
    this.formModel.variantId = this.formModel.variantId ? Number(this.formModel.variantId) : null;
    this.productSearchTerm = `${this.formModel.productName} (${this.formModel.sku})`;
    
    // Attempt to load variants for the selected product so the dropdown works
    const found = this.productsList.find((p: any) => p.id === this.formModel.productId || p.product_id === this.formModel.productId);
    this.availableVariants = found?.variants || [];
  }
  
  removeListItem(index: number): void {
    const item = this.pendingContracts[index];
    if (item.id) {
      // It's an existing contract, mark for deletion
      this.deletedContractIds.push(item.id);
    }
    this.pendingContracts.splice(index, 1);
    
    // If they were editing this item, reset the form
    if (this.editingIndex === index) {
      this.resetForm();
    } else if (this.editingIndex > index) {
      this.editingIndex--; // Shift index since array size changed
    }
  }
  
  resetForm(): void {
    this.editingIndex = -1;
    this.formModel = this.getEmptyFormModel();
    this.productSearchTerm = '';
    this.availableVariants = [];
  }

  goBack(): void {
    this.router.navigate(['/suppliers/priceContract']);
  }

  saveAllContracts(): void {
    if (!this.partnerId) {
      this.toasty.error('Please select a business partner first');
      return;
    }
    if (this.pendingContracts.length === 0 && this.deletedContractIds.length === 0) {
      this.toasty.error('Please add at least one product contract');
      return;
    }

    this.isSubmitting = true;
    const requests: Observable<any>[] = [];
    const orgId = this.getOrganizationId();

    // 1. Process deletions
    for (const id of this.deletedContractIds) {
      const req = this.http.delete(`${this.baseUrl}/api/bp-price-contracts/${id}`).pipe(
        catchError(err => {
          console.error(`Failed to delete contract ${id}:`, err);
          return of(null); // Continue even if one fails
        })
      );
      requests.push(req);
    }

    // 2. Process additions & updates
    for (const item of this.pendingContracts) {
      const payload = {
        organization_id: orgId,
        partner_id: this.partnerId,
        product_id: item.productId,
        product_variant_id: item.variantId ? item.variantId : null,
        contract_price: Number(item.contractPrice),
        discount_percentage: Number(item.discountPct) || 0,
        min_quantity: Number(item.minQty) || 1,
        valid_from: item.validFrom,
        valid_to: item.validTo,
        is_active: item.status === 'ACTIVE' || item.status === 'EXPIRING',
        notes: item.validityNote || ''
      };

      if (item.id) {
        // Update existing
        const req = this.http.put(`${this.baseUrl}/api/bp-price-contracts/${item.id}`, payload).pipe(
          catchError(err => {
            console.error(`Failed to update contract ${item.id}:`, err);
            return of(null);
          })
        );
        requests.push(req);
      } else {
        // Create new
        const req = this.http.post(`${this.baseUrl}/api/bp-price-contracts`, payload).pipe(
          catchError(err => {
            console.error('Failed to create contract:', err);
            return of(null);
          })
        );
        requests.push(req);
      }
    }

    // Execute all requests concurrently
    forkJoin(requests).subscribe({
      next: () => {
        this.toasty.success('Contracts saved successfully');
        this.isSubmitting = false;
        this.goBack();
      },
      error: (err) => {
        console.error('Error saving contracts:', err);
        this.toasty.error('Finished with some errors. Please verify data.');
        this.isSubmitting = false;
        this.goBack();
      }
    });
  }
}
