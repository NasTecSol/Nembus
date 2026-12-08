import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { ToastrService } from 'ngx-toastr';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { RestaurantApiService, RestaurantOrder, RestaurantOrderItem, RestaurantTable, ApiEntityId } from '../../../../../core/services/restaurant-api.service';
import { coerceEntityId, toApiPathId } from '../../../../../core/utils/api-ids';
import { Subscription } from 'rxjs';
import { StoreService } from '../../../../../core/services/store.service';
import { SetTable, SetOrderType, SetRestaurantOrderId, LoadRestaurantOrder } from '../../../../../core/store/restaurant/restaurant-order.actions';
import { RestaurantCartItem } from '../../../../../core/store/restaurant/restaurant-order.model';
import { CustomerService } from '../../../../../core/services/customer.service';
import { CustomerInfo } from '../../../../../core/store/cart/cart.model';

@Component({
  selector: 'app-table-selection',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './table-selection.component.html'
})
export class TableSelectionComponent implements OnInit, OnDestroy {
  public tables: RestaurantTable[] = [];
  public sections: { name: string; count: number }[] = [];
  public selectedSection: string = 'All';
  public isLoading: boolean = true;
  public storeId: number = 0;
  private storeSub?: Subscription;

  constructor(
    private restaurantApi: RestaurantApiService,
    private storeService: StoreService,
    private router: Router,
    private store: Store,
    private toastr: ToastrService,
    public translate: TranslateService,
    private customerService: CustomerService
  ) {}

  ngOnInit(): void {
    this.storeSub = this.storeService.storeData$.subscribe((storeData) => {
      if (storeData && storeData.id) {
        this.storeId = storeData.id;
      }
      this.loadTables();
    });
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
  }

  loadTables(): void {
    if (!this.storeId) {
      this.isLoading = false;
      this.toastr.error('Store is not available. Please reload the page.');
      return;
    }

    this.isLoading = true;
    this.restaurantApi.getStoreTables(this.storeId).subscribe({
      next: (tables: RestaurantTable[]) => {
        this.tables = tables;
        this.recomputeSections();
        this.isLoading = false;

        // Occupancy is a separate, optional lookup. A KDS failure must never
        // block the floor plan from rendering.
        this.loadTableOccupancy();
      },
      error: (err: any) => {
        console.error('Failed to load tables:', err);
        this.tables = [];
        this.sections = [];
        this.isLoading = false;
        this.toastr.error('Could not load tables. Please try again.');
      }
    });
  }

  private loadTableOccupancy(): void {
    this.restaurantApi
      .getStoreOrders(this.storeId)
      .subscribe({
        next: (orders) => {
          const activeStatuses = new Set(['draft', 'pending', 'confirmed', 'preparing', 'ready', 'served', 'waiting_payment']);
          const activeOrders = orders.filter(order => {
            const status = String(order.status || '').toLowerCase();
            const paymentStatus = String(order.payment_status || '').toLowerCase();
            const isPaid = paymentStatus === 'paid' || status === 'paid' || !!order.paid_at;
            const isCancelled = ['cancelled', 'canceled', 'voided', 'closed'].includes(status);
            const serviceCompleted = status === 'served' && isPaid;
            return activeStatuses.has(status) && !serviceCompleted && !isCancelled;
          });

          console.log('[Restaurant diagnostics] occupancy orders selected by status', {
            storeId: this.storeId,
            activeStatuses: Array.from(activeStatuses),
            activeOrders
          });
          const activeByTable = new Map<number, any>();
          for (const order of activeOrders) {
            const tableId = Number(order.table_id);
            if (Number.isInteger(tableId) && tableId > 0 && !activeByTable.has(tableId)) {
              activeByTable.set(tableId, order);
            }
          }

          this.tables = this.tables.map((table: RestaurantTable) => {
            const activeOrder = activeByTable.get(Number(table.id));
            const activeOrderId = coerceEntityId(activeOrder?.id, null);
            if (activeOrder && activeOrderId !== null) {
              return {
                ...table,
                status: 'occupied',
                current_order_id: activeOrderId,
                current_order_snapshot: activeOrder
              };
            }
            if (table.status === 'occupied' || table.status === 'waiting_payment') {
              return {
                ...table,
                status: 'available',
                current_order_id: undefined,
                current_order_snapshot: undefined
              };
            }
            return table;
          });

          console.log('[Restaurant diagnostics] floor plan occupancy mapping', this.tables.map(table => ({
            tableId: table.id,
            tableName: table.table_name || table.table_number,
            status: table.status,
            currentOrderId: table.current_order_id
          })));

          this.recomputeSections();
        },
        error: (err: any) => {
          // The KDS endpoint is currently returning 500 from the server.
          // Keep the tables visible and tell the cashier occupancy is stale.
          console.error('Could not load table occupancy:', err);
          this.toastr.warning('Tables loaded, but live occupancy could not be fetched.');
        }
      });
  }

