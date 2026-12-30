import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ToastrService } from 'ngx-toastr';

import { PosTransactionService, PosTransaction, PosTransactionLine } from '../../../../../core/services/pos-transaction.service';
import { parseUtcDate } from '../../../../../core/utils/date-time.utils';
import { ReceiptPrinterService } from '../../../../../core/services/receipt-printer.service';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';
import { CartApiService } from '../../../../../core/services/cart-api.service';
import { CartUIService } from '../../../../../core/services/cart-ui.service';
import { CustomerInfo } from '../../../../../core/store/cart/cart.model';
import { AddItem, SetCartId, UpdateCustomerInfo } from '../../../../../core/store/cart/cart.actions';
import { CartState } from '../../../../../core/store/cart/cart.state';
import { ReturnItemModel, ReturnModalComponent, ReturnProcessedResult } from '../return-modal/return-modal.component';
import { coerceEntityId, sameEntityId } from '../../../../../core/utils/api-ids';

interface BillDisplayLine {
    name: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    isCombo: boolean;
    components: string[];
    returnedQuantity: number;
    totalQuantity: number;
    remainingQuantity: number;
    fullyReturned: boolean;
    partiallyReturned: boolean;
}

@Component({
    selector: 'app-bill-sidebar',
    standalone: true,
    imports: [CommonModule, FormsModule, TranslateModule, ReturnModalComponent],
    templateUrl: './bill-sidebar.component.html',
})
export class BillSidebarComponent implements OnChanges {
    @Input() showBillItem: boolean = false;
    @Input() transaction: PosTransaction | null = null;
    @Output() billUpdated = new EventEmitter<PosTransaction>();

    public isLogBill: boolean = false;
    public isEditBill: boolean = false;
    public activeTab: string = '';
    public isPrinting: boolean = false;
    public showReturnModal: boolean = false;
    public returnTransaction: PosTransaction | null = null;

    constructor(
        private printerService: ReceiptPrinterService,
        private cashierSessionService: CashierSessionService,
        private posTransactionService: PosTransactionService,
        private store: Store,
        private router: Router,
        private toasty: ToastrService,
        private translate: TranslateService,
        private cartApi: CartApiService,
        private cartUIService: CartUIService
    ) {}

    get lines(): PosTransactionLine[] {
        return this.transaction?.lines ?? [];
    }

    /** Keep POS inventory lines intact for returns, but show a combo as one sale item. */
    get displayLines(): BillDisplayLine[] {
        const rows: BillDisplayLine[] = [];
        const comboRows = new Map<string, { row: BillDisplayLine; sourceLines: PosTransactionLine[] }>();

        for (const line of this.lines) {
            const metadata = line.metadata || {};
            const comboItemId = metadata.item_type === 'combo' ? metadata.restaurant_order_item_id : null;
            if (!comboItemId) {
                const returnedQuantity = this.getReturnedQty(line);
                rows.push({
                    name: line.product_name || 'Product',
                    sku: line.product_sku || '',
                    quantity: Number(line.quantity) || 1,
                    unitPrice: Number(line.unit_price) || 0,
                    lineTotal: Number(line.line_total) || 0,
                    isCombo: false,
                    components: [],
                    returnedQuantity,
                    totalQuantity: Number(line.quantity) || 1,
                    remainingQuantity: this.getRemainingQty(line),
                    fullyReturned: this.getRemainingQty(line) === 0,
                    partiallyReturned: returnedQuantity > 0 && this.getRemainingQty(line) > 0
                });
                continue;
            }

            const key = String(comboItemId);
            let grouped = comboRows.get(key);
            if (!grouped) {
                const row: BillDisplayLine = {
                    name: metadata.menu_item_name || 'Combo deal',
                    sku: '',
                    quantity: 0,
                    unitPrice: 0,
                    lineTotal: 0,
                    isCombo: true,
                    components: [],
                    returnedQuantity: 0,
                    totalQuantity: 0,
                    remainingQuantity: 0,
                    fullyReturned: false,
                    partiallyReturned: false
                };
                grouped = { row, sourceLines: [] };
                comboRows.set(key, grouped);
                rows.push(row);
            }

            const row = grouped.row;
            grouped.sourceLines.push(line);
            row.lineTotal += Number(line.line_total) || 0;
            row.totalQuantity += Number(line.quantity) || 1;
            row.returnedQuantity += this.getReturnedQty(line);
            row.remainingQuantity += this.getRemainingQty(line);
            row.components.push(`${Number(line.quantity) || 1}× ${line.product_name || 'Product'}`);
        }

        for (const { row, sourceLines } of comboRows.values()) {
            row.quantity = Math.max(1, ...sourceLines.map(line => Number(line.quantity) || 1));
            const subtotal = sourceLines.reduce((sum, line) => sum + (Number(line.subtotal) || 0), 0);
            row.unitPrice = subtotal / row.quantity;
            row.fullyReturned = sourceLines.every(line => this.getRemainingQty(line) === 0);
            row.partiallyReturned = row.returnedQuantity > 0 && !row.fullyReturned;
        }

        return rows;
    }

