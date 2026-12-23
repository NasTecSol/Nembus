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
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

@Component({
  selector: 'app-add-cashier',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: './add-cashier.component.html',
  styleUrl: './add-cashier.component.scss'
})
export class AddCashierComponent implements OnInit, OnDestroy {
  submenuId = 29;
  submenuName = 'Add Cashier';
  submenuCode = 'add_cashier';

  private apiUrl = environment.baseUrl;
  private subscriptions: Subscription = new Subscription();

  stores: StoreData[] = [];
  selectedStore: StoreData | null = null;
  storeUsers: any[] = [];
  existingCashiers: any[] = [];
  filteredUsers: any[] = [];
  terminals: any[] = [];

  selectedUserId: number | null = null;
  cashierCode = '';
  drawerLimit = '';
  discountLimit = '';
  isActive = true;
  selectedTerminalIds: number[] = [];

  isLoadingStores = false;
  isLoadingUsers = false;
  isSubmitting = false;

  constructor(
    private http: HttpClient,
    private router: Router,
    private storeService: StoreService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    // 1. Subscribe to selected store changes from StoreService
    this.subscriptions.add(
      this.storeService.storeData$.subscribe({
        next: (store) => {
          if (store) {
            this.selectedStore = store;
            this.loadStoreData(store.id);
          }
        }
      })
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  async loadStoreData(storeId: number): Promise<void> {
    this.isLoadingUsers = true;
    this.storeUsers = [];
    this.existingCashiers = [];
    this.filteredUsers = [];
    this.terminals = [];
    this.selectedUserId = null;
    this.selectedTerminalIds = [];
    
    try {
      // 1. Fetch store users
      const usersUrl = `${this.apiUrl}/api/users/store/${storeId}`;
      const usersRes: any = await this.http.get(usersUrl).toPromise();
      let usersList = [];
      if (Array.isArray(usersRes)) {
        usersList = usersRes;
      } else if (usersRes && Array.isArray(usersRes.data)) {
        usersList = usersRes.data;
      } else if (usersRes && Array.isArray(usersRes.users)) {
        usersList = usersRes.users;
      }
      this.storeUsers = usersList;

      // 2. Fetch existing cashiers
      const cashiersUrl = `${this.apiUrl}/api/cashiers/store/${storeId}`;
      const cashiersRes: any = await this.http.get(cashiersUrl).toPromise();
      let cashiersList = [];
      if (Array.isArray(cashiersRes)) {
        cashiersList = cashiersRes;
      } else if (cashiersRes && Array.isArray(cashiersRes.data)) {
        cashiersList = cashiersRes.data;
      }
      this.existingCashiers = cashiersList;

      // 3. Filter users who are not yet cashiers
      this.filteredUsers = this.storeUsers.filter(
        user => !this.existingCashiers.some(cashier => cashier.user_id === user.id)
      );

      // 4. Fetch store terminals
      const terminalsUrl = `${this.apiUrl}/api/pos/stores/${storeId}/terminals`;
      const termRes: any = await this.http.get(terminalsUrl).toPromise();
      this.terminals = termRes?.data || termRes || [];

      console.log('✅ Load success. Non-cashier users:', this.filteredUsers.length, 'POS Terminals:', this.terminals.length);
    } catch (err) {
      console.error('❌ Error loading store data:', err);
      this.toasty.error('Failed to load store users or terminals.');
    } finally {
      this.isLoadingUsers = false;
    }
  }

  isTerminalSelected(terminalId: number): boolean {
    return this.selectedTerminalIds.includes(terminalId);
  }

  toggleTerminalSelection(terminalId: number): void {
    if (this.selectedTerminalIds.includes(terminalId)) {
      this.selectedTerminalIds = this.selectedTerminalIds.filter(id => id !== terminalId);
    } else {
      this.selectedTerminalIds.push(terminalId);
    }
  }

  async onSubmit(): Promise<void> {
    if (!this.selectedStore) {
      this.toasty.error('Please select a store from the header.');
      return;
    }
    if (!this.selectedUserId) {
      this.toasty.error('Please select a user.');
      return;
    }
    if (!this.cashierCode.trim()) {
      this.toasty.error('Please enter a cashier code.');
      return;
    }

    this.isSubmitting = true;
    try {
      const payload = {
        store_id: this.selectedStore.id,
        user_id: Number(this.selectedUserId),
        cashier_code: this.cashierCode.trim(),
        drawer_limit: this.drawerLimit ? String(parseFloat(this.drawerLimit).toFixed(2)) : '0.00',
        discount_limit: this.discountLimit ? String(parseFloat(this.discountLimit).toFixed(2)) : '0.00',
        is_active: this.isActive,
        metadata: {
          assigned_terminal_ids: this.selectedTerminalIds
        }
      };

      const url = `${this.apiUrl}/api/cashiers`;
      await this.http.post(url, payload).toPromise();

      this.toasty.success('Cashier registered successfully.');
      this.goBack();
    } catch (error: any) {
      console.error('❌ Error creating cashier:', error);
      const msg = error.error?.message || error.message || 'Failed to create cashier.';
      this.toasty.error(msg);
    } finally {
      this.isSubmitting = false;
    }
  }

  goBack(): void {
    this.router.navigate(['/cashiers/list']);
  }
}
