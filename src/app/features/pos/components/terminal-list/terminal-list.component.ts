import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription, firstValueFrom } from 'rxjs';
import { StoreService, StoreData } from '../../../../core/services/store.service';
import { PosTerminalService, PosTerminal } from '../../../../core/services/pos-terminal.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { environment } from '../../../../../environments/environment';

export interface DynamicPaymentOption {
  id: string | number;
  name: string;
  icon?: string;
  enabled: boolean;
  selected?: boolean;
}

@Component({
  selector: 'app-terminal-list',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './terminal-list.component.html',
  styleUrl: './terminal-list.component.scss'
})
export class TerminalListComponent implements OnInit, OnDestroy {
  submenuId = 24;
  submenuName = 'Terminal List';
  submenuCode = 'terminal_list';

  // Stores state
  public stores: StoreData[] = [];
  public storeMap: Map<number, StoreData> = new Map();
  public selectedStoreId: number | 'all' = 'all';
  public selectedStore: StoreData | null = null;

  // Terminals state
  public terminals: PosTerminal[] = [];
  public filteredTerminals: PosTerminal[] = [];
  public isLoading: boolean = false;

  // Filters
  public searchKeyword: string = '';
  public statusFilter: string = 'all'; // all, active, inactive

  // Details & Delete Modal State
  public selectedTerminal: PosTerminal | null = null;
  public deletingTerminal: PosTerminal | null = null;
  public isDeleting: boolean = false;

  // Edit Terminal Modal State
  public editingTerminal: PosTerminal | null = null;
  public editStoreId: number = 1;
  public editTerminalCode: string = '';
  public editTerminalName: string = '';
  public editDeviceId: string = '';
  public editIsActive: boolean = true;
  public editPaymentOptions: DynamicPaymentOption[] = [];
  public isUpdating: boolean = false;

  // Assign Cashier Modal State
  public assigningTerminal: PosTerminal | null = null;
  public storeCashiers: any[] = [];
  public selectedCashierIds: number[] = [];
  public initialSelectedCashierIds: number[] = [];
  public isAssigning: boolean = false;
  public isLoadingCashiers: boolean = false;

  private storeSub: Subscription | null = null;

  constructor(
    private storeService: StoreService,
    private posTerminalService: PosTerminalService,
    private toastyService: ToastyService,
    private http: HttpClient,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.fetchStores();

    // Listen to global header store selector changes
    this.storeSub = this.storeService.storeData$.subscribe(store => {
      this.selectedStore = store;
      if (store && store.id) {
        this.selectedStoreId = store.id;
      } else {
        this.selectedStoreId = 'all';
      }
      this.loadTerminals();
    });
  }

  ngOnDestroy(): void {
    if (this.storeSub) {
      this.storeSub.unsubscribe();
    }
  }

  private fetchStores(): void {
    const baseUrl = environment.baseUrl;
    this.http.get<any>(`${baseUrl}/api/stores`).subscribe({
      next: (res) => {
        let storesList: StoreData[] = [];
        if (res && res.statusCode === 200 && Array.isArray(res.data)) {
          storesList = res.data;
        } else if (Array.isArray(res)) {
          storesList = res;
        } else if (res && Array.isArray(res.data)) {
          storesList = res.data;
        }

        this.stores = storesList;
        this.storeMap = new Map(storesList.map(s => [s.id, s]));

        const currentStore = this.storeService.getCurrentStore();
        if (currentStore && currentStore.id) {
          this.selectedStore = currentStore;
          this.selectedStoreId = currentStore.id;
        }
        this.loadTerminals();
      },
      error: (err) => {
        console.warn('⚠️ Error fetching stores:', err);
        this.loadTerminals();
      }
    });
  }

  async loadTerminals(): Promise<void> {
    this.isLoading = true;
    this.terminals = [];
    this.filteredTerminals = [];

    try {
      let data: PosTerminal[] = [];
      if (this.selectedStoreId !== 'all') {
        const storeId = Number(this.selectedStoreId);
        data = await this.posTerminalService.getTerminalsByStore(storeId);
      } else {
        data = await this.posTerminalService.getAllTerminals();
      }

      // Enrich terminal objects with real store details using store_id
      this.terminals = data.map(t => {
        const matchedStore = this.storeMap.get(t.store_id);
        return {
          ...t,
          store_name: matchedStore ? matchedStore.name : (this.selectedStore?.name || `Store #${t.store_id}`),
          store_code: matchedStore ? matchedStore.code : (this.selectedStore?.code || '')
        };
      });

      this.applyFilters();
    } catch (error) {
      console.error('Error loading terminals:', error);
      this.toastyService.error('Failed to load POS terminals');
    } finally {
      this.isLoading = false;
    }
  }

