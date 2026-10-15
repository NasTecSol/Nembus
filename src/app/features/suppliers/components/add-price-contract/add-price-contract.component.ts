import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router, ActivatedRoute } from '@angular/router';
import { forkJoin, Observable, of, Subject } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { environment } from '../../../../../environments/environment';
import { TranslateModule } from '@ngx-translate/core';
import { AuthService } from '../../../../core/services/auth.service';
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
  availableUoms: any[] = [];

  currencyCode: string = localStorage.getItem('currency_code') || 'SAR';

  productSearchTerm: string = '';
  showProductDropdown: boolean = false;
  isSearchingProducts: boolean = false;
  searchResults: any[] = [];
  private productSearchSubject = new Subject<string>();

  // --------------------------------------------------------
  // Lifecycle & Constructor
  // --------------------------------------------------------
  constructor(
    private http: HttpClient,
    private toasty: ToastyService,
    private router: Router,
    private route: ActivatedRoute,
    private authService: AuthService
  ) {}

  ngOnInit(): void {
    this.fetchOrganizationCurrency();
    this.loadBusinessPartners();
    this.loadProducts();

    this.productSearchSubject.pipe(
      debounceTime(300),
      distinctUntilChanged()
    ).subscribe(term => {
      this.executeProductSearch(term);
    });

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
    return this.authService.getOrganizationId();
  }

  // --------------------------------------------------------
  // Form & Interaction Management
  // --------------------------------------------------------
  getEmptyFormModel(): any {
    return {
      id: null, // null means new
      contractType: 'ITEM', // 'ITEM' | 'ORDER_TOTAL'
      minOrderAmount: 0,
      productId: undefined,
      productName: '',
      sku: '',
      variantId: null,
      variant: '',
      uomId: null,
      uomName: '',
      uomCode: '',
      contractPrice: null,
      discountType: 'percentage', // 'percentage' | 'fixed'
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
        const list = res?.data?.data || res?.data || res;
        this.partnersList = Array.isArray(list) ? list : [];
        if (this.isEditMode && this.partnerId && !this.partnerName) {
          const p = this.partnersList.find(x => x.id === this.partnerId);
          if (p) this.partnerName = p.name;
        }
      },
      error: (err) => {
        console.error('Failed to fetch business partners:', err);
        this.partnersList = [];
      }
    });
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

  loadProducts(): void {
    const orgId = this.getOrganizationId();
    this.http.get<any>(`${this.baseUrl}/api/products/master-catalog`, {
      params: { organization_id: orgId }
    }).subscribe({
      next: (res) => {
        const list = res.data?.data || res.data || res.products || res.items || res;
        this.productsList = Array.isArray(list) ? list : [];
        if (!this.productSearchTerm.trim() && this.searchResults.length === 0) {
          this.searchResults = this.productsList.slice(0, 50);
        }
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

        this.pendingContracts = partnerContracts.map((c: any) => {
          const isFixed = c.discount_type === 'fixed' || (c.discount_amount !== undefined && c.discount_amount !== null && Number(c.discount_amount) > 0);
          const val = isFixed
            ? (c.discount_amount ?? 0)
            : (c.discount_percentage ?? 0);
          const isOrderTotal = c.contract_type === 'ORDER_TOTAL' || (!c.product_id && c.product_id !== 0);
          return {
            id: c.id,
            contractType: isOrderTotal ? 'ORDER_TOTAL' : 'ITEM',
            minOrderAmount: Number(c.min_order_amount) || 0,
            productId: c.product_id,
            productName: isOrderTotal ? 'All Products (Order Total Threshold)' : (c.product_name || ''),
            sku: c.product_sku || '',
            variantId: c.product_variant_id,
            variant: c.variant_name || (isOrderTotal ? '-' : 'Base'),
            uomId: c.uom_id ? Number(c.uom_id) : null,
            uomName: c.uom_name || c.uom_code || '',
            uomCode: c.uom_code || c.uom_name || '',
            contractPrice: isOrderTotal ? 0 : c.contract_price,
            discountType: isFixed ? 'fixed' : 'percentage',
            discountPct: Number(val) || 0,
            minQty: c.min_quantity || 1,
            validFrom: c.valid_from ? c.valid_from.split('T')[0] : '',
            validTo: c.valid_to ? c.valid_to.split('T')[0] : '',
            validityNote: c.notes || '',
            status: c.is_active ? 'ACTIVE' : 'INACTIVE'
          };
        });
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
  onProductSearchChange(term: string): void {
    this.productSearchTerm = term;
    this.showProductDropdown = true;

    if (this.formModel.productId && !term.includes(this.formModel.productName)) {
      this.formModel.productId = undefined;
      this.formModel.productName = '';
      this.formModel.sku = '';
      this.formModel.variantId = null;
      this.formModel.variant = '';
      this.formModel.uomId = null;
      this.formModel.uomName = '';
      this.formModel.uomCode = '';
      this.availableVariants = [];
      this.availableUoms = [];
    }

    this.productSearchSubject.next(term);
  }

  onProductInputFocus(): void {
    this.showProductDropdown = true;
    if (!this.productSearchTerm.trim() && this.searchResults.length === 0) {
      this.searchResults = this.productsList.slice(0, 50);
    }
  }

  executeProductSearch(term: string): void {
    const orgId = this.getOrganizationId();
    const trimmed = (term || '').trim();

    if (!trimmed) {
      this.isSearchingProducts = false;
      this.searchResults = this.productsList.slice(0, 50);
      return;
    }

    this.isSearchingProducts = true;
    const params = new HttpParams()
      .set('organization_id', String(orgId))
      .set('q', trimmed)
      .set('query', trimmed)
      .set('search', trimmed)
      .set('limit', '50');

    this.http.get<any>(`${this.baseUrl}/api/products/master-catalog/search`, { params }).pipe(
      catchError(() => {
        return this.http.get<any>(`${this.baseUrl}/api/products/master-catalog`, { params });
      }),
      catchError((err) => {
        console.error('Failed to search products:', err);
        return of({ data: [] });
      })
    ).subscribe({
      next: (res) => {
        this.isSearchingProducts = false;
        let items: any[] = [];
        if (Array.isArray(res?.data?.data)) {
          items = res.data.data;
        } else if (Array.isArray(res?.data)) {
          items = res.data;
        } else if (Array.isArray(res)) {
          items = res;
        }

        this.mergeProducts(items);

        if (items.length > 0) {
          this.searchResults = items;
        } else {
          this.searchResults = this.filterLocalProducts(trimmed);
        }
      },
      error: () => {
        this.isSearchingProducts = false;
        this.searchResults = this.filterLocalProducts(trimmed);
      }
    });
  }

  private filterLocalProducts(term: string): any[] {
    const lower = term.toLowerCase().trim();
    if (!lower) return this.productsList.slice(0, 50);
    return this.productsList.filter((p: any) =>
      (p.name || p.product_name || '').toLowerCase().includes(lower) ||
      (p.sku || p.itemNo || '').toLowerCase().includes(lower)
    ).slice(0, 50);
  }

  private mergeProducts(newProducts: any[]): void {
    if (!Array.isArray(newProducts)) return;
    const existingMap = new Map<number, any>(this.productsList.map(p => [Number(p.id || p.product_id), p]));
    for (const np of newProducts) {
      const id = Number(np.id || np.product_id);
      if (id && !existingMap.has(id)) {
        this.productsList.push(np);
        existingMap.set(id, np);
      }
    }
  }

  get displayedProductsList(): any[] {
    const term = (this.productSearchTerm || '').trim();
    if (term) {
      return this.searchResults.length > 0 ? this.searchResults : this.filterLocalProducts(term);
    }
    return this.searchResults.length > 0 ? this.searchResults : this.productsList.slice(0, 50);
  }

  get filteredProductsList(): any[] {
    return this.displayedProductsList;
  }

  clearProductSelection(): void {
    this.formModel.productId = undefined;
    this.formModel.productName = '';
    this.formModel.sku = '';
    this.formModel.variantId = null;
    this.formModel.variant = '';
    this.formModel.uomId = null;
    this.formModel.uomName = '';
    this.formModel.uomCode = '';
    this.formModel.contractPrice = null;
    this.availableVariants = [];
    this.availableUoms = [];
    this.productSearchTerm = '';
    this.searchResults = this.productsList.slice(0, 50);
  }

  hideProductDropdown(): void {
    setTimeout(() => { this.showProductDropdown = false; }, 200);
  }

  selectProduct(prod: any): void {
    this.productSearchTerm = `${prod.name || prod.product_name} (${prod.sku || prod.itemNo || 'ID:' + (prod.id || prod.product_id)})`;
    this.showProductDropdown = false;
    this.onProductSelect(prod.id || prod.product_id);
  }

  extractUomsForProduct(found: any, variantId: number | null = null): any[] {
    const uomsMap = new Map<number, any>();

    if (Array.isArray(found?.prices)) {
      // If variantId is selected, filter prices matching this variant (or fallback to variant-agnostic prices if none specific)
      let prices = found.prices;
      if (variantId !== null && variantId !== undefined) {
        const variantSpecific = prices.filter((p: any) => Number(p.product_variant_id) === Number(variantId));
        if (variantSpecific.length > 0) {
          prices = variantSpecific;
        } else {
          prices = prices.filter((p: any) => p.product_variant_id === null || p.product_variant_id === undefined);
        }
      }

      for (const price of prices) {
        if (price.uom_id && !uomsMap.has(Number(price.uom_id))) {
          uomsMap.set(Number(price.uom_id), {
            id: Number(price.uom_id),
            code: price.uom_code || '',
            name: price.uom_name || price.uom_code || `UOM #${price.uom_id}`
          });
        }
      }
    }

    return Array.from(uomsMap.values());
  }

  selectFirstAvailableUom(): void {
    const firstUom = this.availableUoms[0];
    if (firstUom) {
      this.onUomSelect(firstUom.id);
    } else {
      this.formModel.uomId = null;
      this.formModel.uomName = '';
      this.formModel.uomCode = '';
    }
  }

  onProductSelect(productIdStr: any): void {
    const productId = Number(productIdStr);
    const found = this.productsList.find((p: any) => p.id === productId || p.product_id === productId);
    if (found) {
      this.formModel.productId = found.id || found.product_id;
      this.formModel.productName = found.name || found.product_name;
      this.formModel.sku = found.sku || found.itemNo || '';
      this.availableVariants = found.variants || [];
      this.availableUoms = this.extractUomsForProduct(found, null);
      this.formModel.variantId = null;
      this.formModel.variant = '';
      this.selectFirstAvailableUom();
      this.formModel.contractPrice = null;
    } else {
      this.availableVariants = [];
      this.availableUoms = [];
      this.formModel.variantId = null;
      this.formModel.variant = '';
      this.formModel.uomId = null;
      this.formModel.uomName = '';
      this.formModel.uomCode = '';
      this.formModel.contractPrice = null;
    }
  }

  onVariantSelect(variantIdStr: any): void {
    const foundProduct = this.productsList.find((p: any) => p.id === this.formModel.productId || p.product_id === this.formModel.productId);

    if (!variantIdStr) {
      this.formModel.variantId = null;
      this.formModel.variant = '';
      if (foundProduct) {
        this.availableUoms = this.extractUomsForProduct(foundProduct, null);
        this.selectFirstAvailableUom();
      }
      return;
    }

    const variantId = Number(variantIdStr);
    const foundVariant = this.availableVariants.find((v: any) => v.id === variantId || v.variant_id === variantId);
    if (foundVariant) {
      this.formModel.variantId = variantId;
      this.formModel.variant = foundVariant.name || foundVariant.variant_name;
    } else {
      this.formModel.variantId = null;
      this.formModel.variant = '';
    }

    // Refresh UOMs specifically for this variant
    if (foundProduct) {
      this.availableUoms = this.extractUomsForProduct(foundProduct, variantId);

      // If current selected UOM is not in the variant's available UOMs, reset
      if (this.formModel.uomId && !this.availableUoms.some((u: any) => u.id === this.formModel.uomId)) {
        this.selectFirstAvailableUom();
      } else if (!this.formModel.uomId) {
        this.selectFirstAvailableUom();
      }
    }
  }

  onUomSelect(uomIdVal: any): void {
    if (!uomIdVal) {
      this.formModel.uomId = null;
      this.formModel.uomName = '';
      this.formModel.uomCode = '';
    } else {
      const uomId = Number(uomIdVal);
      const found = this.availableUoms.find((u: any) => u.id === uomId);
      if (found) {
        this.formModel.uomId = uomId;
        this.formModel.uomName = found.name || found.code || '';
        this.formModel.uomCode = found.code || found.name || '';
      } else {
        this.formModel.uomId = uomId;
        this.formModel.uomName = '';
        this.formModel.uomCode = '';
      }
    }
  }

  setContractType(type: 'ITEM' | 'ORDER_TOTAL'): void {
    if (this.formModel.contractType === type) return;
    this.formModel.contractType = type;
    if (type === 'ORDER_TOTAL') {
      this.clearProductSelection();
      this.formModel.contractPrice = 0;
      this.formModel.minQty = 1;
    } else {
      this.formModel.contractPrice = null;
      this.formModel.minOrderAmount = 0;
    }
  }

  addToList(): void {
    const isOrderTotal = this.formModel.contractType === 'ORDER_TOTAL';
    if (isOrderTotal) {
      if (!this.formModel.minOrderAmount || Number(this.formModel.minOrderAmount) <= 0) {
        this.toasty.error('Please enter a minimum order spend amount');
        return;
      }
      if (Number(this.formModel.discountPct || 0) <= 0) {
        this.toasty.error('Please enter a discount value');
        return;
      }
    } else {
      if (!this.formModel.productId) {
        this.toasty.error('Please select a product');
        return;
      }
      if (this.formModel.contractPrice === null || this.formModel.contractPrice === undefined) {
        this.toasty.error('Please enter a contract price');
        return;
      }
    }

    if (!this.formModel.validFrom || !this.formModel.validTo) {
      this.toasty.error('Please select validity dates');
      return;
    }

    const itemToSave = { ...this.formModel };
    if (isOrderTotal) {
      itemToSave.productId = null;
      itemToSave.productName = 'All Products (Order Total Threshold)';
      itemToSave.sku = '';
      itemToSave.variantId = null;
      itemToSave.variant = '';
      itemToSave.uomId = null;
      itemToSave.uomName = '';
      itemToSave.uomCode = '';
      itemToSave.contractPrice = 0;
    }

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
    this.formModel.contractType = this.formModel.contractType || (this.formModel.productId ? 'ITEM' : 'ORDER_TOTAL');
    this.formModel.variantId = this.formModel.variantId ? Number(this.formModel.variantId) : null;
    this.formModel.uomId = this.formModel.uomId ? Number(this.formModel.uomId) : null;
    if (this.formModel.contractType === 'ITEM') {
      this.productSearchTerm = `${this.formModel.productName} (${this.formModel.sku})`;
      const found = this.productsList.find((p: any) => p.id === this.formModel.productId || p.product_id === this.formModel.productId);
      this.availableVariants = found?.variants || [];
      this.availableUoms = found ? this.extractUomsForProduct(found, this.formModel.variantId) : [];
    } else {
      this.productSearchTerm = '';
      this.availableVariants = [];
      this.availableUoms = [];
    }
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
    this.availableUoms = [];
    this.searchResults = this.productsList.slice(0, 50);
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
      this.toasty.error('Please add at least one contract');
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
      const discountVal = Number(item.discountPct) || 0;
      const isFixed = item.discountType === 'fixed';
      const isOrderTotal = item.contractType === 'ORDER_TOTAL';

      const payload: any = {
        organization_id: orgId,
        partner_id: this.partnerId,
        product_id: isOrderTotal ? null : (item.productId ? Number(item.productId) : null),
        product_variant_id: isOrderTotal ? null : (item.variantId ? Number(item.variantId) : null),
        uom_id: isOrderTotal ? null : (item.uomId ? Number(item.uomId) : null),
        contract_type: isOrderTotal ? 'ORDER_TOTAL' : 'ITEM',
        min_order_amount: isOrderTotal ? Number(item.minOrderAmount) || 0.00 : 0.00,
        contract_price: isOrderTotal ? 0.00 : (Number(item.contractPrice) || 0.00),
        discount_type: isFixed ? 'fixed' : 'percentage',
        discount_percentage: !isFixed ? discountVal : 0.00,
        discount_amount: isFixed ? discountVal : 0.00,
        min_quantity: Number(item.minQty) || 1.00,
        valid_from: item.validFrom,
        valid_to: item.validTo,
        is_active: item.status === 'ACTIVE' || item.status === 'EXPIRING',
        notes: item.validityNote || ''
      };

      if (!isOrderTotal && !isFixed && item.contractPrice) {
        payload.discount_amount = Number(((Number(item.contractPrice) * discountVal) / 100).toFixed(2));
      }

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
