import { forkJoin, Observable } from 'rxjs';
import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { countries } from '../../../../utils/country-codes';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { ToastyService } from '../../../../core/services/toasty.service';
import { environment } from '../../../../../environments/environment';
@Component({
  selector: 'app-add-supplier',
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './add-supplier.component.html',
})
export class AddSupplierComponent {

  // Price Contract State
  public productsList: any[] = [];
  public availableVariants: any[] = [];
  public productSearchTerm: string = '';
  public showProductDropdown: boolean = false;
  public pendingContracts: any[] = [];
  public editingIndex: number = -1;
  public formModel: any = {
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

  get filteredProducts() {
    const term = (this.productSearchTerm || '').toLowerCase().trim();
    if (!term) return this.productsList.slice(0, 50);
    return this.productsList.filter((p: any) => 
      (p.name || p.product_name || '').toLowerCase().includes(term) || 
      (p.sku || p.itemNo || '').toLowerCase().includes(term)
    ).slice(0, 50);
  }

  clearProductSearch(): void {
    this.productSearchTerm = '';
    this.formModel.productId = undefined;
    this.formModel.productName = '';
    this.formModel.sku = '';
    this.formModel.variantId = undefined;
    this.formModel.variant = '';
    this.availableVariants = [];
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

  public get currencyCode(): string {
    return localStorage.getItem('currency_code') || 'SAR';
  }

  // Financial
  public baseCurrency: string = (localStorage.getItem('currency_code') || 'SAR') === 'USD' ? 'USD - US Dollar' : (localStorage.getItem('currency_code') || 'SAR') === 'SAR' ? 'SAR - Saudi Riyal' : `${localStorage.getItem('currency_code') || 'SAR'}`;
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
  public country: string = 'Saudi Arabia';
  public isDefaultAddress: boolean = false;

  // Settings
  public isActive: boolean = true;
  public assignedSalesRep: string = '';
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
    private translate: TranslateService
  ) {}

  ngOnInit(): void {
    this.loadOrganizationId();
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
        country_code: 'SA',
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
      currency_code: this.baseCurrency.substring(0, 3).trim(),
      is_active: this.isActive,
      metadata: {},
      name: this.partnerName,
      organization_id: parseInt(this.orgId, 10),
      partner_role: this.partnerRole,
      payment_terms_id: this.paymentTermsId ? Number(this.paymentTermsId) : null,
      sales_rep_user_id: null,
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
    return {
      organization_id: parseInt(this.orgId, 10),
      partner_id: this.partnerId,
      product_id: item.productId,
      product_variant_id: item.variantId ? Number(item.variantId) : null,
      contract_price: Number(item.contractPrice),
      discount_percentage: Number(item.discountPct) || 0,
      min_quantity: Number(item.minQty) || 1,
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
    const orgId = this.orgId || '1';
    this.http.get<any>(`${this.baseUrl}/api/products/master-catalog`, {
      params: { organization_id: orgId }
    }).subscribe({
      next: (res) => {
        const list = res.data?.data || res.data || res.products || res.items || res;
        this.productsList = Array.isArray(list) ? list : [];
      }
    });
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
      this.showProductDropdown = false;
      this.productSearchTerm = `${this.formModel.productName} (${this.formModel.sku})`;
    } else { 
      this.availableVariants = []; 
      this.formModel.variantId = null; 
      this.formModel.variant = '';
      this.showProductDropdown = false;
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
    if (!this.formModel.productId || this.formModel.contractPrice === null || !this.formModel.validFrom || !this.formModel.validTo) {
      this.toasty.error('Please fill required fields (Product, Price, Dates)'); 
      return;
    }
    const itemToSave = { ...this.formModel };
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
    this.formModel.variantId = this.formModel.variantId ? Number(this.formModel.variantId) : null;
    this.productSearchTerm = `${this.formModel.productName} (${this.formModel.sku})`;
    const found = this.productsList.find((p: any) => p.id === this.formModel.productId || p.product_id === this.formModel.productId);
    this.availableVariants = found?.variants || [];
  }

  removeListItem(index: number): void {
    this.pendingContracts.splice(index, 1);
    if (this.editingIndex === index) this.resetContractForm(); 
    else if (this.editingIndex > index) this.editingIndex--;
  }

  private createEmptyContract() {
    return {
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
      status: 'ACTIVE',
    };
  }

  resetContractForm(): void {
    this.editingIndex = -1;
    this.formModel = this.createEmptyContract();
    this.productSearchTerm = '';
    this.availableVariants = [];
  }

}