  applyFilters(): void {
    const keyword = this.searchKeyword.toLowerCase().trim();
    let result = [...this.terminals];

    // Status filter
    if (this.statusFilter === 'active') {
      result = result.filter(t => t.is_active);
    } else if (this.statusFilter === 'inactive') {
      result = result.filter(t => !t.is_active);
    }

    // Search keyword filter
    if (keyword) {
      result = result.filter(t => 
        (t.terminal_code && t.terminal_code.toLowerCase().includes(keyword)) ||
        (t.terminal_name && t.terminal_name.toLowerCase().includes(keyword)) ||
        (t.device_id && t.device_id.toLowerCase().includes(keyword)) ||
        (t.store_name && t.store_name.toLowerCase().includes(keyword)) ||
        (t.store_code && t.store_code.toLowerCase().includes(keyword))
      );
    }

    this.filteredTransactions = result;
  }

  set filteredTransactions(val: PosTerminal[]) {
    this.filteredTerminals = val;
  }

  // --- Computed Metrics ---

  get totalCount(): number {
    return this.filteredTerminals.length;
  }

  get activeCount(): number {
    return this.filteredTerminals.filter(t => t.is_active).length;
  }

  get inactiveCount(): number {
    return this.filteredTerminals.filter(t => !t.is_active).length;
  }

  // --- Actions ---

  addTerminal(): void {
    this.router.navigate(['../new'], { relativeTo: this.route }).catch(() => {
      this.router.navigate(['/pos/terminals/new']);
    });
  }

  viewDetails(terminal: PosTerminal): void {
    this.selectedTerminal = terminal;
  }

  closeDetails(): void {
    this.selectedTerminal = null;
  }

  // --- Edit Terminal ---

  editTerminal(terminal: PosTerminal, event?: Event): void {
    if (event) event.stopPropagation();

    this.editingTerminal = terminal;
    this.editStoreId = terminal.store_id || (this.selectedStore?.id || 1);
    this.editTerminalCode = terminal.terminal_code || '';
    this.editTerminalName = terminal.terminal_name || '';
    this.editDeviceId = terminal.device_id || '';
    this.editIsActive = terminal.is_active !== false;

    this.loadEditStorePaymentOptions();
  }

  onEditStoreChange(): void {
    this.loadEditStorePaymentOptions();
  }

  private loadEditStorePaymentOptions(): void {
    const selectedStoreObj = this.stores.find(s => Number(s.id) === Number(this.editStoreId));
    let rawStoreOptions: any[] = [];

    if (selectedStoreObj && selectedStoreObj.metadata) {
      let meta: any = selectedStoreObj.metadata;
      if (typeof meta === 'string') {
        try { meta = JSON.parse(meta); } catch (e) { meta = {}; }
      }
      if (meta && Array.isArray(meta.payment_options)) {
        rawStoreOptions = meta.payment_options;
      }
    }

    const enabledStoreOptions = rawStoreOptions.filter(o => o.enabled !== false);

    // Get existing payment options for this terminal
    let existingTerminalPayments: any[] = [];
    if (this.editingTerminal) {
      let termMeta: any = {};
      if (typeof this.editingTerminal.metadata === 'string') {
        try { termMeta = JSON.parse(this.editingTerminal.metadata); } catch (e) {}
      } else if (this.editingTerminal.metadata) {
        termMeta = this.editingTerminal.metadata;
      }
      existingTerminalPayments = (this.editingTerminal as any).payment_options || termMeta.payment_options || [];
    }

    const existingIds = new Set(existingTerminalPayments.map((p: any) => String(p.id)));

    if (enabledStoreOptions.length > 0) {
      this.editPaymentOptions = enabledStoreOptions.map(opt => ({
        id: opt.id,
        name: opt.name || opt.id,
        icon: opt.icon || 'fa-credit-card',
        enabled: true,
        selected: existingTerminalPayments.length > 0 ? existingIds.has(String(opt.id)) : true
      }));
    } else {
      this.editPaymentOptions = [];
    }
  }

  closeEditModal(): void {
    this.editingTerminal = null;
    this.isUpdating = false;
  }

  async saveTerminalUpdate(): Promise<void> {
    if (!this.editingTerminal) return;

    if (!this.editTerminalCode.trim()) {
      this.toastyService.warning('Please enter terminal code');
      return;
    }
    if (!this.editTerminalName.trim()) {
      this.toastyService.warning('Please enter terminal name');
      return;
    }
    if (!this.editDeviceId.trim()) {
      this.toastyService.warning('Please enter device ID');
      return;
    }

    this.isUpdating = true;

    try {
      const selectedPayments = this.editPaymentOptions
        .filter(opt => opt.selected)
        .map(opt => ({
          id: opt.id,
          name: opt.name,
          icon: opt.icon || 'fa-credit-card',
          enabled: true
        }));

      const payload: any = {
        store_id: Number(this.editStoreId),
        terminal_code: this.editTerminalCode.trim(),
        terminal_name: this.editTerminalName.trim(),
        device_id: this.editDeviceId.trim(),
        is_active: this.editIsActive,
        payment_options: selectedPayments,
        metadata: {
          payment_options: selectedPayments
        }
      };

      console.log('🔵 Updating POS terminal:', this.editingTerminal.id, 'Payload:', payload);
      await this.posTerminalService.updateTerminal(this.editingTerminal.id, payload);
      this.toastyService.success(`Terminal ${this.editTerminalCode} updated successfully!`);
      this.closeEditModal();
      this.loadTerminals();
    } catch (error) {
      console.error('Error updating terminal:', error);
      this.toastyService.error('Failed to update POS terminal');
    } finally {
      this.isUpdating = false;
    }
  }

