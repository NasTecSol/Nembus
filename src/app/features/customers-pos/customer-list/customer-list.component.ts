import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { CustomerService, Customer } from '../../../core/services/customer.service';

@Component({
  selector: 'app-customer-list',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  template: `
    <div class="min-h-screen bg-slate-50 p-6">
      <!-- Header -->
      <div class="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 class="text-3xl font-bold text-slate-800 tracking-tight flex items-center gap-3">
            <span class="p-2.5 bg-primary/10 text-primary rounded-xl">
              <i class="fas fa-users"></i>
            </span>
            Customers Directory
          </h1>
          <p class="text-slate-500 mt-1.5 text-sm">
            View customer details, check active credit, and assign customers to orders.
          </p>
        </div>

        <div class="flex items-center gap-3">
          <button 
            (click)="goBack()" 
            class="px-4 py-2.5 border border-slate-200 bg-white text-slate-700 rounded-xl font-semibold text-sm hover:bg-slate-50 transition-colors flex items-center gap-2"
          >
            <i class="fas fa-arrow-left"></i>
            Back
          </button>

          <button 
            (click)="navigateToAddCustomer()" 
            class="px-4 py-2.5 bg-primary hover:bg-primary-dark text-white rounded-xl font-semibold text-sm transition-colors shadow-md hover:shadow-lg flex items-center gap-2"
          >
            <i class="fas fa-user-plus"></i>
            Add Customer
          </button>
        </div>
      </div>

      <!-- Controls & Search -->
      <div class="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm mb-6 flex flex-col md:flex-row gap-4 items-center justify-between">
        <div class="relative w-full md:max-w-md">
          <span class="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
            <i class="fas fa-search"></i>
          </span>
          <input 
            type="text" 
            [(ngModel)]="searchQuery" 
            (input)="onSearch()"
            placeholder="Search by name, mobile, email or tax code..."
            class="w-full pl-10 pr-4 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-sm text-slate-800 bg-slate-50"
          />
        </div>

        <div class="flex items-center gap-2 text-xs text-slate-500 font-semibold uppercase">
          <span>Active Customers:</span>
          <span class="px-2.5 py-1 bg-slate-100 text-slate-800 rounded-lg text-sm font-bold border border-slate-200">
            {{ filteredCustomers.length }} / {{ customers.length }}
          </span>
        </div>
      </div>

      <!-- Loading State -->
      <div *ngIf="isLoading" class="flex flex-col items-center justify-center py-24">
        <i class="fas fa-spinner fa-spin text-5xl text-primary mb-4"></i>
        <p class="text-slate-500 font-medium">Fetching customers...</p>
      </div>

      <!-- Customers Grid -->
      <div *ngIf="!isLoading" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        <div 
          *ngFor="let item of filteredCustomers" 
          [class.ring-2]="isSelectedCustomer(item)"
          [class.ring-primary]="isSelectedCustomer(item)"
          [ngClass]="isGuest(item) ? 'border-violet-200 bg-violet-50/10' : 'border-slate-200 bg-white'"
          class="rounded-2xl p-6 border shadow-sm hover:shadow-md transition-shadow relative overflow-hidden flex flex-col justify-between"
        >
          <!-- Selected Ribbon badge -->
          <div 
            *ngIf="isSelectedCustomer(item)" 
            class="absolute top-0 right-0 bg-primary text-white text-[10px] font-extrabold uppercase tracking-wider py-1 px-3.5 rounded-bl-xl flex items-center gap-1 shadow-sm"
          >
            <i class="fas fa-check-circle"></i>
            Active Cart
          </div>

          <div>
            <!-- Profile avatar/name -->
            <div class="flex items-center gap-4 mb-5">
              <img [src]="item.avatar" alt="Avatar" class="w-12 h-12 rounded-xl shadow-sm bg-slate-100 object-cover" />
              <div>
                <div class="flex items-center gap-1.5 flex-wrap">
                  <h3 class="text-base font-bold text-slate-800 tracking-tight">{{ item.name }}</h3>
                  <span *ngIf="isGuest(item)" 
                        class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-violet-100 text-violet-700 border border-violet-200">
                    <i class="fas fa-thumbtack text-[8px] rotate-45 text-violet-500"></i>
                    {{ 'POS.CUSTOMER.GUEST_PINNED' | translate }}
                  </span>
                </div>
                <span *ngIf="!isGuest(item)" class="inline-flex px-2 py-0.5 bg-slate-100 text-slate-600 rounded-lg text-[10px] font-semibold border mt-1">
                  ID: #{{ item.id }}
                </span>
                <span *ngIf="isGuest(item)" class="inline-flex px-2 py-0.5 bg-violet-100 text-violet-700 rounded-lg text-[10px] font-semibold border mt-1">
                  System Default
                </span>
              </div>
            </div>

            <!-- Contact info list -->
            <div class="space-y-2.5 text-xs text-slate-600 mb-6">
              <div class="flex items-center gap-2.5">
                <i class="fas fa-phone text-slate-400 w-4"></i>
                <span class="font-semibold text-slate-700">{{ item.mobileNo || 'No phone number' }}</span>
              </div>
              <div class="flex items-center gap-2.5">
                <i class="fas fa-envelope text-slate-400 w-4"></i>
                <span class="truncate text-slate-500">{{ item.email || 'No email' }}</span>
              </div>
              <div *ngIf="item.taxNumber" class="flex items-center gap-2.5">
                <i class="fas fa-percent text-slate-400 w-4"></i>
                <span>Tax VAT: <span class="font-semibold text-slate-700">{{ item.taxNumber }}</span></span>
              </div>
            </div>
          </div>

          <!-- Action Buttons -->
          <div class="flex gap-2.5 pt-4 border-t border-slate-100">
            <button
              *ngIf="!isSelectedCustomer(item)"
              (click)="selectCustomer(item)"
              class="flex-1 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-1.5"
            >
              <i class="fas fa-cart-arrow-down"></i>
              Select for Order
            </button>

            <button
              *ngIf="isSelectedCustomer(item)"
              (click)="deselectCustomer()"
              class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-1.5"
            >
              <i class="fas fa-times-circle"></i>
              Deselect
            </button>
            
            <button
              (click)="viewCustomerHistory(item)"
              class="px-3 py-2 border border-slate-200 hover:bg-slate-50 text-slate-500 hover:text-slate-800 rounded-xl transition-colors"
              title="View purchase history"
            >
              <i class="fas fa-history"></i>
            </button>
          </div>
        </div>
      </div>

      <!-- Empty State -->
      <div *ngIf="!isLoading && filteredCustomers.length === 0" class="bg-white border border-slate-200 rounded-2xl p-12 text-center max-w-md mx-auto mt-12 shadow-sm">
        <i class="fas fa-users-slash text-5xl text-slate-300 mb-4 block"></i>
        <h3 class="text-lg font-bold text-slate-800 mb-1">No Customers Found</h3>
        <p class="text-slate-500 text-sm mb-6">We couldn't find any customers matching "{{ searchQuery }}"</p>
        <button 
          (click)="navigateToAddCustomer()"
          class="px-5 py-2.5 bg-primary text-white rounded-xl font-semibold text-xs hover:bg-primary-dark transition-colors shadow-md flex items-center justify-center gap-2 mx-auto"
        >
          <i class="fas fa-user-plus"></i>
          Register New Customer
        </button>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
    }
  `]
})
export class CustomerListComponent implements OnInit {
  public customers: Customer[] = [];
  public filteredCustomers: Customer[] = [];
  public selectedCustomer: Customer | null = null;
  public isLoading = true;
  
