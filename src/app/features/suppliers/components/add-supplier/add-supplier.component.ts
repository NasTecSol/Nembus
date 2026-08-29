import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { countries } from '../../../../utils/country-codes';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { ToastyService } from '../../../../core/services/toasty.service';
import { environment } from '../../../../../environments/environment';
@Component({
  selector: 'app-add-supplier',
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './add-supplier.component.html',
})
export class AddSupplierComponent {
  private readonly baseUrl = environment.baseUrl;
  public countries: any[] = countries;
  public selectedDialCode: string = '+966';

  public currentStep: number = 1;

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

  // Financial
  public baseCurrency: string = 'SAR - Saudi Riyal';
  public creditLimit: number = 0;
  public initialBalance: number = 0;
  public paymentTermsId: number | null = null;
  public paymentTermsList: any[] = [];

  // Contact & Addresses
  public firstName: string = '';
  public lastName: string = '';
  public email: string = '';
  public phone: string = '';
  public position: string = '';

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

  constructor(
    private location: Location,
    private http: HttpClient,
    private toasty: ToastyService,
    private router: Router
  ) {}

  ngOnInit() {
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
    this.errors = {};

    if (!this.partnerName || !this.partnerName.trim()) {
      this.errors.partnerName = 'BUSINESS_PARTNER.ERRORS.PARTNER_NAME_REQUIRED';
    }

    if (!this.partnerRole) {
      this.errors.partnerRole = 'BUSINESS_PARTNER.ERRORS.PARTNER_ROLE_REQUIRED';
    }

    if (!this.code || !this.code.trim()) {
      this.errors.code = 'BUSINESS_PARTNER.ERRORS.CODE_REQUIRED';
    }

    return Object.keys(this.errors).length === 0;
  }

  validateStep2(): boolean {
    this.errors = {};

    if (!this.baseCurrency) {
      this.errors.baseCurrency =
        'BUSINESS_PARTNER.ERRORS.BASE_CURRENCY_REQUIRED';
    }

    return Object.keys(this.errors).length === 0;
  }

  nextStep() {
    if (this.currentStep === 1) {
      if (!this.validateStep1()) {
        this.toasty.error('Please fill in all required fields');
        return;
      }
    } else if (this.currentStep === 2) {
      if (!this.validateStep2()) {
        this.toasty.error('Please fill in all required fields');
        return;
      }
    }

    if (this.currentStep < 3) {
      this.currentStep++;
    }
  }

  prevStep() {
    if (this.currentStep > 1) {
      this.currentStep--;
    }
  }

  validateStep3(): boolean {
    this.errors = {};

    if (!this.firstName || !this.firstName.trim()) {
      this.errors.firstName = 'BUSINESS_PARTNER.ERRORS.FIRST_NAME_REQUIRED';
    }

    if (!this.phone) {
      this.errors.phone = 'BUSINESS_PARTNER.ERRORS.PHONE_REQUIRED';
    }

    if (!this.addressName || !this.addressName.trim()) {
      this.errors.addressName = 'BUSINESS_PARTNER.ERRORS.ADDRESS_NAME_REQUIRED';
    }

    if (!this.street || !this.street.trim()) {
      this.errors.street = 'BUSINESS_PARTNER.ERRORS.STREET_REQUIRED';
    }

    if (!this.city || !this.city.trim()) {
      this.errors.city = 'BUSINESS_PARTNER.ERRORS.CITY_REQUIRED';
    }

    return Object.keys(this.errors).length === 0;
  }

  saveSupplier() {
    if (!this.validateStep3()) {
      return;
    }

    this.isSubmitting = true;

    const payload = {
      addresses: [
        {
          address_name: this.addressName || 'Headquarters',
          address_type: 'both',
          city: this.city,
          country_code: 'SA',
          is_default: this.isDefaultAddress,
          state: this.stateRegion,
          street: this.street,
          zip_code: this.zipCode,
        },
      ],
      code: this.code,
      contacts: [
        {
          email: this.email,
          first_name: this.firstName,
          is_primary: true,
          last_name: this.lastName,
          phone: this.phone ? this.selectedDialCode + this.phone : '',
          position: this.position,
        },
      ],
      credit_limit: this.creditLimit.toString(),
      currency_code: this.baseCurrency.substring(0, 3).trim(),
      is_active: this.isActive,
      metadata: {},
      name: this.partnerName,
      organization_id: parseInt(this.orgId, 10),
      partner_role: this.partnerRole,
      payment_terms_id: this.paymentTermsId ? Number(this.paymentTermsId) : null,
      sales_rep_user_id: 2,
      tax_id: this.taxId,
    };

    this.http.post(`${this.baseUrl}/api/business-partners`, payload).subscribe({
      next: () => {
        this.toasty.success('BUSINESS_PARTNER.CREATED_SUCCESSFULLY');
        this.isSubmitting = false;
        this.goBack();
      },
      error: (err) => {
        console.error('Failed to create business partner:', err);
        this.toasty.error('BUSINESS_PARTNER.ERRORS.CREATION_FAILED');
        this.isSubmitting = false;
      },
    });
  }

  cancel() {
    this.goBack();
  }
}