  async toggleStatus(terminal: PosTerminal, event?: Event): Promise<void> {
    if (event) event.stopPropagation();

    const newStatus = !terminal.is_active;
    try {
      await this.posTerminalService.updateTerminal(terminal.id, { is_active: newStatus });
      terminal.is_active = newStatus;
      this.toastyService.success(`Terminal ${terminal.terminal_code} is now ${newStatus ? 'Active' : 'Inactive'}`);
      this.applyFilters();
    } catch (e) {
      this.toastyService.error('Failed to update terminal status');
    }
  }

  confirmDelete(terminal: PosTerminal, event?: Event): void {
    if (event) event.stopPropagation();
    this.deletingTerminal = terminal;
  }

  closeDeleteModal(): void {
    this.deletingTerminal = null;
    this.isDeleting = false;
  }

  async executeDelete(): Promise<void> {
    if (!this.deletingTerminal) return;

    this.isDeleting = true;
    try {
      await this.posTerminalService.deleteTerminal(this.deletingTerminal.id);
      this.terminals = this.terminals.filter(t => t.id !== this.deletingTerminal?.id);
      this.applyFilters();
      this.toastyService.success(`Terminal ${this.deletingTerminal.terminal_code} deleted successfully`);
      this.closeDeleteModal();
    } catch (e) {
      this.toastyService.error('Failed to delete terminal');
    } finally {
      this.isDeleting = false;
    }
  }

  formatDate(dateStr?: string): string {
    if (!dateStr) return '-';
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }

  // --- Assign Cashiers ---

  async openAssignCashiers(terminal: PosTerminal, event?: Event): Promise<void> {
    if (event) event.stopPropagation();
    this.assigningTerminal = terminal;
    this.selectedCashierIds = [];
    
    // Parse metadata to get existing assigned cashiers if stored there
    if (terminal.metadata) {
       let meta: any = terminal.metadata;
       if (typeof meta === 'string') {
         try { meta = JSON.parse(meta); } catch(e){}
       }
       if (meta && Array.isArray(meta.cashier_ids)) {
         this.selectedCashierIds = [...meta.cashier_ids];
       } else if (meta && Array.isArray(meta.assigned_cashier_ids)) {
         this.selectedCashierIds = [...meta.assigned_cashier_ids];
       }
    }
    this.initialSelectedCashierIds = [...this.selectedCashierIds];

    this.isLoadingCashiers = true;
    try {
      const url = `${environment.baseUrl}/api/cashiers/store/${terminal.store_id}`;
      const response: any = await firstValueFrom(this.http.get(url));
      let data: any[] = [];
      if (Array.isArray(response)) data = response;
      else if (response && response.data && Array.isArray(response.data)) data = response.data;
      
      this.storeCashiers = data;
    } catch (e) {
      this.toastyService.error('Failed to load cashiers for store.');
      this.storeCashiers = [];
    } finally {
      this.isLoadingCashiers = false;
    }
  }

  closeAssignCashiersModal(): void {
    this.assigningTerminal = null;
  }

  navigateToCreateCashier(): void {
    this.closeAssignCashiersModal();
    this.router.navigate(['/cashiers/new']);
  }

  toggleCashierSelection(cashierId: number): void {
    const idx = this.selectedCashierIds.indexOf(cashierId);
    if (idx > -1) {
      this.selectedCashierIds.splice(idx, 1);
    } else {
      this.selectedCashierIds.push(cashierId);
    }
  }

  async saveAssignedCashiers(): Promise<void> {
    if (!this.assigningTerminal) return;
    this.isAssigning = true;
    try {
      const terminalId = this.assigningTerminal.id;
      
      const toUnassign = this.initialSelectedCashierIds.filter(id => !this.selectedCashierIds.includes(id));

      if (this.selectedCashierIds.length > 0) {
        await this.posTerminalService.assignCashiers(terminalId, this.selectedCashierIds);
      }

      for (const unassignId of toUnassign) {
        await this.posTerminalService.unassignCashier(terminalId, unassignId);
      }

      this.toastyService.success('Cashier assignments updated successfully.');
      this.closeAssignCashiersModal();
      this.loadTerminals(); // Reload to refresh metadata
    } catch (e) {
      console.error('Error updating cashier assignments:', e);
      this.toastyService.error('Failed to update cashier assignments.');
    } finally {
      this.isAssigning = false;
    }
  }
}