  public searchQuery = '';

  constructor(
    private customerService: CustomerService,
    private router: Router
  ) {}

  async ngOnInit(): Promise<void> {
    // Sync currently selected customer from service
    this.customerService.selectedCustomer$.subscribe(c => {
      this.selectedCustomer = c;
    });

    await this.loadCustomers();
  }

  async loadCustomers(): Promise<void> {
    this.isLoading = true;
    try {
      this.customers = await this.customerService.getAllCustomers();
      
      // Fallback mockup data if the database does not have customers yet
      if (this.customers.length === 0) {
        this.customers = [
          {
            id: '00000000-0000-4000-8000-000000000101',
            name: 'Sarah Miller',
            mobileNo: '+966 50 123 4567',
            avatar: 'https://ui-avatars.com/api/?name=Sarah+Miller&background=0ea5e9&color=fff',
            taxNumber: '1004382910398',
            email: 'sarah.miller@example.com',
            priceListId: 1
          },
          {
            id: '00000000-0000-4000-8000-000000000102',
            name: 'Ahmed Al-Shehri',
            mobileNo: '+966 55 987 6543',
            avatar: 'https://ui-avatars.com/api/?name=Ahmed+Al-Shehri&background=10b981&color=fff',
            taxNumber: '1005938201934',
            email: 'ahmed.shehri@gmail.com',
            priceListId: 1
          },
          {
            id: '00000000-0000-4000-8000-000000000103',
            name: 'Global Coffee Distributors',
            mobileNo: '+966 56 444 8888',
            avatar: 'https://ui-avatars.com/api/?name=Global+Coffee&background=f59e0b&color=fff',
            taxNumber: '1007788990022',
            email: 'info@globalcoffee.sa',
            priceListId: 2
          }
        ];
      }

      this.filteredCustomers = [...this.customers];
    } catch (e) {
      console.error('Failed to load customers:', e);
    } finally {
      this.isLoading = false;
    }
  }

  onSearch(): void {
    const q = this.searchQuery.toLowerCase().trim();
    if (!q) {
      this.filteredCustomers = [...this.customers];
      return;
    }

    this.filteredCustomers = this.customers.filter(c => 
      c.name.toLowerCase().includes(q) || 
      c.mobileNo.includes(q) || 
      (c.email && c.email.toLowerCase().includes(q)) ||
      (c.taxNumber && c.taxNumber.includes(q))
    );
  }

  isGuest(customer: any): boolean {
    if (!customer) return false;
    return (customer.name || '') === 'Guest ضيف';
  }

  isSelectedCustomer(customer: Customer): boolean {
    return this.selectedCustomer !== null && this.selectedCustomer.id === customer.id;
  }

  selectCustomer(customer: Customer): void {
    this.customerService.setSelectedCustomer(customer);
  }

  deselectCustomer(): void {
    this.customerService.setSelectedCustomer(null);
  }

  viewCustomerHistory(customer: Customer): void {
    this.router.navigate(['/dashboard/customers/history'], { queryParams: { customer_id: customer.id } });
  }

  navigateToAddCustomer(): void {
    this.router.navigate(['/dashboard/customers/new']);
  }

  goBack(): void {
    this.router.navigate(['/dashboard']);
  }
}
