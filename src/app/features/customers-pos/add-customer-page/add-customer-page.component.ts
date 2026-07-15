import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { CustomerService } from '../../../core/services/customer.service';

@Component({
  selector: 'app-add-customer-page',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  template: `
    <div class="min-h-screen bg-slate-50 p-6 flex items-center justify-center">
      <div class="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-lg w-full overflow-hidden">
        
        <!-- Header -->
        <div class="p-6 border-b border-slate-100 bg-slate-50 flex items-center gap-4">
          <div class="p-3 bg-primary text-white rounded-xl shadow-md">
            <i class="fas fa-user-plus text-xl"></i>
          </div>
          <div>
            <h2 class="text-xl font-bold text-slate-800 tracking-tight">Register New Customer</h2>
            <p class="text-xs text-slate-400 mt-0.5">Add customer contact details and optional tax info.</p>
          </div>
        </div>

        <!-- Form content -->
        <form (ngSubmit)="onSubmit()" #customerForm="ngForm" class="p-6 space-y-5 text-sm text-slate-700">
          
          <!-- Full Name -->
          <div>
            <label for="name" class="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Full Name <span class="text-rose-500">*</span>
            </label>
            <input 
              type="text" 
              id="name" 
              name="name"
              required
              [(ngModel)]="form.name"
              #nameInput="ngModel"
              placeholder="e.g. John Doe"
              class="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-sm bg-slate-50"
            />
            <div *ngIf="nameInput.invalid && (nameInput.dirty || nameInput.touched)" class="text-rose-500 text-xs mt-1">
              Customer name is required.
            </div>
          </div>

          <!-- Mobile Number -->
          <div>
            <label for="phone" class="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Mobile / Phone Number <span class="text-rose-500">*</span>
            </label>
            <input 
              type="tel" 
              id="phone" 
              name="phone"
              required
              [(ngModel)]="form.phone"
              #phoneInput="ngModel"
              placeholder="e.g. +966 50 123 4567"
              class="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-sm bg-slate-50"
            />
            <div *ngIf="phoneInput.invalid && (phoneInput.dirty || phoneInput.touched)" class="text-rose-500 text-xs mt-1">
              Mobile number is required.
            </div>
          </div>

          <!-- Email -->
          <div>
            <label for="email" class="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Email Address
            </label>
            <input 
              type="email" 
              id="email" 
              name="email"
              [(ngModel)]="form.email"
              placeholder="e.g. customer@example.com"
              class="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-sm bg-slate-50"
            />
          </div>

          <!-- Address -->
          <div>
            <label for="address" class="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Billing / Delivery Address
            </label>
            <textarea 
              id="address" 
              name="address"
              rows="3"
              [(ngModel)]="form.address"
              placeholder="Building, street, district, city..."
              class="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-sm bg-slate-50 resize-none"
            ></textarea>
          </div>

          <!-- Error Alert Banner -->
          <div *ngIf="errorMessage" class="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-start gap-2.5">
            <i class="fas fa-exclamation-triangle mt-0.5"></i>
            <span>{{ errorMessage }}</span>
          </div>

          <!-- Success Alert Banner -->
          <div *ngIf="successMessage" class="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-start gap-2.5">
            <i class="fas fa-check-circle mt-0.5"></i>
            <span>{{ successMessage }}</span>
          </div>

          <!-- Footer Actions -->
          <div class="flex gap-3 pt-4 border-t border-slate-100 bg-white">
            <button
              type="submit"
              [disabled]="customerForm.invalid || isSaving"
              [class.opacity-60]="customerForm.invalid || isSaving"
              [class.cursor-not-allowed]="customerForm.invalid || isSaving"
              class="flex-1 py-3 bg-primary hover:bg-primary-dark text-white rounded-xl font-semibold text-sm transition-colors shadow-md hover:shadow-lg flex items-center justify-center gap-1.5"
            >
              <i *ngIf="isSaving" class="fas fa-spinner fa-spin"></i>
              <i *ngIf="!isSaving" class="fas fa-save"></i>
              Save Customer
            </button>

            <button
              type="button"
              (click)="cancel()"
              [disabled]="isSaving"
              class="px-5 py-3 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl font-semibold text-sm transition-colors"
            >
              Cancel
            </button>
          </div>

        </form>

      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
    }
  `]
})
export class AddCustomerPageComponent {
  public form = {
    name: '',
    phone: '',
    email: '',
    address: ''
  };

  public isSaving = false;
  public errorMessage = '';
  public successMessage = '';

  constructor(
    private customerService: CustomerService,
    private router: Router
  ) {}

  async onSubmit(): Promise<void> {
    if (!this.form.name || !this.form.phone) {
      this.errorMessage = 'Name and Phone number are required fields.';
      return;
    }

    this.isSaving = true;
    this.errorMessage = '';
    this.successMessage = '';

    try {
      // Call createGuestCustomer to POST data to the /api/customers endpoint
      const newCustomer = await this.customerService.createGuestCustomer(
        this.form.name,
        this.form.phone,
        this.form.email,
        this.form.address
      );

      this.successMessage = `Customer "${newCustomer.name}" registered successfully!`;
      
      // Auto assign the new customer to the current cart
      this.customerService.setSelectedCustomer(newCustomer);

      // Redirect back to list after a short delay
      setTimeout(() => {
        this.router.navigate(['/dashboard/customers']);
      }, 1500);

    } catch (e: any) {
      console.error('Failed to create customer:', e);
      this.errorMessage = e.message || 'An error occurred while creating the customer. Please try again.';
    } finally {
      this.isSaving = false;
    }
  }

  cancel(): void {
    this.router.navigate(['/dashboard/customers']);
  }
}