    getPrintItemName(item: BillDisplayLine): string {
        return item.isCombo && item.components.length
            ? `${item.name} (Includes: ${item.components.join(', ')})`
            : item.name;
    }

    async ngOnChanges(changes: SimpleChanges): Promise<void> {
        if (changes['transaction'] && this.transaction) {
            // Reset view when a new bill is selected
            this.isLogBill = false;
            this.isEditBill = false;
            this.activeTab = '';
            this.isPrinting = false;
            this.showReturnModal = false;
            this.returnTransaction = null;

            if (this.transaction.metadata?.is_restaurant_order) {
                return;
            }

            // Fetch full transaction details if lines are empty or need enrichment
            if (!this.transaction.lines || this.transaction.lines.length === 0 || this.transaction.lines.some(l => l.returned_quantity === undefined)) {
                try {
                    const full = await this.posTransactionService.getTransactionFull(this.transaction.id);
                    if (full && full.lines && full.lines.length > 0) {
                        const summaryLines = this.transaction.lines || [];
                        const enrichedLines = full.lines.map((line, index) => {
                            const summaryLine = summaryLines.find(candidate =>
                                (line.id != null && sameEntityId(candidate.id, line.id)) ||
                                (line.line_id != null && sameEntityId(candidate.id, line.line_id)) ||
                                (line.line_number != null && candidate.line_number === line.line_number)
                            ) || summaryLines[index];
                            return {
                                ...line,
                                // The cashier-session transaction response is the source of truth
                                // for the prices captured at sale time. The full-details endpoint
                                // can return header-level amounts on each expanded combo line.
                                product_id: summaryLine?.product_id ?? line.product_id,
                                product_name: summaryLine?.product_name || line.product_name,
                                product_sku: summaryLine?.product_sku || line.product_sku,
                                quantity: summaryLine?.quantity ?? line.quantity,
                                unit_price: summaryLine?.unit_price ?? line.unit_price,
                                subtotal: summaryLine?.subtotal ?? line.subtotal,
                                discount_amount: summaryLine?.discount_amount ?? line.discount_amount,
                                tax_amount: summaryLine?.tax_amount ?? line.tax_amount,
                                line_total: summaryLine?.line_total ?? line.line_total,
                                line_number: summaryLine?.line_number ?? line.line_number,
                                returned_quantity: line.returned_quantity ?? summaryLine?.returned_quantity,
                                // The full endpoint/parser may omit metadata; retain the original
                                // line metadata so combo rows still group as the parent deal.
                                metadata: line.metadata ?? summaryLine?.metadata
                            };
                        });
                        this.transaction = {
                            ...this.transaction,
                            ...full,
                            lines: enrichedLines
                        };
                    }
                } catch (err) {
                    console.warn('⚠️ Could not fetch full details on selection:', err);
                }
            }
        }
    }

