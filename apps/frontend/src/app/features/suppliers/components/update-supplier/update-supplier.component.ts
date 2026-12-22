import { Component, OnInit } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ToastyService } from '../../../../core/services/toasty.service';
import { BusinessPartnerService } from '../../../../core/services/business-partner.service';
import { countries } from '../../../../utils/country-codes';
import { environment } from '../../../../../environments/environment';

@Component({
  selector: 'app-update-supplier',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './update-supplier.component.html',
})
export class UpdateSupplierComponent implements OnInit {
  private readonly baseUrl = environment.baseUrl;
  public countries: any[] = countries;
  public selectedDialCode: string = '+966';

  public currentStep: number = 1;
  public partnerId!: number;

  public isLoading: boolean = true;
  public isSubmitting: boolean = false;

  // Basic Info
  public partnerName: string = '';
  public partnerRole: string = 'vendor';
  public code: string = '';
  public taxId: string = '';
  public orgId: string = '1';
  public isActive: boolean = true;
  public salesRepUserId: number | null = null;
  public usersList: Array<{ id: number; name: string }> = [];

  public availableRoles: string[] = [
    'supplier',
    'vendor',
    'special_customer',
    'corporate_group',
  ];

  public get currencyCode(): string {
    return localStorage.getItem('currency_code') || 'SAR';
  }

  // Financial
  public baseCurrency: string = 'SAR - Saudi Riyal';
  public creditLimit: number = 0;
  public paymentTermsId: number | null = null;
  public paymentTermsList: any[] = [];

  // Contacts State
  public partnerContacts: any[] = [];
  public isLoadingContacts: boolean = false;
  public showContactForm: boolean = false;
  public editingContactId: number | null = null;
  public isSavingContact: boolean = false;
  public contactForm: any = {
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    position: '',
    is_primary: false,
  };

