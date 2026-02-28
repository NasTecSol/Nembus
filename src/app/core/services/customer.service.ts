import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface Customer {
  id: any;
  name: string;
  mobileNo: string;
  avatar: string;
  taxNumber: string;
  email?: string;
  priceListId?: number;
}

@Injectable({
  providedIn: 'root',
})
export class CustomerService {
  private readonly apiUrl = environment.baseUrl;

  // BehaviorSubject holds selected customer; initial value null = no customer selected yet
  private selectedCustomer = new BehaviorSubject<Customer | null>(null);
  public selectedCustomer$ = this.selectedCustomer.asObservable();

  constructor(private http: HttpClient) {}

  // ─── Helpers ─────────────────────────────────────────────────────────────

  private getOrganizationId(): number {
    const raw = localStorage.getItem('decoded');
    if (!raw) return 1;
    try {
      const decoded = JSON.parse(raw);
      return parseInt(decoded?.organization_id ?? '1', 10);
    } catch {
      return 1;
    }
  }

  /** Map the API customer shape → our internal Customer interface */
  private mapApiCustomer(apiCustomer: any): Customer {
    return {
      id: apiCustomer.id,
      name: apiCustomer.name,
      mobileNo: apiCustomer.phone ?? apiCustomer.mobileNo ?? '',
      avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(apiCustomer.name)}&background=7c3aed&color=fff`,
      taxNumber: apiCustomer.tax_number ?? apiCustomer.taxNumber ?? '',
      email: apiCustomer.email ?? '',
      priceListId: apiCustomer.price_list_id,
    };
  }

  // ─── API ──────────────────────────────────────────────────────────────────

  /**
   * GET /api/customers/active?organization_id={orgId}
   * Returns all active customers for this organisation.
   */
  async getAllCustomers(): Promise<Customer[]> {
    const orgId = this.getOrganizationId();
    const url = `${this.apiUrl}/api/customers/active`;

    console.log('🔵 Fetching active customers for org:', orgId);

    try {
      const response = await firstValueFrom(
        this.http.get<any>(url, { params: { organization_id: orgId } })
      );

      // Support both array response and { data: [] } envelope
      const raw: any[] = Array.isArray(response)
        ? response
        : response?.data ?? [];

      const customers = raw.map((c) => this.mapApiCustomer(c));
      console.log(`✅ Loaded ${customers.length} active customers`);
      return customers;
    } catch (error) {
      console.error('❌ Failed to load customers from API:', error);
      return [];
    }
  }

  // Add a new customer locally (used for guest)
  addCustomer(customer: Customer): Customer {
    return customer;
  }

  // Search customer by ID
  searchCustomer(id: any): Customer | undefined {
    return undefined;
  }

  // Get current selected customer value
  selectedCustomerValue(): Customer | null {
    return this.selectedCustomer.value;
  }

  // Set selected customer
  setSelectedCustomer(customer: Customer | null): void {
    this.selectedCustomer.next(customer);
  }
}