    getReturnedQty(line: PosTransactionLine): number {
        const apiReturned = typeof line.returned_quantity === 'number'
            ? line.returned_quantity
            : parseFloat((line.returned_quantity as any) || 0);

        let localReturned = 0;
        if (this.transaction) {
            try {
                const raw = localStorage.getItem(`txn_returns_${this.transaction.id}`);
                if (raw) {
                    const records: ReturnProcessedResult[] = JSON.parse(raw);
                    records.forEach(r => {
                        (r.items || []).forEach(it => {
                            if (
                                (line.line_id && sameEntityId(it.line_id, line.line_id)) ||
                                (line.id && sameEntityId(it.line_id, line.id)) ||
                                it.product_id === line.product_id
                            ) {
                                localReturned += (it.return_quantity || 0);
                            }
                        });
                    });
                }
            } catch {
                localReturned = 0;
            }
        }
        return Math.max(apiReturned, localReturned);
    }

    getRemainingQty(line: PosTransactionLine): number {
        const returned = this.getReturnedQty(line);
        return Math.max(0, (line.quantity || 1) - returned);
    }

    getTotalRefundedAmount(): number {
        let fromLines = 0;
        if (this.lines && this.lines.length > 0) {
            const txnSub = parseFloat((this.transaction?.subtotal as any) || 0);
            const txnTax = parseFloat((this.transaction?.tax_amount as any) || 0);
            const taxRate = txnSub > 0 ? (txnTax / txnSub) : 0.15;

            fromLines = this.lines.reduce((sum, l) => {
                const ret = this.getReturnedQty(l);
                const unitPrice = parseFloat((l.unit_price as any) || 0);
                const lineTotalRefund = ret * (unitPrice + (unitPrice * taxRate));
                return sum + lineTotalRefund;
            }, 0);
        }
        let fromStorage = 0;
        if (this.transaction) {
            try {
                const raw = localStorage.getItem(`txn_returns_${this.transaction.id}`);
                if (raw) {
                    const records: ReturnProcessedResult[] = JSON.parse(raw);
                    fromStorage = records.reduce((sum, r) => sum + (r.totalRefund || 0), 0);
                }
            } catch {
                fromStorage = 0;
            }
        }
        return Number((Math.max(fromLines, fromStorage)).toFixed(2));
    }

    getRefundedSubtotal(): number {
        let fromLines = 0;
        if (this.lines && this.lines.length > 0) {
            fromLines = this.lines.reduce((sum, l) => {
                const ret = this.getReturnedQty(l);
                const unitPrice = parseFloat((l.unit_price as any) || 0);
                return sum + (ret * unitPrice);
            }, 0);
        }
        let fromStorage = 0;
        if (this.transaction) {
            try {
                const raw = localStorage.getItem(`txn_returns_${this.transaction.id}`);
                if (raw) {
                    const records: ReturnProcessedResult[] = JSON.parse(raw);
                    fromStorage = records.reduce((sum, r) => sum + (r.refundSubtotal || 0), 0);
                }
            } catch {
                fromStorage = 0;
            }
        }
        return Number((Math.max(fromLines, fromStorage)).toFixed(2));
    }

    getRefundedTax(): number {
        const totalRefund = this.getTotalRefundedAmount();
        const subRefund = this.getRefundedSubtotal();
        return Math.max(0, Number((totalRefund - subRefund).toFixed(2)));
    }

    get localReturnRecords(): ReturnProcessedResult[] {
        if (!this.transaction) return [];
        try {
            const raw = localStorage.getItem(`txn_returns_${this.transaction.id}`);
            return raw ? JSON.parse(raw) : [];
        } catch {
            return [];
        }
    }

    getNetSubtotal(): number {
        if (!this.transaction) return 0;
        const sub = parseFloat((this.transaction.subtotal as any) || 0);
        return Math.max(0, Number((sub - this.getRefundedSubtotal()).toFixed(2)));
    }

    getNetTax(): number {
        if (!this.transaction) return 0;
        const tax = parseFloat((this.transaction.tax_amount as any) || 0);
        return Math.max(0, Number((tax - this.getRefundedTax()).toFixed(2)));
    }