  // Addresses State
  public partnerAddresses: any[] = [];
  public isLoadingAddresses: boolean = false;
  public showAddressForm: boolean = false;
  public editingAddressId: number | null = null;
  public isSavingAddress: boolean = false;
  public addressForm: any = {
    address_name: '',
    address_type: 'both',
    street: '',
    city: '',
    state: '',
    zip_code: '',
    country_code: 'SA',
    is_default: false,
  };

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private http: HttpClient,
    private readonly businessPartnerService: BusinessPartnerService,
    private toasty: ToastyService,
    private location: Location
  ) {}

  ngOnInit(): void {
    this.loadOrganizationId();
    this.loadUsers();
    const idParam = this.route.snapshot.paramMap.get('id');
    const partnerId = Number(idParam);
    if (idParam && Number.isFinite(partnerId) && partnerId > 0) {
      this.partnerId = partnerId;
      this.loadBusinessPartner();
      this.loadContacts();
      this.loadAddresses();
    } else {
      this.toasty.error('Invalid business partner ID');
      this.router.navigate(['/suppliers/list']);
    }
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

  loadOrganizationId(): void {
    try {
      const storeDataStr = localStorage.getItem('store_data');
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        if (storeData && storeData.organization_id) {
          this.orgId = storeData.organization_id.toString();
        }
      }
    } catch (error) {
      console.error('Error parsing store_data from local storage', error);
    }
    this.loadPaymentTerms();
  }

  loadPaymentTerms(): void {
    const orgId = this.orgId || '1';
    this.http.get<any>(`${this.baseUrl}/api/payment-terms?organization_id=${orgId}`).subscribe({
      next: (res) => {
        this.paymentTermsList = res?.data?.items || res?.data || res?.items || [];
      },
      error: (err) => {
        console.error('Failed to load payment terms:', err);
      }
    });
  }

  onPaymentTermChange(value: any): void {
    if (value === 'add_new') {
      this.paymentTermsId = null;
      this.router.navigate(['/suppliers/newPaymentTerm']);
    }
  }

  loadBusinessPartner(): void {
    this.isLoading = true;
    this.businessPartnerService.getById(this.partnerId).subscribe({
      next: (res) => {
        this.populateForm(res.data || res);
        this.isLoading = false;
      },
      error: (err) => {
        this.toasty.error('Failed to load business partner details');
        console.error(err);
        this.isLoading = false;
      }
    });
  }

  populateForm(data: any): void {
    this.partnerName = data.name || '';
    this.partnerRole = data.partner_role || 'vendor';
    this.code = data.code || '';
    this.taxId = data.tax_id === '-' ? '' : (data.tax_id || '');

    if (data.organization_id) {
      this.orgId = data.organization_id.toString();
      if (!this.paymentTermsList || this.paymentTermsList.length === 0) {
        this.loadPaymentTerms();
      }
    }

    const currency = data.currency_code || this.currencyCode;
    this.baseCurrency = currency.includes('SAR') ? 'SAR - Saudi Riyal' : currency;

    this.creditLimit = Number(data.credit_limit) || 0;
    this.paymentTermsId = data.payment_terms_id || null;
    this.salesRepUserId = data.sales_rep_user_id ? Number(data.sales_rep_user_id) : null;
    this.isActive = data.is_active !== undefined ? data.is_active : true;
  }

  loadContacts(): void {
    this.isLoadingContacts = true;
    this.businessPartnerService.getContacts(this.partnerId).subscribe({
      next: (res) => {
        this.partnerContacts = res.data || res || [];
        this.isLoadingContacts = false;
      },
      error: (err) => {
        console.error('Failed to load contacts:', err);
        this.isLoadingContacts = false;
      }
    });
  }

  loadAddresses(): void {
    this.isLoadingAddresses = true;
    this.businessPartnerService.getAddresses(this.partnerId).subscribe({
      next: (res) => {
        this.partnerAddresses = res.data || res || [];
        this.isLoadingAddresses = false;
      },
      error: (err) => {
        console.error('Failed to load addresses:', err);
        this.isLoadingAddresses = false;
      }
    });
  }

  goToStep(step: number): void {
    this.currentStep = step;
  }

  nextStep(): void {
    if (this.currentStep < 2) {
      this.currentStep++;
    }
  }

  prevStep(): void {
    if (this.currentStep > 1) {
      this.currentStep--;
    }
  }

  // ═══ CONTACTS MANAGEMENT ═══════════════════════════════════════════════
  openAddContact(): void {
    this.editingContactId = null;
    this.contactForm = {
      first_name: '',
      last_name: '',
      email: '',
      phone: '',
      position: '',
      is_primary: this.partnerContacts.length === 0,
    };
    this.showContactForm = true;
  }

  openEditContact(contact: any): void {
    this.editingContactId = contact.id;
    this.contactForm = {
      first_name: contact.first_name || '',
      last_name: contact.last_name || '',
      email: contact.email || '',
      phone: contact.phone || '',
      position: contact.position || '',
      is_primary: !!contact.is_primary,
    };
    this.showContactForm = true;
  }

  cancelContactForm(): void {
    this.showContactForm = false;
    this.editingContactId = null;
  }

  saveContact(): void {
    this.isSavingContact = true;

    const payload = {
      ...this.contactForm,
      partner_id: this.partnerId,
    };

    const request = this.editingContactId
      ? this.businessPartnerService.updateContact(
          this.partnerId,
          this.editingContactId,
          payload,
        )
      : this.businessPartnerService.addContact(this.partnerId, payload);

    request.subscribe({
      next: () => {
        this.toasty.success(
          this.editingContactId
            ? 'Contact updated successfully'
            : 'Contact added successfully',
        );
        this.cancelContactForm();
        this.loadContacts();
        this.isSavingContact = false;
      },
      error: (err) => {
        console.error('Failed to save contact:', err);
        this.toasty.error('Failed to save contact');
        this.isSavingContact = false;
      },
    });
  }

  deleteContact(contactId: number): void {
    if (!confirm('Are you sure you want to delete this contact?')) return;

    this.businessPartnerService.deleteContact(this.partnerId, contactId).subscribe({
      next: () => {
        this.toasty.success('Contact deleted successfully');
        this.loadContacts();
      },
      error: (err) => {
        console.error('Failed to delete contact:', err);
        this.toasty.error('Failed to delete contact');
      },
    });
  }

  setPrimaryContact(contactId: number): void {
    this.businessPartnerService.setPrimaryContact(this.partnerId, contactId).subscribe({
      next: () => {
        this.toasty.success('Primary contact updated');
        this.loadContacts();
      },
      error: (err) => {
        console.error('Failed to set primary contact:', err);
        this.toasty.error('Failed to set primary contact');
      },
    });
  }

  private normalizeAddressType(type: string): 'bill_to' | 'ship_to' | 'both' {
    if (!type) return 'both';
    const lower = type.toLowerCase();
    if (lower === 'bill_to' || lower === 'billing') return 'bill_to';
    if (lower === 'ship_to' || lower === 'shipping') return 'ship_to';
    return 'both';
  }

  // ═══ ADDRESSES MANAGEMENT ══════════════════════════════════════════════
  openAddAddress(): void {
    this.editingAddressId = null;
    this.addressForm = {
      address_name: '',
      address_type: 'both',
      street: '',
      city: '',
      state: '',
      zip_code: '',
      country_code: 'SA',
      is_default: this.partnerAddresses.length === 0,
    };
    this.showAddressForm = true;
  }

  openEditAddress(address: any): void {
    this.editingAddressId = address.id;
    this.addressForm = {
      address_name: address.address_name || '',
      address_type: this.normalizeAddressType(address.address_type),
      street: address.street || '',
      city: address.city || '',
      state: address.state || '',
      zip_code: address.zip_code || '',
      country_code: address.country_code || 'SA',
      is_default: !!address.is_default,
    };
    this.showAddressForm = true;
  }

  cancelAddressForm(): void {
    this.showAddressForm = false;
    this.editingAddressId = null;
  }

  saveAddress(): void {
    this.isSavingAddress = true;

    const payload = {
      ...this.addressForm,
      address_type: this.normalizeAddressType(this.addressForm.address_type),
      partner_id: this.partnerId,
    };

    const request = this.editingAddressId
      ? this.businessPartnerService.updateAddress(
          this.partnerId,
          this.editingAddressId,
          payload,
        )
      : this.businessPartnerService.addAddress(this.partnerId, payload);

    request.subscribe({
      next: () => {
        this.toasty.success(
          this.editingAddressId
            ? 'Address updated successfully'
            : 'Address added successfully',
        );
        this.cancelAddressForm();
        this.loadAddresses();
        this.isSavingAddress = false;
      },
      error: (err) => {
        console.error('Failed to save address:', err);
        this.toasty.error('Failed to save address');
        this.isSavingAddress = false;
      },
    });
  }

  deleteAddress(addressId: number): void {
    if (!confirm('Are you sure you want to delete this address?')) return;

    this.businessPartnerService.deleteAddress(this.partnerId, addressId).subscribe({
      next: () => {
        this.toasty.success('Address deleted successfully');
        this.loadAddresses();
      },
      error: (err) => {
        console.error('Failed to delete address:', err);
        this.toasty.error('Failed to delete address');
      },
    });
  }

  setDefaultAddress(addressId: number): void {
    this.businessPartnerService.setDefaultAddress(this.partnerId, addressId).subscribe({
      next: () => {
        this.toasty.success('Default address updated');
        this.loadAddresses();
      },
      error: (err) => {
        console.error('Failed to set default address:', err);
        this.toasty.error('Failed to set default address');
      },
    });
  }

  // ═══ UPDATE BUSINESS PARTNER ═══════════════════════════════════════════
  updateSupplier(): void {
    this.isSubmitting = true;

    const payload: any = {
      name: this.partnerName,
      partner_role: this.partnerRole,
      code: this.code,
      tax_id: this.taxId,
      currency_code: this.baseCurrency ? this.baseCurrency.substring(0, 3).trim() : 'SAR',
      credit_limit: this.creditLimit !== null && this.creditLimit !== undefined ? this.creditLimit.toString() : '0',
      payment_terms_id: this.paymentTermsId ? Number(this.paymentTermsId) : null,
      is_active: this.isActive,
      organization_id: parseInt(this.orgId, 10) || 1,
      sales_rep_user_id: this.salesRepUserId ? Number(this.salesRepUserId) : null,
      metadata: {},
    };

    this.businessPartnerService.update(this.partnerId, payload).subscribe({
      next: () => {
        this.toasty.success('Supplier updated successfully');
        this.isSubmitting = false;
        this.router.navigate(['/suppliers/list']);
      },
      error: (err) => {
        console.error('Failed to update business partner:', err);
        const errMsg = err?.error?.message || 'Failed to update business partner';
        this.toasty.error(errMsg);
        this.isSubmitting = false;
      },
    });
  }

  cancel(): void {
    this.router.navigate(['/suppliers/list']);
  }
}
