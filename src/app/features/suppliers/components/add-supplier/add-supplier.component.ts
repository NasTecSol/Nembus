import { forkJoin, Observable, of, Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged, catchError } from 'rxjs/operators';
import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { countries } from '../../../../utils/country-codes';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ToastyService } from '../../../../core/services/toasty.service';
import { AuthService } from '../../../../core/services/auth.service';
import { environment } from '../../../../../environments/environment';
@Component({
  selector: 'app-add-supplier',
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './add-supplier.component.html',
})
export class AddSupplierComponent implements OnInit {

  // Price Contract State
  public productsList: any[] = [];
  public availableVariants: any[] = [];
  public availableUoms: any[] = [];
  public productSearchTerm: string = '';
  public showProductDropdown: boolean = false;
  public isSearchingProducts: boolean = false;
  public searchResults: any[] = [];
  private productSearchSubject = new Subject<string>();
  public pendingContracts: any[] = [];
  public editingIndex: number = -1;
  public formModel: any = {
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
    const orgId = this.orgId || this.authService.getOrganizationId() || 1;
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

  get displayedProducts(): any[] {
    const term = (this.productSearchTerm || '').trim();
    if (term) {
      return this.searchResults.length > 0 ? this.searchResults : this.filterLocalProducts(term);
    }
    return this.searchResults.length > 0 ? this.searchResults : this.productsList.slice(0, 50);
  }

  get filteredProducts() {
    return this.displayedProducts;
  }

  clearProductSearch(): void {
    this.productSearchTerm = '';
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
  private readonly baseUrl = environment.baseUrl;
  public countries: any[] = countries;
  public selectedDialCode: string = '+966';

  public currentStep: number = 1;
  public partnerId: number | null = null;

  // Basic Info
  public partnerName: string = '';
  public orgId: string = '';
  public availableRoles: string[] = [
    'supplier',
    'vendor',
    'special_customer',
    'corporate_group',
  ];
  public partnerRole: string = '';
  public code: string = '';
  public taxId: string = '';

  public currencyCode: string = localStorage.getItem('currency_code') || 'SAR';

  fetchOrganizationCurrency(orgIdParam?: number | string): void {
    const orgId = orgIdParam || this.orgId || this.authService.getOrganizationId() || 1;
    this.http.get<any>(`${this.baseUrl}/api/organizations/${orgId}`).subscribe({
      next: (res) => {
        let org = res?.data ?? res;
        if (Array.isArray(org) && org.length > 0) {
          org = org[0];
        }
        const code = org?.currency_code || org?.currency || org?.currencyCode;
        if (code) {
          this.currencyCode = String(code).trim().toUpperCase();
          this.baseCurrency = this.currencyCode;
          localStorage.setItem('currency_code', this.currencyCode);
        }
      },
      error: () => {
        this.http.get<any>(`${this.baseUrl}/api/organizations`).subscribe({
          next: (res) => {
            let list: any[] = [];
            if (Array.isArray(res?.data)) list = res.data;
            else if (Array.isArray(res)) list = res;
            const match = list.find((o: any) => Number(o.id) === Number(orgId)) || list[0];
            const code = match?.currency_code || match?.currency || match?.currencyCode;
            if (code) {
              this.currencyCode = String(code).trim().toUpperCase();
              this.baseCurrency = this.currencyCode;
              localStorage.setItem('currency_code', this.currencyCode);
            }
          },
          error: (err) => console.warn('Failed to load organization currency:', err)
        });
      }
    });
  }

  // Financial
  public baseCurrency: string = localStorage.getItem('currency_code') || 'SAR';
  public creditLimit: number = 0;
  public paymentTermsId: number | null = null;
  public paymentTermsList: any[] = [];

  // Contact & Addresses
  public firstName: string = '';
  public lastName: string = '';
  public email: string = '';
  public phone: string = '';
  public position: string = '';
  public isPrimaryContact: boolean = true;

  public addressName: string = '';
  public addressType: string = 'Both (Billing & Shipping)';
  public street: string = '';
  public city: string = '';
  public stateRegion: string = '';
  public zipCode: string = '';
  public country: string = 'SA';
  public isDefaultAddress: boolean = false;

  // Settings
  public isActive: boolean = true;
  public assignedSalesRep: string = '';
  public salesRepUserId: number | null = null;
  public usersList: Array<{ id: number; name: string }> = [];
  public additionalMetadata: string =
    '{\n  "legacy_id": "",\n  "onboarding_channel": ""\n}';

  public isSubmitting: boolean = false;
  public errors: any = {};
  public validationAttempted: boolean = false;

  constructor(
    private location: Location,
    private http: HttpClient,
    private toasty: ToastyService,
    private router: Router,
    private translate: TranslateService,
    private authService: AuthService
  ) {}

  ngOnInit(): void {
    this.loadOrganizationId();
    this.fetchOrganizationCurrency();
    this.loadUsers();

    this.productSearchSubject.pipe(
      debounceTime(300),
      distinctUntilChanged()
    ).subscribe(term => {
      this.executeProductSearch(term);
    });
  }

  loadOrganizationId() {
    try {
      const storeDataStr = localStorage.getItem('store_data');
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        if (storeData && storeData.organization_id) {
          this.orgId = storeData.organization_id.toString();
          this.loadPaymentTerms();
        }
      }
    } catch (error) {
      console.error('Error parsing store_data from local storage', error);
    }
  }

  loadPaymentTerms() {
    this.http.get<any>(`${this.baseUrl}/api/payment-terms?organization_id=${this.orgId}`).subscribe({
      next: (res) => {
        this.paymentTermsList = res?.data?.items || [];
      },
      error: (err) => {
        console.error('Failed to load payment terms:', err);
      }
    });
  }

  loadUsers(): void {
    this.http.get<any>(`${this.baseUrl}/api/users`).pipe(
      catchError((err) => {
        console.warn('Failed to load users:', err);
        return of({ data: [] });
      })
    ).subscribe({
      next: (res) => {
        const rawList = Array.isArray(res) ? res : (res?.data || res?.users || []);
        this.usersList = rawList.map((u: any) => ({
          id: u.id,
          name: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.username || u.name || u.email || `User #${u.id}`,
        }));
      },
      error: (err) => {
        console.error('Failed to load users:', err);
        this.usersList = [];
      }
    });
  }

  onPaymentTermChange(value: any) {
    if (value === 'add_new') {
      this.paymentTermsId = null; // reset the selection
      this.router.navigate(['/suppliers/newPaymentTerm']);
    }
  }

  goBack() {
    this.location.back();
  }

  validateStep1(): boolean {
    this.validationAttempted = true;
    this.errors = {};

    if (!this.partnerName?.trim()) {
      this.errors.partnerName = 'BUSINESS_PARTNER.ERRORS.PARTNER_NAME_REQUIRED';
    }

    if (!this.partnerRole) {
      this.errors.partnerRole = 'BUSINESS_PARTNER.ERRORS.PARTNER_ROLE_REQUIRED';
    }

    if (!this.code?.trim()) {
      this.errors.code = 'BUSINESS_PARTNER.ERRORS.CODE_REQUIRED';
    }

    return Object.keys(this.errors).length === 0;
  }

  validateStep2(): boolean {
    this.validationAttempted = true;
    this.errors = {};

    if (!this.firstName?.trim()) {
      this.errors.firstName = 'BUSINESS_PARTNER.ERRORS.FIRST_NAME_REQUIRED';
    }

    if (!this.addressName?.trim()) {
      this.errors.addressName = 'BUSINESS_PARTNER.ERRORS.ADDRESS_NAME_REQUIRED';
    }

    return Object.keys(this.errors).length === 0;
  }


  goToStep(step: number) {
    if (step === this.currentStep) return;

    if (step === 3) {
      if (!this.validateStep1()) {
        this.toasty.error('Please complete Basic Information first');
        this.currentStep = 1;
        return;
      }
      if (!this.validateStep2()) {
        this.toasty.error('Please complete Contact & Address first');
        this.currentStep = 2;
        return;
      }
      // If all valid, create draft and go to step 3
      this.saveSupplierDraft(3);
      return;
    }
    
    this.currentStep = step;
    this.clearValidationErrors();

    if (step === 3) {
      this.loadProductsIfNeeded();
    }
  }

  nextStep() {
    if (this.currentStep === 1) {
      if (!this.validateStep1()) {
        this.toasty.error('Please fill in all required fields in Basic Info');
        return;
      }
    } else if (this.currentStep === 2) {
      if (!this.validateStep2()) {
        this.toasty.error('Please fill in all required fields in Contact & Address');
        return;
      }
      this.saveSupplierDraft(3);
      return;
    }

    if (this.currentStep < 3) {
      this.currentStep++;
      this.clearValidationErrors();
    }
  }

  prevStep() {
    if (this.currentStep > 1) {
      this.currentStep--;
      this.clearValidationErrors();
    }
  }

  private clearValidationErrors(): void {
    this.errors = {};
    this.validationAttempted = false;
  }

  private buildBusinessPartnerPayload() {
    return {
      addresses: [{
        address_name: this.addressName || 'Headquarters',
        address_type: 'both',
        city: this.city,
        country_code: this.country || 'SA',
        is_default: this.isDefaultAddress,
        state: this.stateRegion,
        street: this.street,
        zip_code: this.zipCode,
      }],
      code: this.code,
      contacts: [{
        email: this.email,
        first_name: this.firstName,
        is_primary: this.isPrimaryContact,
        last_name: this.lastName,
        phone: this.phone ? this.selectedDialCode + this.phone : '',
        position: this.position,
      }],
      credit_limit: this.creditLimit.toString(),
      currency_code: (this.currencyCode || this.baseCurrency || 'SAR').trim(),
      is_active: this.isActive,
      metadata: {},
      name: this.partnerName,
      organization_id: parseInt(this.orgId, 10),
      partner_role: this.partnerRole,
      payment_terms_id: this.paymentTermsId ? Number(this.paymentTermsId) : null,
      sales_rep_user_id: this.salesRepUserId ? Number(this.salesRepUserId) : null,
      tax_id: this.taxId,
    };
  }

  private saveBusinessPartner(): Observable<any> {
    const payload = this.buildBusinessPartnerPayload();

    if (this.partnerId) {
      return this.http.put<any>(
        `${this.baseUrl}/api/business-partners/${this.partnerId}`,
        payload
      );
    }

    return this.http.post<any>(
      `${this.baseUrl}/api/business-partners`,
      payload
    );
  }

  saveSupplierDraft(targetStep: number): void {
    this.isSubmitting = true;

    this.saveBusinessPartner().subscribe({
      next: (res) => {
        if (!this.partnerId) {
          this.partnerId = res.data?.id || res.id;
        }

        this.currentStep = targetStep;
        this.clearValidationErrors();

        if (targetStep === 3) {
          this.loadProductsIfNeeded();
        }

        this.isSubmitting = false;
      },
      error: (err) => {
        console.error('Failed to save business partner:', err);
        const serverMsg = err?.error?.message || err?.error?.error || err?.message;
        if (serverMsg && typeof serverMsg === 'string') {
          this.toasty.error(serverMsg);
          if (serverMsg.toLowerCase().includes('code')) {
            this.errors.code = serverMsg;
            this.currentStep = 1;
          }
        } else {
          this.toasty.error(
            this.partnerId
              ? 'Failed to update business partner'
              : this.translate.instant('BUSINESS_PARTNER.ERRORS.CREATION_FAILED')
          );
        }
        this.isSubmitting = false;
      },
    });
  }

  saveSupplier(): void {
    if (!this.partnerId) {
      this.toasty.error('Business Partner must be saved first.');
      return;
    }

    this.isSubmitting = true;

    this.saveBusinessPartner().subscribe({
      next: () => {
        if (this.pendingContracts.length === 0) {
          this.finishSupplierSave();
          return;
        }

        const requests = this.pendingContracts.map((contract) =>
          this.http.post(
            `${this.baseUrl}/api/bp-price-contracts`,
            this.buildContractPayload(contract)
          )
        );

        forkJoin(requests).subscribe({
          next: () => {
            this.toasty.success(
              'Supplier and Price Contracts saved successfully!'
            );
            this.isSubmitting = false;
            this.router.navigate(['/suppliers/list']);
          },
          error: (err) => {
            console.error('Failed to save price contracts:', err);
            const serverMsg = err?.error?.message || err?.error?.error;
            this.toasty.error(serverMsg || 'Failed to save price contracts');
            this.isSubmitting = false;
          },
        });
      },
      error: (err) => {
        console.error('Failed to update business partner:', err);
        const serverMsg = err?.error?.message || err?.error?.error || err?.message;
        if (serverMsg && typeof serverMsg === 'string') {
          this.toasty.error(serverMsg);
          if (serverMsg.toLowerCase().includes('code')) {
            this.errors.code = serverMsg;
            this.currentStep = 1;
          }
        } else {
          this.toasty.error('Failed to update business partner');
        }
        this.isSubmitting = false;
      },
    });
  }

  private buildContractPayload(item: any) {
    const isOrderTotal = item.contractType === 'ORDER_TOTAL';
    const isFixed = item.discountType === 'fixed';
    const discountVal = Number(item.discountPct) || 0;

    return {
      organization_id: parseInt(this.orgId, 10),
      partner_id: this.partnerId,
      product_id: isOrderTotal ? null : (item.productId ? Number(item.productId) : null),
      product_variant_id: isOrderTotal ? null : (item.variantId ? Number(item.variantId) : null),
      uom_id: isOrderTotal ? null : (item.uomId ? Number(item.uomId) : null),
      contract_type: isOrderTotal ? 'ORDER_TOTAL' : 'ITEM',
      min_order_amount: isOrderTotal ? (Number(item.minOrderAmount) || 0.00) : 0.00,
      contract_price: isOrderTotal ? 0.00 : (Number(item.contractPrice) || 0.00),
      discount_type: isFixed ? 'fixed' : 'percentage',
      discount_percentage: !isFixed ? discountVal : 0.00,
      discount_amount: isFixed ? discountVal : 0.00,
      min_quantity: isOrderTotal ? 1.00 : (Number(item.minQty) || 1.00),
      valid_from: item.validFrom,
      valid_to: item.validTo,
      is_active: item.status === 'ACTIVE' || item.status === 'EXPIRING',
      notes: item.validityNote || '',
    };
  }

  private finishSupplierSave(): void {
    this.toasty.success('Supplier saved successfully without contracts.');
    this.isSubmitting = false;
    this.router.navigate(['/suppliers/list']);
  }

  finishWithoutContract() {
    this.saveSupplier();
  }

  cancel() {
    this.router.navigate(['/suppliers/list']);
  }
  private loadProductsIfNeeded(): void {
    if (this.productsList.length > 0) {
      return;
    }

    this.loadProducts();
  }

  loadProducts(): void {
    const orgId = this.orgId || this.authService.getOrganizationId() || '1';
    this.http.get<any>(`${this.baseUrl}/api/products/master-catalog`, {
      params: { organization_id: String(orgId) }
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

  extractUomsForProduct(found: any, variantId: number | null = null): any[] {
    const uomsMap = new Map<number, any>();

    if (Array.isArray(found?.prices)) {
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
      this.showProductDropdown = false;
      this.productSearchTerm = `${this.formModel.productName} (${this.formModel.sku})`;
    } else { 
      this.availableVariants = []; 
      this.availableUoms = [];
      this.formModel.variantId = null; 
      this.formModel.variant = '';
      this.formModel.uomId = null;
      this.formModel.uomName = '';
      this.formModel.uomCode = '';
      this.formModel.contractPrice = null;
      this.showProductDropdown = false;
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

    if (foundProduct) {
      this.availableUoms = this.extractUomsForProduct(foundProduct, variantId);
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
      this.clearProductSearch();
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
      this.toasty.success('Updated item');
    } else { 
      this.pendingContracts.push(itemToSave); 
    }
    this.resetContractForm();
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
    this.pendingContracts.splice(index, 1);
    if (this.editingIndex === index) this.resetContractForm(); 
    else if (this.editingIndex > index) this.editingIndex--;
  }

  private createEmptyContract() {
    return {
      contractType: 'ITEM',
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
      discountType: 'percentage',
      discountPct: 0,
      minQty: 1,
      validFrom: '',
      validTo: '',
      validityNote: '',
      status: 'ACTIVE',
    };
  }

  resetContractForm(): void {
    this.editingIndex = -1;
    this.formModel = this.createEmptyContract();
    this.productSearchTerm = '';
    this.availableVariants = [];
    this.availableUoms = [];
    this.searchResults = this.productsList.slice(0, 50);
  }

}
