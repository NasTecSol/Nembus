import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { RestaurantApiService, RestaurantTable } from '../../../../../core/services/restaurant-api.service';
import { StoreService } from '../../../../../core/services/store.service';
import { SetTable, SetOrderType, SetRestaurantOrderId } from '../../../../../core/store/restaurant/restaurant-order.actions';
import { SetCartTable, SetCartOrderType } from '../../../../../core/store/cart/cart.actions';

@Component({
  selector: 'app-table-selection',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './table-selection.component.html'
})
export class TableSelectionComponent implements OnInit {
  public tables: RestaurantTable[] = [];
  public sections: { name: string; count: number }[] = [];
  public selectedSection: string = 'All';
  public isLoading: boolean = true;
  public storeId: number = 1;

  constructor(
    private restaurantApi: RestaurantApiService,
    private storeService: StoreService,
    private router: Router,
    private store: Store,
    public translate: TranslateService
  ) {}

  ngOnInit(): void {
    const storeData = this.storeService.getStoreData();
    if (storeData && storeData.id) {
      this.storeId = storeData.id;
    }
    this.loadTables();
  }

  loadTables(): void {
    this.isLoading = true;
    this.restaurantApi.getStoreTables(this.storeId).subscribe({
      next: (data: RestaurantTable[]) => {
        this.tables = data;
        
        // Compute section counts
        const counts: Record<string, number> = {};
        data.forEach((t: RestaurantTable) => {
          const sec = t.section || 'Main Floor';
          counts[sec] = (counts[sec] || 0) + 1;
        });

        this.sections = [
          { name: 'All', count: data.length },
          ...Object.keys(counts).map(sec => ({ name: sec, count: counts[sec] }))
        ];

        this.isLoading = false;
      },
      error: (err: any) => {
        console.error('Failed to load tables:', err);
        this.isLoading = false;
      }
    });
  }

  get availableCount(): number {
    return this.tables.filter(t => !t.status || t.status === 'available').length;
  }

  get occupiedCount(): number {
    return this.tables.filter(t => t.status === 'occupied').length;
  }

  get reservedCount(): number {
    return this.tables.filter(t => t.status === 'reserved').length;
  }

  get filteredTables(): RestaurantTable[] {
    if (this.selectedSection === 'All') {
      return this.tables;
    }
    return this.tables.filter(t => (t.section || 'Main Floor') === this.selectedSection);
  }

  selectSection(secName: string): void {
    this.selectedSection = secName;
  }

  onSelectTable(table: RestaurantTable): void {
    this.store.dispatch(new SetTable(table.id, table.table_number));
    this.store.dispatch(new SetCartTable(table.id, table.table_number));
    
    if (table.status === 'occupied' && table.current_order_id) {
      this.store.dispatch(new SetRestaurantOrderId(table.current_order_id, `RO-${table.current_order_id}`));
    } else {
      this.store.dispatch(new SetRestaurantOrderId(null, null));
    }

    this.router.navigate(['/dashboard/restaurant-menu']);
  }

  onSelectTakeaway(): void {
    this.store.dispatch(new SetTable(null, null));
    this.store.dispatch(new SetCartTable(null, null));
    this.store.dispatch(new SetOrderType('takeaway'));
    this.store.dispatch(new SetCartOrderType('takeaway'));
    this.store.dispatch(new SetRestaurantOrderId(null, null));
    this.router.navigate(['/dashboard/restaurant-menu'], { queryParams: { type: 'takeaway' } });
  }

  getStatusBadgeClass(status?: string): string {
    switch (status) {
      case 'occupied':
        return 'bg-rose-50 text-rose-700 border-rose-200';
      case 'reserved':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      default:
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
  }

  getStatusDotClass(status?: string): string {
    switch (status) {
      case 'occupied':
        return 'bg-rose-500';
      case 'reserved':
        return 'bg-amber-500';
      default:
        return 'bg-emerald-500 animate-pulse';
    }
  }

  getTableCardBorderClass(status?: string): string {
    switch (status) {
      case 'occupied':
        return 'border-rose-200 bg-rose-50/30 hover:border-rose-400 hover:shadow-md';
      case 'reserved':
        return 'border-amber-200 bg-amber-50/30 hover:border-amber-400 hover:shadow-md';
      default:
        return 'border-gray-200 bg-white hover:border-primary hover:shadow-lg hover:-translate-y-1';
    }
  }

  getSectionLabel(secName: string): string {
    if (secName === 'All') return this.translate.instant('POS.RESTAURANT.SECTION_ALL') || 'All';
    const key = `POS.RESTAURANT.SECTION_${secName.toUpperCase().replace(/\s+/g, '_')}`;
    const translated = this.translate.instant(key);
    return translated !== key ? translated : secName;
  }

  getTableStatusLabel(status?: string): string {
    const s = (status || 'available').toUpperCase();
    const key = `POS.RESTAURANT.STATUS_${s}`;
    const translated = this.translate.instant(key);
    return translated !== key ? translated : (status || 'Available');
  }
}
