import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { ToastyService } from '../../../../core/services/toasty.service';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

export interface Customer {
  id: string;
  organization_id: number;
  customer_code: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  customer_type: string | null;
  price_list_id: number | null;
  credit_limit: number;
  outstanding_balance: number;
  loyalty_points: number;
  loyalty_tier?: string | null;
  is_active: boolean;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

interface PriceList {
  id: string;
  name: string;
  price_list_type: string;
  is_default: boolean;
}

@Component({
  selector: 'app-customer-list',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule, ReactiveFormsModule, ...ERP_UI_KIT],
  templateUrl: './customer-list.component.html',
  styleUrl: './customer-list.component.scss',
})
export class CustomerListComponent implements OnInit {

  customers: Customer[] = [];
  allCustomers: Customer[] = [];
  filteredCustomers: Customer[] = [];
  priceLists: PriceList[] = [];

  readonly customerTypes = [
    { label: 'CUSTOMERS.REGULAR',      value: 'regular'      },
    { label: 'CUSTOMERS.RETAIL',      value: 'retail'      },
    { label: 'CUSTOMERS.WHOLESALE',   value: 'wholesale'   },
    { label: 'CUSTOMERS.PROMOTIONAL', value: 'promotional' },
    { label: 'CUSTOMERS.GUEST',       value: 'guest'       },
  ];

  isLoading  = true;
  isUpdating = false;
  isDeleting = false;

  searchQuery          = '';
  isFilterOpen         = false;
  selectedStatuses: string[] = [];
  selectedTypes: string[]    = [];


  showEditModal     = false;
  selectedCustomer!: Customer;
  customerForm!: FormGroup;
  selectedPriceListName = '';
  originalFormValue: any;

  showDeleteModal   = false;
  customerToDelete!: Customer;

  hasAddPermission = false;
  hasDeletePermission = false;
  hasUpdatePermission = false;