  private recomputeSections(): void {
    const counts: Record<string, number> = {};
    this.tables.forEach((table: RestaurantTable) => {
      const section = table.section || 'Main Floor';
      counts[section] = (counts[section] || 0) + 1;
    });

    this.sections = [
      { name: 'All', count: this.tables.length },
      ...Object.keys(counts).map(section => ({ name: section, count: counts[section] }))
    ];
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
    console.log('[Restaurant diagnostics] table selected', table);
    this.store.dispatch(new SetTable(table.id, table.table_name || table.table_number));

    if (table.status === 'occupied' && table.current_order_id) {
      this.loadExistingOrder(table.current_order_id, table, table.current_order_snapshot);
      return;
    }

    this.store.dispatch(new SetRestaurantOrderId(null, null));
    this.router.navigate(['/dashboard/restaurant-menu']);
  }

  onSelectTakeaway(): void {
    this.store.dispatch(new SetTable(null, null));
    this.store.dispatch(new SetOrderType('takeaway'));
    this.store.dispatch(new SetRestaurantOrderId(null, null));
    this.router.navigate(['/dashboard/restaurant-menu'], { queryParams: { type: 'takeaway' } });
  }

  private loadExistingOrder(orderId: ApiEntityId, table: RestaurantTable, orderSummary?: RestaurantOrder): void {
    console.log('[Restaurant diagnostics] loading selected table order', { orderId, table, orderSummary });
    this.isLoading = true;
    this.restaurantApi.getOrder(orderId).subscribe({
      next: async (result) => {
        this.isLoading = false;

        if (!result?.order) {
          this.toastr.error(`Could not load the open order for ${table.table_name || table.table_number}.`);
          return;
        }

        const order = result.order;
        const rawItems: RestaurantOrderItem[] = result.items?.length ? result.items : orderSummary?.items || [];
        const items = rawItems.map(item => this.mapOrderItem(item));
        console.log('[Restaurant diagnostics] mapped table order items', {
          orderId,
          rawItems: result.items,
          summaryItems: orderSummary?.items,
          mappedItems: items,
          mappedItemCount: items.length
        });
        const subTotal = Number(order.subtotal) || 0;
        const discountAmount = Number(order.discount_amount) || 0;
        const discountPercentage = subTotal > 0 ? (discountAmount / subTotal) * 100 : 0;
        const orderCustomer = (order as any).customer
          ?? (order as any).customer_info
          ?? (order as any).customer_details;
        const customerId = String(
          order.customer_id
            ?? (typeof orderCustomer === 'object' ? orderCustomer?.id : orderCustomer)
            ?? ''
        ).trim();
        let customer: CustomerInfo | undefined;

        if (customerId || orderCustomer?.name || (order as any).customer_name) {
          let matchedCustomer: CustomerInfo | undefined;
          if (customerId) {
            try {
              const customers = await this.customerService.getAllCustomers();
              matchedCustomer = customers.find(item => String(item.id) === customerId);
            } catch (error) {
              console.warn('Could not resolve the resumed order customer; keeping the order customer reference.', error);
            }
          }

          customer = {
            id: customerId || String(orderCustomer?.id ?? ''),
            name: orderCustomer?.name || (order as any).customer_name || matchedCustomer?.name || 'Customer',
            mobileNo: orderCustomer?.mobileNo || orderCustomer?.phone || (order as any).customer_phone || matchedCustomer?.mobileNo || '',
            avatar: orderCustomer?.avatar || matchedCustomer?.avatar || '',
            taxNumber: orderCustomer?.taxNumber || orderCustomer?.tax_number || matchedCustomer?.taxNumber || '',
            email: orderCustomer?.email || (order as any).customer_email || matchedCustomer?.email || ''
          };
        }

        // Load the real server order; never synthesize an order number or lines.
        this.store.dispatch(new LoadRestaurantOrder({
          orderId: order.id != null ? toApiPathId(order.id) : toApiPathId(orderId),
          orderNumber: order.order_number || null,
          orderType: order.table_id ? 'dine-in' : 'takeaway',
          tableId: table.id,
          tableName: table.table_name || table.table_number,
          items,
          subTotal,
          taxAmount: Number(order.tax_amount) || 0,
          totalAmount: Number(order.total_amount) || 0,
          totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
          discountPercentage: Number(discountPercentage.toFixed(2)),
          status: order.status || 'confirmed',
          paymentStatus: order.payment_status || '',
          paidAt: order.paid_at || null,
          kitchenSentAt: this.parseSnapshot(order.metadata)?.kitchen_sent_at
            || (String(order.status || '').toLowerCase() !== 'draft' ? order.ordered_at : null)
            || null,
          orderedAt: order.ordered_at || null,
          metadata: this.parseSnapshot(order.metadata) || {},
          customer
        }));

        this.router.navigate(['/dashboard/restaurant-menu']);
      },
      error: (err: any) => {
        this.isLoading = false;
        console.error('Failed to load restaurant order:', err);
        this.toastr.error(err?.error?.message || 'Failed to load the order for this table.');
      }
    });
  }

