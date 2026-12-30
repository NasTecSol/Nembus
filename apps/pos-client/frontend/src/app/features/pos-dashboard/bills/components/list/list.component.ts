import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { BillSidebarComponent } from '../bill-sidebar/bill-sidebar.component';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { PosTransactionService, PosTransaction, PosTransactionLine } from '../../../../../core/services/pos-transaction.service';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';
import { StoreService } from '../../../../../core/services/store.service';
import { MenuItem, RestaurantApiService, RestaurantOrder } from '../../../../../core/services/restaurant-api.service';

import { parseUtcDate } from '../../../../../core/utils/date-time.utils';

@Component({
    selector: 'app-bills-list',
    imports: [CommonModule, FormsModule, BillSidebarComponent, TranslateModule],
    templateUrl: './list.component.html',
})
export class BillsListComponent implements OnInit {
    public showBillItem: boolean = false;
    public selectedBill: PosTransaction | null = null;
    public transactions: PosTransaction[] = [];
    public isLoading: boolean = false;
    public errorMessage: string = '';
    public errorDetail: string = '';
    public errorStatus: number | null = null;
    public currentPage: number = 1;
    public readonly pageSize: number = 50;
    public totalTransactions: number | null = null;
    public hasNextPage: boolean = false;
    private restaurantMenuCache: MenuItem[] = [];

    constructor(
        private posTransactionService: PosTransactionService,
        private cashierSessionService: CashierSessionService,
        private storeService: StoreService,
        private restaurantApi: RestaurantApiService,
        private translate: TranslateService
    ) {}

    ngOnInit(): void {
        this.loadTransactions();
    }

    async loadTransactions(page: number = this.currentPage): Promise<void> {
        if (this.isLoading) return;
        this.currentPage = Math.max(1, page);
        this.isLoading = true;
        this.errorMessage = '';
        this.errorDetail = '';
        this.errorStatus = null;
        try {
            if (this.storeService.isRestaurantMode()) {
                await this.loadRestaurantOrders();
                return;
            }

            const cashierId = this.cashierSessionService.getCashierId();
            if (!cashierId) {
                this.errorMessage = this.translate.instant('POS.BILLS.NO_CASHIER_ERROR');
                return;
            }
            const result = await this.posTransactionService.getTransactionsByCashierSessionPage(
                cashierId,
                this.currentPage,
                this.pageSize
            );
            const data = result.transactions || [];
            this.transactions = data.map(t => ({
                ...t,
                lines: t.lines || []
            }));
            this.totalTransactions = result.total ?? null;
            this.hasNextPage = result.hasNext ?? (this.totalTransactions !== null
                ? this.currentPage * this.pageSize < this.totalTransactions
                : this.transactions.length === this.pageSize);

            this.syncSelectionAfterLoad();
        } catch (err: any) {
            console.error('❌ Failed to load transactions:', err);
            this.errorStatus = typeof err?.status === 'number' && err.status > 0 ? err.status : null;
            this.errorMessage = this.getLoadErrorMessage(err);
            this.errorDetail = this.getBackendErrorDetail(err);
        } finally {
            this.isLoading = false;
        }
    }

    private getLoadErrorMessage(error: any): string {
        const status = error?.status;
        if (status === 0 || error?.name === 'TimeoutError') {
            return this.translate.instant('POS.BILLS.NETWORK_ERROR');
        }
        if (status === 408 || status === 504) {
            return this.translate.instant('POS.BILLS.TIMEOUT_ERROR');
        }
        if (status === 401) {
            return this.translate.instant('POS.BILLS.AUTH_ERROR');
        }
        if (status === 403) {
            return this.translate.instant('POS.BILLS.FORBIDDEN_ERROR');
        }
        if (status >= 500) {
            return this.translate.instant('POS.BILLS.SERVER_ERROR');
        }
        if (error?.status === 200 && error?.error) {
            return this.translate.instant('POS.BILLS.INVALID_RESPONSE_ERROR');
        }
        if (status >= 400) {
            return this.translate.instant('POS.BILLS.REQUEST_ERROR', { status });
        }
        return this.translate.instant('POS.BILLS.LOAD_ERROR');
    }

