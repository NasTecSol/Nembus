import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';

import { environment } from '../../../../../environments/environment';
import { ToastyService } from '../../../../core/services/toasty.service';
import { countries } from '../../../../utils/country-codes';


interface CustomerFormErrors {
  customerCode?: string;
  name?: string;
  customerType?: string;
  priceList?: string;
  creditLimit?: string;
}

interface PriceList {
  id: number;
  name: string;
  code: string;
  price_list_type: string;
  is_default: boolean;
}


const CUSTOMER_TYPES = [
  { label: 'CUSTOMERS.RETAIL',      value: 'retail' },
  { label: 'CUSTOMERS.WHOLESALE',   value: 'wholesale' },
  { label: 'CUSTOMERS.PROMOTIONAL', value: 'promotional' },
  { label: 'CUSTOMERS.GUEST',       value: 'guest' },
];

const DEFAULT_FORM_STATE = {
  address:            '',
  credit_limit:       '0.00',
  customer_code:      '',
  customer_type:      '',
  email:              '',
  is_active:          true,
  metadata:           {} as any,
  name:               '',
  outstanding_balance: '0.00',
  phone:              '',
  price_list_id:      null as number | null,
  tax_id:             '',
};

@Component({
  selector: 'app-add-customer',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './add-customer.component.html',
  styleUrl: './add-customer.component.scss',
})
export class AddCustomerComponent implements OnInit {

  readonly customerTypes = CUSTOMER_TYPES;
  readonly countries     = countries;
  private readonly baseUrl = environment.baseUrl;

  address            = DEFAULT_FORM_STATE.address;
  credit_limit       = DEFAULT_FORM_STATE.credit_limit;
  customer_code      = DEFAULT_FORM_STATE.customer_code;
  customer_type      = DEFAULT_FORM_STATE.customer_type;
  email              = DEFAULT_FORM_STATE.email;
  is_active          = DEFAULT_FORM_STATE.is_active;
  metadata           = DEFAULT_FORM_STATE.metadata;
  name               = DEFAULT_FORM_STATE.name;
  outstanding_balance = DEFAULT_FORM_STATE.outstanding_balance;
  phone              = DEFAULT_FORM_STATE.phone;
  price_list_id      = DEFAULT_FORM_STATE.price_list_id;
  tax_id            = DEFAULT_FORM_STATE.tax_id;

  selectedDialCode = '+1';

  priceLists: PriceList[]    = [];
  selectedPriceListName      = '';

  errors: CustomerFormErrors = {};
  isSubmitting               = false;


  constructor(
    private http:    HttpClient,
    private toasty:  ToastyService,
    private router:  Router,
  ) {}

  ngOnInit(): void {
    this.loadPriceLists();
  }


  selectCustomerType(type: string): void {
    this.customer_type = type;
    this.syncPriceListToType();
  }

  cancel(): void {
    this.router.navigate(['/customers/list']);
  }

  addCustomer(): void {
    if (!this.validate()) {
      this.toasty.error('Please fill in all required fields.');
      return;
    }

    this.isSubmitting = true;

    const payload = this.buildPayload();

    this.http.post<any>(`${this.baseUrl}/api/customers`, payload).subscribe({
      next:  (res)   => this.onCreateSuccess(res),
      error: (error) => this.onCreateError(error),
    });
  }


  private loadPriceLists(): void {
    this.http.get<any>(`${this.baseUrl}/api/price-lists/active`).subscribe({
      next: (res) => {
        this.priceLists = res.data ?? res;

        // Auto-select price list if a type is already chosen
        if (this.customer_type) {
          this.syncPriceListToType();
        }
      },
      error: (err) => {
        console.error('Error loading price lists:', err);
      },
    });
  }


  /**
   * Finds and applies the matching price list for the selected customer type.
   * Guest customers share the 'retail' price list.
   */
  private syncPriceListToType(): void {
    const lookupType = this.customer_type === 'guest'
      ? 'retail'
      : this.customer_type;

    const match = this.priceLists.find(pl => pl.price_list_type === lookupType);

    if (match) {
      this.price_list_id        = match.id;
      this.selectedPriceListName = match.name;
    } else {
      this.price_list_id        = null;
      this.selectedPriceListName = '';
    }
  }


  private validate(): boolean {
    this.errors = {};

    if (!this.customer_code.trim()) {
      this.errors.customerCode = 'Customer code is required';
    }

    if (!this.name.trim()) {
      this.errors.name = 'Customer name is required';
    }

    if (!this.customer_type) {
      this.errors.customerType = 'Customer type is required';
    }

    if (!this.price_list_id) {
      this.errors.priceList = 'Price list is required';
    }

    if (!this.credit_limit || Number(this.credit_limit) <= 0) {
      this.errors.creditLimit = 'Credit limit is required';
    }

    return Object.keys(this.errors).length === 0;
  }


  private buildPayload() {
    const storeData = JSON.parse(localStorage.getItem('store_data') || '{}');

    return {
      address:          this.address,
      credit_limit:     this.credit_limit.toString(),
      customer_code:    this.customer_code,
      customer_type:    this.customer_type,
      email:            this.email,
      is_active:        this.is_active,
      metadata:         { tax_id: this.tax_id },
      name:             this.name,
      organization_id:  storeData.organization_id,
      outstanding_balance: this.outstanding_balance,
      phone:            `${this.selectedDialCode}${this.phone}`,
      price_list_id:    this.price_list_id,
    };
  }

  private onCreateSuccess(response: any): void {
    this.isSubmitting = false;
    this.toasty.success(response?.message || 'Customer created successfully.');
    this.resetForm();
  }

  private onCreateError(error: any): void {
    this.isSubmitting = false;
    this.toasty.error(error?.error?.message || 'Failed to create customer.');
    console.error('Error creating customer:', error);
  }


  private resetForm(): void {
    Object.assign(this, DEFAULT_FORM_STATE);
    this.errors               = {};
    this.selectedPriceListName = '';
  }
}