  private mapOrderItem(item: RestaurantOrderItem): RestaurantCartItem {
    const snapshot = this.parseSnapshot(item.modifiers_snapshot);

    const selectedModifiers = Array.isArray(snapshot) ? snapshot : (snapshot?.modifiers || []);
    const selectedComboComponents = Array.isArray(snapshot) ? [] : (snapshot?.combo_components || []);
    const quantity = Number(item.quantity) || 0;
    const unitPrice = Number(item.unit_price) || 0;

    return {
      id: `server-${item.id ?? `${item.menu_item_id}-${item.line_number ?? 0}`}`,
      menuItemId: item.menu_item_id,
      itemType: snapshot?.item_type || (selectedComboComponents.length ? 'combo' : (item as any).item_type || 'standard'),
      productId: Number.isInteger(Number(item.product_id)) && Number(item.product_id) > 0
        ? Number(item.product_id)
        : undefined,
      name: item.menu_item_name || `Menu item #${item.menu_item_id}`,
      basePrice: Number(snapshot?.base_price) >= 0
        ? Number(snapshot.base_price)
        : Math.max(0, unitPrice - selectedModifiers.reduce((sum: number, modifier: any) => sum + (Number(modifier.priceAdjustment) || 0), 0)
          - selectedComboComponents.reduce((sum: number, component: any) => sum + (Number(component.priceAdjustment) || 0), 0)),
      preparationTimeMin: Number(snapshot?.preparation_time_min) > 0
        ? Number(snapshot.preparation_time_min)
        : undefined,
      quantity,
      unitPrice,
      subtotal: Number(item.subtotal) || unitPrice * quantity,
      selectedModifiers,
      selectedComboComponents,
      notes: item.notes || '',
      status: item.status,
      backendLineId: item.id != null ? toApiPathId(item.id) : undefined
    };
  }

  /**
   * JSONB comes back as a JSON object/array from a correct API, but Go's
   * default `[]byte` JSON encoding is base64. Accept both so a resumed order
   * still displays the real modifiers the server stored.
   */
  private parseSnapshot(raw: RestaurantOrderItem['modifiers_snapshot']): any {
    if (raw === null || raw === undefined) return [];

    if (typeof raw !== 'string') return raw;

    try {
      return JSON.parse(raw);
    } catch {
      try {
        const bytes = Uint8Array.from(atob(raw), char => char.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        return [];
      }
    }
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