    private getBackendErrorDetail(error: any): string {
        const body = error instanceof HttpErrorResponse ? error.error : error?.error;
        if (typeof body === 'string') return body.slice(0, 300);
        const detail = body?.message ?? body?.error ?? body?.detail ?? body?.details;
        if (typeof detail === 'string') return detail.slice(0, 300);
        if (Array.isArray(detail)) return detail.map(item => String(item)).join(', ').slice(0, 300);
        if (typeof error?.message === 'string' && !(error instanceof HttpErrorResponse)) {
            return error.message.slice(0, 300);
        }
        return '';
    }

    goToPreviousPage(): void {
        if (!this.isLoading && this.currentPage > 1) {
            void this.loadTransactions(this.currentPage - 1);
        }
    }

    goToNextPage(): void {
        if (!this.isLoading && this.hasNextPage) {
            void this.loadTransactions(this.currentPage + 1);
        }
    }

    get firstVisibleTransaction(): number {
        return this.transactions.length ? (this.currentPage - 1) * this.pageSize + 1 : 0;
    }

    get lastVisibleTransaction(): number {
        return (this.currentPage - 1) * this.pageSize + this.transactions.length;
    }

    selectBill(transaction: PosTransaction): void {
        this.showBillItem = true;
        this.selectedBill = transaction;
    }

    getDisplayItemCount(transaction: PosTransaction): number {
        const comboItemIds = new Set<string>();
        let standaloneLines = 0;
        for (const line of transaction.lines || []) {
            const metadata = line.metadata || {};
            const comboItemId = metadata.item_type === 'combo' ? metadata.restaurant_order_item_id : null;
            if (comboItemId) comboItemIds.add(String(comboItemId));
            else standaloneLines++;
        }
        return standaloneLines + comboItemIds.size;
    }

    formatAmount(amount: any): string {
        const num = parseFloat(amount ?? 0) || 0;
        const isAr = this.translate.currentLang === 'ar';
        const currency = isAr ? 'ر.س' : 'SAR';
        return `${num.toFixed(2)} ${currency}`;
    }