  private readonly apiUrl = environment.baseUrl;

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
    private readonly fb: FormBuilder,
    private readonly toasty: ToastyService,
  ) {}

  ngOnInit(): void {
    this.checkPermissions();
    this.initForm();
    this.getCustomers();
    this.getPriceLists();
  }

  checkPermissions(): void {
    try {
      const navStr = sessionStorage.getItem('UI-navigations');
      if (!navStr) return;
      const navData = JSON.parse(navStr);
      if (!navData || !navData.data) return;

      const customersModule = navData.data.find((m: any) => m.module_code === 'customers');
      if (!customersModule || !customersModule.menus) return;

      const customersMenu = customersModule.menus.find((menu: any) => menu.menu_code === 'customers');
      if (!customersMenu || !customersMenu.submenus) return;

      // Check Add Customer submenu for add permission
      const addCustomerSubmenu = customersMenu.submenus.find((s: any) => s.submenu_code === 'add_customer');
      if (addCustomerSubmenu && addCustomerSubmenu.required_permissions) {
        this.hasAddPermission = addCustomerSubmenu.required_permissions.includes('customers:add');
      }

      // Check Customer List submenu for update, delete, view
      const customerListSubmenu = customersMenu.submenus.find((s: any) => s.submenu_code === 'customer_list');
      const listPerms = customerListSubmenu?.required_permissions || [];
      
      this.hasDeletePermission = listPerms.includes('customers:delete');
      this.hasUpdatePermission = listPerms.includes('customers:update');

    } catch (e) {
      console.error('Error checking permissions:', e);
      this.hasAddPermission = false;
      this.hasDeletePermission = false;
      this.hasUpdatePermission = false;
    }
  }


  get totalCustomers(): number {
    return this.allCustomers.length;
  }

  get totalActiveCustomers(): number {
    return this.allCustomers.filter(c => c.is_active).length;
  }

  get totalOutstandingBalance(): number {
    return this.allCustomers.reduce((sum, c) => sum + c.outstanding_balance, 0);
  }

  get totalLoyaltyPoints(): number {
    return this.allCustomers.reduce((sum, c) => sum + c.loyalty_points, 0);
  }

  get customersAddedThisMonth(): number {
    const now = new Date();
    return this.allCustomers.filter(c => {
      const created = new Date(c.created_at);
      return created.getMonth() === now.getMonth()
          && created.getFullYear() === now.getFullYear();
    }).length;
  }

  get activeRate(): number {
    return this.totalCustomers
      ? Math.round((this.totalActiveCustomers / this.totalCustomers) * 100)
      : 0;
  }

  get outstandingAccounts(): number {
    return this.customers.filter(c => Number(c.outstanding_balance) > 0).length;
  }

  get hasChanges(): boolean {
    return JSON.stringify(this.customerForm.getRawValue())
        !== JSON.stringify(this.originalFormValue);
  }


  getCustomers(): void {
    this.isLoading = true;
    const orgId = this.getOrganizationId();
    if (orgId === null) { this.isLoading = false; return; }

    this.http
      .get<any>(`${this.apiUrl}/api/customers`, {
        headers: this.getHeaders(),
        params: new HttpParams().set('organization_id', orgId),
      })
      .subscribe({
        next: ({ data }) => {
          this.allCustomers     = data ?? [];
          this.customers        = data ?? [];
          this.filteredCustomers = [...this.customers];
          this.applyFilter();
          this.isLoading = false;
        },
        error: err => {
          console.error('Failed to load customers:', err);
          this.isLoading = false;
        },
      });
  }

  getPriceLists(): void {
    this.http
      .get<any>(`${this.apiUrl}/api/price-lists/active`, {
        headers: this.getHeaders(),
      })
      .subscribe({
        next: res  => { this.priceLists = res.data ?? []; },
        error: err => { console.error('Failed to load price lists:', err); },
      });
  }

  searchCustomers(query: string): void {
    if (!query.trim()) {
      this.getCustomers();
      return;
    }

    this.isLoading = true;
    const orgId = this.getOrganizationId();
    if (orgId === null) { this.isLoading = false; return; }

    this.http
      .get<any>(
        `${this.apiUrl}/api/customers/search`,
        {
          headers: this.getHeaders(),
          params: new HttpParams().set('organization_id', orgId).set('q', query).set('limit', 10),
        },
      )
      .subscribe({
        next: res => {
          this.customers         = res.data ?? [];
          this.filteredCustomers = [...this.customers];
          this.applyFilter();
          this.isLoading = false;
        },
        error: err => {
          console.error('Search failed:', err);
          this.customers = [];
          this.isLoading = false;
        },
      });
  }

  updateCustomer(): void {
    if (this.customerForm.invalid) {
      this.customerForm.markAllAsTouched();
      return;
    }

    // Collect only dirty fields
    const payload: Record<string, any> = {};
    Object.entries(this.customerForm.controls).forEach(([key, control]) => {
      if (control.dirty) payload[key] = control.value;
    });

    // Normalise credit_limit to a decimal string
    if (payload['credit_limit'] != null) {
      payload['credit_limit'] = Number(payload['credit_limit']).toFixed(2);
    }

    if (!Object.keys(payload).length) {
      this.closeEditModal();
      return;
    }

    this.isUpdating = true;
    this.http
      .put<any>(`${this.apiUrl}/api/customers/${this.selectedCustomer.id}`, payload, {
        headers: this.getHeaders(),
      })
      .subscribe({
        next: () => {
          this.isUpdating = false;
          this.closeEditModal();
          this.getCustomers();
        },
        error: err => {
          this.isUpdating = false;
          console.error('Failed to update customer:', err);
        },
      });
  }

  deleteCustomer(): void {
    if (!this.customerToDelete) return;

    this.isDeleting = true;
    this.http
      .delete<any>(`${this.apiUrl}/api/customers/${this.customerToDelete.id}`, {
        headers: this.getHeaders(),
      })
      .subscribe({
        next: res => {
          this.isDeleting = false;
          this.toasty.success(res?.message ?? 'Customer deleted successfully.');
          this.closeDeleteModal();
          this.getCustomers();
        },
        error: err => {
          this.isDeleting = false;
          this.toasty.error(err?.error?.message ?? 'Failed to delete customer.');
          console.error(err);
        },
      });
  }


  applyFilter(): void {
    this.filteredCustomers = this.customers.filter(customer => {
      const status        = customer.is_active ? 'active' : 'inactive';
      const matchesStatus = !this.selectedStatuses.length || this.selectedStatuses.includes(status);
      const matchesType   = !this.selectedTypes.length   || (customer.customer_type ? this.selectedTypes.includes(customer.customer_type) : false);
      return matchesStatus && matchesType;
    });
  }

  clearFilter(): void {
    this.selectedStatuses  = [];
    this.selectedTypes     = [];
    this.filteredCustomers = [...this.customers];
  }

  toggleStatus(status: string): void {
    this.toggleArrayItem(this.selectedStatuses, status);
    this.applyFilter();
  }

  toggleType(type: string): void {
    this.toggleArrayItem(this.selectedTypes, type);
    this.applyFilter();
  }

  getLoyaltyTier(customer: Customer): string {
    const tier =
      customer?.loyalty_tier ||
      (customer as any)?.loyaltyTier ||
      (customer?.metadata as any)?.loyalty_tier ||
      (customer?.metadata as any)?.loyaltyTier ||
      (customer?.metadata as any)?.tier ||
      '';
    return typeof tier === 'string' ? tier.trim() : '';
  }

  getLoyaltyTierBadge(customer: Customer): { label: string; class: string; icon: string } {
    const rawTier = this.getLoyaltyTier(customer);
    const tier = rawTier.toLowerCase();
    switch (tier) {
      case 'platinum':
        return {
          label: 'Platinum',
          class: 'bg-indigo-50 text-indigo-700 border border-indigo-200',
          icon: 'fa fa-diamond',
        };
      case 'gold':
        return {
          label: 'Gold',
          class: 'bg-amber-50 text-amber-700 border border-amber-200',
          icon: 'fa fa-trophy',
        };
      case 'silver':
        return {
          label: 'Silver',
          class: 'bg-slate-100 text-slate-700 border border-slate-300',
          icon: 'fa fa-shield',
        };
      case 'bronze':
        return {
          label: 'Bronze',
          class: 'bg-orange-50 text-orange-800 border border-orange-200',
          icon: 'fa fa-award',
        };
      default:
        if (rawTier) {
          return {
            label: rawTier.charAt(0).toUpperCase() + rawTier.slice(1),
            class: 'bg-gray-light3 text-slate-gray border border-white-light',
            icon: 'fa fa-tag',
          };
        }
        return { label: '—', class: 'text-slate-400 font-normal', icon: '' };
    }
  }

  openEditModal(customer: Customer): void {
    this.selectedCustomer = customer;

    this.customerForm.reset();
    this.customerForm.patchValue({
      name:          customer.name,
      email:         customer.email,
      phone:         customer.phone,
      address:       customer.address,
      customer_type: customer.customer_type,
      price_list_id: customer.price_list_id,
      credit_limit:  customer.credit_limit,
      is_active:     customer.is_active,
    });

    this.originalFormValue = this.customerForm.getRawValue();

    this.customerForm.markAsPristine();
    this.customerForm.markAsUntouched();

    this.showEditModal = true;
  }

  closeEditModal(): void {
    this.showEditModal        = false;
    this.selectedPriceListName = '';
    this.selectedCustomer     = {} as Customer;
    this.customerForm.reset();
  }

  selectCustomerType(type: string): void {
    this.customerForm.patchValue({ customer_type: type });
    this.customerForm.get('customer_type')?.markAsDirty();
  }

  

  openDeleteModal(customer: Customer): void {
    this.customerToDelete = customer;
    this.showDeleteModal  = true;
  }

  closeDeleteModal(): void {
    this.showDeleteModal  = false;
    this.isDeleting       = false;
    this.customerToDelete = {} as Customer;
  }


  goToAddCustomer(): void {
    this.router.navigate(['/customers/new']);
  }


  private initForm(): void {
    this.customerForm = this.fb.group({
      name:          [''],
      email:         [''],
      phone:         [''],
      address:       [''],
      customer_type: [''],
      price_list_id: [null],
      credit_limit:  ['0'],
      is_active:     [true],
    });
  }

  private getHeaders(): HttpHeaders {
    return new HttpHeaders({
      'x-tenant-id':  localStorage.getItem('tenantId') ?? '',
      Authorization: `Bearer ${localStorage.getItem('token') ?? ''}`,
    });
  }

  /** Resolves a valid positive integer organization id, or null if unavailable. */
  private getOrganizationId(): number | null {
    const valid = (v: unknown): number | null => {
      const n = Number(v);
      return Number.isInteger(n) && n > 0 ? n : null;
    };
    try {
      const storeData = JSON.parse(localStorage.getItem('store_data') ?? '{}');
      const fromStore = valid(storeData?.organization_id);
      if (fromStore) return fromStore;
      const rawDecoded = localStorage.getItem('decoded');
      if (rawDecoded) return valid(JSON.parse(rawDecoded)?.organization_id);
    } catch { /* fall through */ }
    return null;
  }

  /** Adds item if absent, removes it if present. Mutates the array in place. */
  private toggleArrayItem<T>(arr: T[], item: T): void {
    const index = arr.indexOf(item);
    index > -1 ? arr.splice(index, 1) : arr.push(item);
  }
}