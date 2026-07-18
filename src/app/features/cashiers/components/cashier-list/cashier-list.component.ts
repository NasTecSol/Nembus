import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { StoreService, StoreData } from '../../../../core/services/store.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { environment } from '../../../../../environments/environment';

export interface EnrichedCashier {
  id: number;
  user_id: number;
  cashier_code: string;
  drawer_limit: string | number;
  discount_limit: string | number;
  is_active: boolean;
  store_id: number;
  metadata?: any;
  assignedUser?: {
    username: string;
    email: string;
    employee_code: string;
  };
}

@Component({
  selector: 'app-cashier-list',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './cashier-list.component.html',
  styleUrl: './cashier-list.component.scss'
})
export class CashierListComponent implements OnInit, OnDestroy {
  submenuId = 28;
  submenuName = 'Cashier List';
  submenuCode = 'cashier_list';

  private apiUrl = environment.baseUrl;
  private subscriptions: Subscription = new Subscription();

  selectedStore: StoreData | null = null;
  cashiers: EnrichedCashier[] = [];
  storeUsers: any[] = [];
  
  isLoading = false;
  searchTerm = '';
  errorMessage: string | null = null;

  constructor(
    private http: HttpClient,
    private router: Router,
    private storeService: StoreService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    // Subscribe to store selection changes
    this.subscriptions.add(
      this.storeService.storeData$.subscribe({
        next: (store) => {
          this.selectedStore = store;
          if (store) {
            this.loadData(store.id);
          } else {
            this.cashiers = [];
          }
        },
        error: (err) => {
          console.error('Error in store selection subscription:', err);
        }
      })
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  async loadData(storeId: number): Promise<void> {
    this.isLoading = true;
    this.errorMessage = null;
    try {
      // 1. Fetch store users first
      await this.loadStoreUsers(storeId);
      // 2. Fetch cashiers and enrich them
      await this.loadCashiers(storeId);
    } catch (error: any) {
      console.error('❌ Error loading store cashier data:', error);
      this.errorMessage = 'Failed to load cashier list. Please try again.';
      this.toasty.error(this.errorMessage);
    } finally {
      this.isLoading = false;
    }
  }

  async loadStoreUsers(storeId: number): Promise<void> {
    try {
      const url = `${this.apiUrl}/api/users/store/${storeId}`;
      const response: any = await this.http.get(url).toPromise();
      
      if (Array.isArray(response)) {
        this.storeUsers = response;
      } else if (response && response.data && Array.isArray(response.data)) {
        this.storeUsers = response.data;
      } else if (response && response.users && Array.isArray(response.users)) {
        this.storeUsers = response.users;
      } else {
        this.storeUsers = [];
      }
      console.log('✅ Loaded store users:', this.storeUsers.length);
    } catch (error) {
      console.error('❌ Error loading store users:', error);
      this.storeUsers = [];
    }
  }

  async loadCashiers(storeId: number): Promise<void> {
    const url = `${this.apiUrl}/api/cashiers/store/${storeId}`;
    const response: any = await this.http.get(url).toPromise();

    let data: any[] = [];
    if (Array.isArray(response)) {
      data = response;
    } else if (response && response.data && Array.isArray(response.data)) {
      data = response.data;
    }

    // Enrich cashiers with user details
    this.cashiers = data.map(cashier => {
      const user = this.storeUsers.find(u => u.id === cashier.user_id);
      return {
        ...cashier,
        assignedUser: user ? {
          username: user.username,
          email: user.email,
          employee_code: user.employee_code || ''
        } : undefined
      };
    });

    console.log('✅ Loaded enriched cashiers:', this.cashiers.length);
  }

  get filteredCashiers(): EnrichedCashier[] {
    if (!this.searchTerm) {
      return this.cashiers;
    }
    const term = this.searchTerm.toLowerCase().trim();
    return this.cashiers.filter(c => {
      const codeMatch = c.cashier_code?.toLowerCase().includes(term);
      const userMatch = c.assignedUser?.username?.toLowerCase().includes(term) ||
                        c.assignedUser?.email?.toLowerCase().includes(term);
      return codeMatch || userMatch;
    });
  }

  navigateToAddCashier(): void {
    this.router.navigate(['/cashiers/new']);
  }

  navigateToActiveSessions(): void {
    this.router.navigate(['/cashiers/sessions/active']);
  }

  navigateToSessionHistory(): void {
    this.router.navigate(['/cashiers/sessions/history']);
  }

  async toggleCashierStatus(cashier: EnrichedCashier): Promise<void> {
    const updatedStatus = !cashier.is_active;
    const url = `${this.apiUrl}/api/cashiers/${cashier.id}`;
    
    const previousStatus = cashier.is_active;
    cashier.is_active = updatedStatus;
    
    try {
      const payload = {
        ...cashier,
        is_active: updatedStatus
      };
      // Remove enriched properties before sending
      delete (payload as any).assignedUser;
      
      await this.http.put(url, payload).toPromise();
      this.toasty.success(`Cashier status updated to ${updatedStatus ? 'Active' : 'Inactive'}.`);
    } catch (error) {
      console.error('❌ Failed to update cashier status:', error);
      cashier.is_active = previousStatus; // Revert
      this.toasty.error('Failed to update cashier status.');
    }
  }

  async deleteCashier(cashierId: number): Promise<void> {
    if (!confirm('Are you sure you want to delete this cashier?')) {
      return;
    }
    
    const url = `${this.apiUrl}/api/cashiers/${cashierId}`;
    try {
      await this.http.delete(url).toPromise();
      this.toasty.success('Cashier deleted successfully.');
      if (this.selectedStore) {
        this.loadData(this.selectedStore.id);
      }
    } catch (error) {
      console.error('❌ Failed to delete cashier:', error);
      this.toasty.error('Failed to delete cashier.');
    }
  }
}
