import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface Customer {
  id: string;
  name: string;
  mobileNo: string;
  avatar: string;
  taxNumber: string;
  email?: string;
  priceListId?: number;
  customerType?: string;
  loyalty_points?: number;
  loyalty_tier?: string;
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

  private getTerminalCode(): string {
    const raw =
      localStorage.getItem('terminal_code') ||
      localStorage.getItem('terminal_name') ||
      (localStorage.getItem('terminal_id') ? `T${localStorage.getItem('terminal_id')}` : 'POS');
    return (raw || 'POS').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'POS';
  }

  private generateRandomHex6(): string {
    const bytes = new Uint8Array(3);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 3; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  /** Map the API customer shape → our internal Customer interface */
  private mapApiCustomer(apiCustomer: any): Customer {
    const tier = apiCustomer.loyalty_tier ?? apiCustomer.loyaltyTier ?? apiCustomer.metadata?.loyalty_tier ?? '';
    return {
      id: String(apiCustomer.id ?? ''),
      name: apiCustomer.name,
      mobileNo: apiCustomer.phone ?? apiCustomer.mobileNo ?? '',
      avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(apiCustomer.name)}&background=7c3aed&color=fff`,
      taxNumber: apiCustomer.tax_number ?? apiCustomer.taxNumber ?? apiCustomer.metadata?.tax_number ?? '',
      email: apiCustomer.email ?? '',
      priceListId: apiCustomer.price_list_id,
      customerType: apiCustomer.customer_type ?? apiCustomer.customerType ?? '',
      loyalty_points: Number(apiCustomer.loyalty_points ?? apiCustomer.loyaltyPoints ?? 0),
      loyalty_tier: tier,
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
      const hasGuest = customers.some((c) => (c.name || '') === 'Guest ضيف');
      if (!hasGuest) {
        customers.unshift({
          id: 'guest-hardcoded',
          name: 'Guest ضيف',
          mobileNo: '',
          avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent('Guest')}&background=7c3aed&color=fff`,
          taxNumber: '',
          email: '',
          customerType: 'guest',
          priceListId: 1,
        });
      }
      console.log(`✅ Loaded ${customers.length} active customers`);
      return customers;
    } catch (error) {
      console.error('❌ Failed to load customers from API:', error);
      return [{
        id: 'guest-hardcoded',
        name: 'Guest ضيف',
        mobileNo: '',
        avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent('Guest')}&background=7c3aed&color=fff`,
        taxNumber: '',
        email: '',
        customerType: 'guest',
        priceListId: 1,
      }];
    }
  }

  /** Persist a regular POS customer locally; the database outbox syncs it upstream. */
  async createPosCustomer(customer: Customer): Promise<Customer> {
    const response = await firstValueFrom(this.http.post<any>(`${this.apiUrl}/api/customers`, {
      organization_id: this.getOrganizationId(),
      customer_code: `POS-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      name: customer.name.trim(),
      phone: customer.mobileNo.trim(),
      email: customer.email?.trim() || '',
      customer_type: 'regular',
      is_active: true,
      ...(customer.priceListId ? { price_list_id: customer.priceListId } : {}),
      metadata: customer.taxNumber?.trim() ? { tax_number: customer.taxNumber.trim() } : {},
    }));
    return this.mapApiCustomer(response?.data ?? response);
  }

  /**
   * POST /api/customers
   * Creates a guest customer with just name + phone and customer_type "guest".
   * Returns the newly created Customer (mapped from API response).
   */
  async createGuestCustomer(
    name: string,
    phone: string,
    email: string = '',
    address: string = ''
  ): Promise<Customer> {
    const orgId = this.getOrganizationId();
    const url = `${this.apiUrl}/api/customers`;

    const datePart = new Date().toISOString().split('T')[0].replace(/-/g, '');
    const terminalCode = this.getTerminalCode();
    const hexSuffix = this.generateRandomHex6();

    const payload = {
      name,
      phone,
      email,
      address,

      customer_code: `GUEST-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,

      customer_type: 'guest',
      organization_id: orgId,
      is_active: true,
      credit_limit: '1000.00',
      outstanding_balance: '0.00',
      price_list_id: 1,
      metadata: {},
    };

    console.log('🔵 Creating guest customer:', payload);

    const response = await firstValueFrom(
      this.http.post<any>(url, payload)
    );

    const apiCustomer = response?.data ?? response;
    const customer = this.mapApiCustomer(apiCustomer);
    console.log('✅ Guest customer created:', customer);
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