    getNetTotalAmount(): number {
        if (!this.transaction) return 0;
        const total = parseFloat((this.transaction.total_amount as any) || 0);
        const refunded = this.getTotalRefundedAmount();
        return Math.max(0, Number((total - refunded).toFixed(2)));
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

    get effectiveStatus(): string {
        if (!this.transaction) return 'completed';
        const rawStatus = (this.transaction.status || 'completed').toLowerCase();
        if (rawStatus === 'voided') return 'voided';
        const refunded = this.getTotalRefundedAmount();
        const total = parseFloat((this.transaction.total_amount as any) || 0);
        if (refunded > 0) {
            if (total > 0 && (refunded >= total || Math.abs(refunded - total) < 0.05)) {
                return 'refunded';
            }
            return 'partially_refunded';
        }
        return rawStatus;
    }

    async printBill(): Promise<void> {
        if (this.isPrinting || !this.transaction) return;

        this.isPrinting = true;
        try {
            const t = this.transaction as any;
            const decoded = (() => {
                try { return JSON.parse(localStorage.getItem('decoded') ?? '{}'); } catch { return {}; }
            })();
            const items = this.displayLines.map(item => ({
                name: this.getPrintItemName(item),
                qty: item.quantity,
                price: item.unitPrice
            }));

            const payload = {
                org_id: Number(decoded?.organization_id) || 1,
                printer: { mode: 'usb', printer_name: 'POS-Receipt' },
                receipt: {
                    receipt_number: t.transaction_number || `TXN-${t.id}`,
                    store_id: Number(t.store_id || localStorage.getItem('store_id') || 0),
                    sales_order_id: t.sales_order_id || '',
                    cashier: localStorage.getItem('cashier_name') || 'Cashier',
                    terminal: t.terminal_name || t.pos_terminal_id || localStorage.getItem('terminal_name') || 'T-01',
                    customer: t.customer_name || 'Walk-in',
                    items,
                    discount: t.discount_amount || 0,
                    tax_rate: (t.tax_amount && t.total_amount) ? t.tax_amount / t.total_amount : 0.15,
                    paid: t.amount_paid || t.total_amount || 0,
                    payment_method: (t.payment_method || 'CASH').toUpperCase(),
                    currency: localStorage.getItem('currency_code') || 'SAR',
                    barcode: t.transaction_number || `TXN-${t.id}`,
                    subtotal: t.total_amount ? t.total_amount - (t.tax_amount || 0) : 0,
                    tax_amount: t.tax_amount || 0,
                    total_amount: t.total_amount || 0
                }
            };

            await this.printerService.printReceipt(payload);
        } finally {
            this.isPrinting = false;
        }
    }

    toggleLogBill(): void {
        this.activeTab = 'log';
        this.isLogBill = true;
        this.isEditBill = false;
    }

    toggleEditBill(): void {
        this.activeTab = 'edit';
        this.isEditBill = true;
        this.isLogBill = false;
    }

    backToItems(): void {
        this.isLogBill = false;
        this.isEditBill = false;
        this.activeTab = '';
    }

    async openReturnModal(): Promise<void> {
        if (!this.transaction) return;
        if (this.transaction.status?.toLowerCase() === 'voided') {
            this.toasty.warning('Voided transactions cannot be returned.');
            return;
        }
        if (this.transaction.status?.toLowerCase() === 'refunded') {
            this.toasty.info('This bill has already been fully refunded.');
            return;
        }

        if (this.transaction.metadata?.is_restaurant_order) {
            const posTxnId = this.transaction.metadata?.pos_transaction_id;
            if (!posTxnId) {
                this.toasty.warning('Only paid orders with a POS transaction can be returned.');
                return;
            }
            try {
                const full = await this.posTransactionService.getTransactionFull(posTxnId);
                this.returnTransaction = full || this.transaction;
            } catch (err) {
                console.warn('⚠️ Could not fetch full transaction details:', err);
                this.returnTransaction = this.transaction;
            }
            this.showReturnModal = true;
            return;
        }

        try {
            const full = await this.posTransactionService.getTransactionFull(this.transaction.id);
            if (full && full.lines && full.lines.length > 0) {
                this.transaction = {
                    ...this.transaction,
                    ...full,
                    lines: full.lines
                };
            }
        } catch (err) {
            console.warn('⚠️ Could not fetch full transaction details:', err);
        }

        this.returnTransaction = this.transaction;
        this.showReturnModal = true;
    }

    async onReturnCompleted(event: { transaction: PosTransaction; returnResult: ReturnProcessedResult }): Promise<void> {
        if (!this.transaction) return;

        const isRestaurantOrder = !!this.transaction.metadata?.is_restaurant_order;
        const targetTxnId = isRestaurantOrder
            ? this.transaction.metadata?.pos_transaction_id
            : this.transaction.id;

        let full: PosTransaction | null = null;
        if (targetTxnId) {
            try {
                full = await this.posTransactionService.getTransactionFull(targetTxnId);
                if (!isRestaurantOrder && full && full.lines && full.lines.length > 0) {
                    this.transaction = {
                        ...this.transaction,
                        ...full,
                        lines: [...full.lines]
                    };
                }
            } catch (e) {
                console.warn('Could not re-fetch full transaction after return:', e);
            }
        }

        // 1. Update local transaction status & metadata (use backend status if returned, fallback to calculated)
        this.transaction.status = full?.status || event.returnResult.updatedStatus;
        const currentMeta = this.transaction.metadata || {};
        this.transaction.metadata = {
            ...currentMeta,
            return: event.returnResult
        };

        // 2. Explicitly ensure returned_quantity is updated locally on lines immediately
        if (this.transaction.lines && event.returnResult.items) {
            this.transaction.lines.forEach(line => {
                const returnedItem = event.returnResult.items.find(
                    it => (line.line_id && String(it.line_id) === String(line.line_id)) ||
                          (line.id && String(it.line_id) === String(line.id)) ||
                          it.product_id === line.product_id
                );
                if (returnedItem) {
                    const currentRet = typeof line.returned_quantity === 'number'
                        ? line.returned_quantity
                        : parseFloat((line.returned_quantity as any) || 0);
                    line.returned_quantity = Math.max(currentRet, returnedItem.return_quantity);
                }
            });
            this.transaction.lines = [...this.transaction.lines];
        }

        // 3. Refresh cashier drawer balance from server-authoritative endpoint
        const activeSession = this.cashierSessionService.getActiveSession();
        if (activeSession?.id) {
            try {
                await this.cashierSessionService.fetchSessionSummary(activeSession.id);
            } catch (err) {
                console.warn('⚠️ Could not refresh session summary after return:', err);
                if (event.returnResult.refundMethod === 'cash') {
                    this.cashierSessionService.adjustDrawerAmount(-event.returnResult.totalRefund);
                }
            }
        } else if (event.returnResult.refundMethod === 'cash') {
            this.cashierSessionService.adjustDrawerAmount(-event.returnResult.totalRefund);
        }

        // 4. Emit updated transaction to parent BillsListComponent
        this.billUpdated.emit(this.transaction);
    }

    async onExchangeInCart(event: { transaction: PosTransaction; returnItems: ReturnItemModel[] }): Promise<void> {
        if (!this.transaction || !event.returnItems.length) return;

        const activeCart = this.store.selectSnapshot(CartState.selectCart);
        if (activeCart?.items && activeCart.items.length > 0) {
            const existingBill = activeCart.items.find(i => i.isReturn && i.originalBillNumber)?.originalBillNumber;
            if (existingBill) {
                this.toasty.warning(this.translate.instant('POS.BILLS.CART_EXCHANGE_EXISTS_WARNING', { bill: existingBill }));
            } else {
                this.toasty.warning(this.translate.instant('POS.BILLS.CART_ACTIVE_WARNING'));
            }
            return;
        }

        // 1. Resolve customer from transaction or default to Walk-in
        const customerName = this.transaction.customer_name || 'Walk-in Customer';
        const customerPhone = this.transaction.customer_phone || '';
        const customerId = this.transaction.customer_id || null;

        const customerInfo: CustomerInfo = {
            id: String(coerceEntityId(customerId, Date.now())!),
            name: customerName,
            mobileNo: customerPhone,
            avatar: 'https://i.pravatar.cc/300',
            taxNumber: ''
        };
        this.store.dispatch(new UpdateCustomerInfo(customerInfo));

        // Calculate return totals and formatted line items
        const txnSub = parseFloat((this.transaction?.subtotal as any) || 0);
        const txnTax = parseFloat((this.transaction?.tax_amount as any) || 0);
        const taxRate = txnSub > 0 ? (txnTax / txnSub) : 0.15;

        const formattedReturnItems = event.returnItems.map((item) => {
            const lineSub = Number(item.unit_price || 0) * Number(item.return_quantity || 0);
            const lineTax = lineSub * taxRate;
            const lineTotal = lineSub + lineTax;
            return {
                line_id: item.line_id,
                product_id: item.product_id,
                product_variant_id: item.product_variant_id || null,
                product_name: item.product_name,
                product_sku: item.product_sku || '',
                unit_price: item.unit_price,
                quantity: item.return_quantity,
                condition: item.condition,
                reason: item.reason,
                restock: item.restock,
                subtotal: Number(lineSub.toFixed(2)),
                tax_amount: Number(lineTax.toFixed(2)),
                total: Number(lineTotal.toFixed(2))
            };
        });

        const returnSubtotal = formattedReturnItems.reduce((acc, i) => acc + i.subtotal, 0);
        const returnTax = formattedReturnItems.reduce((acc, i) => acc + i.tax_amount, 0);
        const returnTotal = formattedReturnItems.reduce((acc, i) => acc + i.total, 0);

        const exchangeMetadata = {
            is_exchange: true,
            original_transaction_id: this.transaction.id,
            original_bill_number: this.transaction.transaction_number,
            return_items: formattedReturnItems,
            return_subtotal: Number(returnSubtotal.toFixed(2)),
            return_tax: Number(returnTax.toFixed(2)),
            return_total: Number(returnTotal.toFixed(2))
        };

        const exchangeNotes = `[EXCHANGE] Returns from Bill #${this.transaction.transaction_number}`;

        // 2. Initialize backend cart for the exchange session with metadata & notes
        try {
            const cartId = await this.cartApi.createCart({
                name: customerInfo.name,
                phone: customerInfo.mobileNo,
                customerId: customerId,
                notes: exchangeNotes,
                metadata: exchangeMetadata
            });
            if (cartId) {
                this.store.dispatch(new SetCartId(cartId));
            }
        } catch (err) {
            console.warn('⚠️ Could not initialize backend cart for exchange:', err);
        }

        // 3. Load returned items into NGXS CartState with complete detail fields
        event.returnItems.forEach((item) => {
            const lineSub = Number(item.unit_price || 0) * Number(item.return_quantity || 0);
            const lineTax = lineSub * taxRate;
            const lineTotal = lineSub + lineTax;

            this.store.dispatch(
                new AddItem({
                    id: `return_${item.product_id}_${Date.now()}_${Math.random()}`,
                    productId: item.product_id,
                    product_id: item.product_id,
                    product_variant_id: item.product_variant_id || null,
                    line_id: item.line_id,
                    name: item.product_name,
                    price: item.unit_price,
                    quantity: item.return_quantity,
                    barcode: item.product_sku || '',
                    itemNo: item.product_sku || '',
                    isReturn: true,
                    condition: item.condition,
                    restock: item.restock,
                    returnReason: this.translate.instant(item.reason) || item.reason,
                    originalBillNumber: this.transaction?.transaction_number,
                    originalTransactionId: this.transaction?.id,
                    original_transaction_id: this.transaction?.id,
                    subtotal: Number(lineSub.toFixed(2)),
                    taxAmount: Number(lineTax.toFixed(2)),
                    totalAmount: Number(lineTotal.toFixed(2))
                } as any)
            );
        });

        this.toasty.success(
            `${event.returnItems.length} return items loaded into POS cart. Add exchange items or proceed to checkout.`
        );

        // 4. Reveal cart and navigate to POS items view
        this.cartUIService.showCart();
        this.router.navigate(['/dashboard/items-grid']);
    }
}