    formatDate(dateStr: string): string {
        if (!dateStr) return '';
        const d = parseUtcDate(dateStr);
        if (!d) return dateStr || 'N/A';
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    getStatusClass(status: string): string {
        switch (status?.toLowerCase()) {
            case 'completed': return 'status-completed';
            case 'voided': return 'status-voided';
            case 'pending': return 'status-pending';
            case 'refunded': return 'status-refunded';
            case 'partially_refunded': return 'status-partially-refunded';
            default: return '';
        }
    }

    getEffectiveStatus(txn: PosTransaction): string {
        const rawStatus = (txn.status || 'completed').toLowerCase();
        if (rawStatus === 'voided') return 'voided';
        const refunded = this.getTotalRefunded(txn);
        const total = parseFloat((txn.total_amount as any) || 0);
        if (refunded > 0) {
            if (total > 0 && (refunded >= total || Math.abs(refunded - total) < 0.05)) {
                return 'refunded';
            }
            return 'partially_refunded';
        }
        return rawStatus;
    }

    onBillUpdated(updatedTxn: PosTransaction): void {
        const index = this.transactions.findIndex(t => t.id === updatedTxn.id);
        if (index > -1) {
            this.transactions[index] = { ...updatedTxn };
            this.transactions = [...this.transactions];
        }
        this.selectedBill = { ...updatedTxn };
    }

    getTotalRefunded(txn: PosTransaction): number {
        let fromLines = 0;
        if (txn.lines && txn.lines.length > 0) {
            const txnSub = parseFloat((txn.subtotal as any) || 0);
            const txnTax = parseFloat((txn.tax_amount as any) || 0);
            const taxRate = txnSub > 0 ? (txnTax / txnSub) : 0.15;
            fromLines = txn.lines.reduce((sum, l) => {
                const ret = typeof l.returned_quantity === 'number'
                    ? l.returned_quantity
                    : parseFloat((l.returned_quantity as any) || 0);
                const unitPrice = parseFloat((l.unit_price as any) || 0);
                return sum + (ret * (unitPrice + (unitPrice * taxRate)));
            }, 0);
        }
        let fromStorage = 0;
        try {
            const raw = localStorage.getItem(`txn_returns_${txn.id}`);
            if (raw) {
                const records = JSON.parse(raw);
                fromStorage = records.reduce((sum: number, r: any) => sum + (r.totalRefund || 0), 0);
            }
        } catch {
            fromStorage = 0;
        }
        return Number((Math.max(fromLines, fromStorage)).toFixed(2));
    }

    getNetTotal(txn: PosTransaction): number {
        const total = parseFloat((txn.total_amount as any) || 0);
        const refunded = this.getTotalRefunded(txn);
        return Math.max(0, Number((total - refunded).toFixed(2)));
    }

    private async loadRestaurantOrders(): Promise<void> {
        const storeId = this.storeService.getCurrentStore()?.id || Number(localStorage.getItem('store_id') || 0);
        if (!Number.isInteger(storeId) || storeId <= 0) {
            this.errorMessage = this.translate.instant('POS.BILLS.LOAD_ERROR');
            return;
        }

        const [orders, menuItems] = await Promise.all([
            firstValueFrom(this.restaurantApi.getStoreOrders(storeId, true)),
            this.restaurantMenuCache.length > 0
                ? Promise.resolve(this.restaurantMenuCache)
                : firstValueFrom(this.restaurantApi.getStoreMenu(storeId).pipe(catchError(() => of([]))))
        ]);

        if (menuItems.length > 0) {
            this.restaurantMenuCache = menuItems;
        }

        const sortedOrders = [...(orders || [])].sort((a, b) => {
            const timeA = parseUtcDate(a.ordered_at || a.created_at || '')?.getTime() || 0;
            const timeB = parseUtcDate(b.ordered_at || b.created_at || '')?.getTime() || 0;
            return timeB - timeA;
        });

        const mapped = sortedOrders.map(order => this.mapRestaurantOrderToTransaction(order, storeId, this.restaurantMenuCache));
        this.totalTransactions = mapped.length;
        const start = (this.currentPage - 1) * this.pageSize;
        this.transactions = mapped.slice(start, start + this.pageSize);
        this.hasNextPage = this.currentPage * this.pageSize < mapped.length;

        this.syncSelectionAfterLoad();
    }

    private syncSelectionAfterLoad(): void {
        const selectedOnPage = this.transactions.find(t => t.id === this.selectedBill?.id);
        if (selectedOnPage) {
            this.selectedBill = selectedOnPage;
        } else if (this.transactions.length > 0) {
            this.selectBill(this.transactions[0]);
        } else {
            this.selectedBill = null;
            this.showBillItem = false;
        }
    }

    private mapRestaurantOrderToTransaction(order: RestaurantOrder, fallbackStoreId: number, menuItems: MenuItem[]): PosTransaction {
        const rawItems: any[] = Array.isArray(order.items)
            ? order.items
            : Array.isArray((order as any).order_items)
                ? (order as any).order_items
                : [];
        const orderId = order.id ?? order.order_number;

        const lines: PosTransactionLine[] = rawItems.map((item: any, index: number) => {
            const menuItem = menuItems.find(m => m.id === item.menu_item_id);
            const baseName = item.menu_item_name || item.item_name || item.name || menuItem?.name || `Item #${item.menu_item_id}`;
            const mods = this.extractModifierNames(item.modifiers_snapshot || item.modifiers || item.selected_modifiers);
            const missingMods = mods.filter(m => !baseName.toLowerCase().includes(m.toLowerCase()));
            const displayName = missingMods.length > 0 ? `${baseName} (${missingMods.join(', ')})` : baseName;

            const quantity = Number(item.quantity) || 1;
            const unitPrice = Number(item.unit_price) || 0;
            const modifiersTotal = Number(item.modifiers_total) || 0;
            const subtotal = item.subtotal != null ? Number(item.subtotal) : (unitPrice * quantity + modifiersTotal);
            const discountAmount = Number(item.discount_amount) || 0;
            const taxAmount = Number(item.tax_amount) || 0;
            const lineTotal = item.line_total != null ? Number(item.line_total) : (subtotal - discountAmount + taxAmount);

            return {
                id: item.id ?? index + 1,
                line_id: item.id ?? index + 1,
                transaction_id: orderId,
                product_id: Number(item.product_id ?? item.menu_item_id ?? 0),
                product_name: displayName,
                product_sku: menuItem?.product_sku || '',
                product_variant_id: null,
                quantity,
                returned_quantity: 0,
                unit_price: unitPrice,
                subtotal,
                discount_amount: discountAmount,
                tax_amount: taxAmount,
                line_total: lineTotal,
                scanned_barcode: null,
                batch_number: null,
                serial_number: null,
                uom_id: null,
                line_number: item.line_number ?? index + 1,
                cost_price: 0,
                metadata: {
                    menu_item_id: item.menu_item_id,
                    modifiers_snapshot: item.modifiers_snapshot,
                    notes: item.notes
                }
            };
        });

        const totalAmount = Number(order.total_amount) || 0;
        return {
            id: orderId,
            store_id: order.store_id ?? fallbackStoreId,
            cashier_id: order.cashier_id ?? 0,
            cashier_session_id: order.cashier_session_id ?? 0,
            customer_id: order.customer_id ?? null,
            customer_name: order.customer_name ?? undefined,
            customer_phone: order.customer_phone ?? undefined,
            pos_terminal_id: order.pos_terminal_id ?? 1,
            transaction_number: order.order_number || `RORD-${order.id}`,
            transaction_date: order.ordered_at || order.created_at || '',
            transaction_type: order.order_type || 'restaurant',
            subtotal: Number(order.subtotal) || 0,
            discount_amount: Number(order.discount_amount) || 0,
            tax_amount: Number(order.tax_amount) || 0,
            total_amount: totalAmount,
            total_cost: 0,
            amount_paid: Number(order.amount_paid ?? totalAmount) || 0,
            change_given: Number(order.change_given) || 0,
            status: this.mapRestaurantOrderStatus(order),
            price_list_id: null,
            sales_order_id: null,
            source_cart_id: null,
            voided_by: null,
            voided_at: null,
            created_at: order.created_at || order.ordered_at || '',
            metadata: {
                ...(order.metadata || {}),
                is_restaurant_order: true,
                restaurant_order_id: order.id ?? null,
                pos_transaction_id: order.pos_transaction_id ?? null,
                order_status: order.status,
                payment_status: order.payment_status
            },
            lines
        };
    }

    private mapRestaurantOrderStatus(order: RestaurantOrder): string {
        const rawStatus = (order.status || '').toLowerCase();
        const paymentStatus = (order.payment_status || '').toLowerCase();

        if (rawStatus === 'cancelled' || rawStatus === 'voided') return 'voided';
        if (paymentStatus === 'refunded' || rawStatus === 'refunded') return 'refunded';
        if (paymentStatus === 'partially_refunded' || rawStatus === 'partially_refunded') return 'partially_refunded';
        if (rawStatus === 'completed' || paymentStatus === 'paid') return 'completed';
        return 'pending';
    }

    private extractModifierNames(raw: any): string[] {
        if (!raw) return [];
        let parsed = raw;
        if (typeof raw === 'string') {
            try {
                parsed = JSON.parse(raw);
            } catch {
                return [];
            }
        }
        if (!parsed || typeof parsed !== 'object') return [];

        const modifiers = Array.isArray(parsed)
            ? parsed
            : (Array.isArray(parsed.modifiers) ? parsed.modifiers : []);
        const comboComponents = !Array.isArray(parsed) && Array.isArray(parsed.combo_components)
            ? parsed.combo_components
            : [];

        return [...modifiers, ...comboComponents]
            .map((modifier: any) => modifier?.name || modifier?.modifier_name || modifier?.component_name || '')
            .filter((name: string) => !!name);
    }
}
