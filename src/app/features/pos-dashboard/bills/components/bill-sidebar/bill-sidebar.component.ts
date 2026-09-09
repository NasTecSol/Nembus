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
import { AddItem } from '../../../../../core/store/cart/cart.actions';
import { ReturnItemModel, ReturnModalComponent, ReturnProcessedResult } from '../return-modal/return-modal.component';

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

    constructor(
        private printerService: ReceiptPrinterService,
        private cashierSessionService: CashierSessionService,
        private posTransactionService: PosTransactionService,
        private store: Store,
        private router: Router,
        private toasty: ToastrService,
        private translate: TranslateService
    ) {}

    get lines(): PosTransactionLine[] {
        return this.transaction?.lines ?? [];
    }

    async ngOnChanges(changes: SimpleChanges): Promise<void> {
        if (changes['transaction'] && this.transaction) {
            // Reset view when a new bill is selected
            this.isLogBill = false;
            this.isEditBill = false;
            this.activeTab = '';
            this.isPrinting = false;
            this.showReturnModal = false;

            // Fetch full transaction details if lines are empty or need enrichment
            if (!this.transaction.lines || this.transaction.lines.length === 0 || this.transaction.lines.some(l => l.returned_quantity === undefined)) {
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
                                (line.line_id && it.line_id === line.line_id) ||
                                (line.id && it.line_id === line.id) ||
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
            fromLines = this.lines.reduce((sum, l) => {
                const ret = this.getReturnedQty(l);
                return sum + (ret * (l.unit_price || 0));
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
        return Math.max(fromLines, fromStorage);
    }

    formatAmount(amount: number): string {
        return (amount ?? 0).toFixed(2) + ' SAR';
    }

    formatDate(dateStr: string): string {
        if (!dateStr) return '';
        const d = parseUtcDate(dateStr);
        if (!d) return dateStr || 'N/A';
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    async printBill(): Promise<void> {
        if (this.isPrinting || !this.transaction) return;

        this.isPrinting = true;
        try {
            const t = this.transaction as any;
            const items = (t.lines || []).map((line: any) => ({
                name: line.product_name || line.item_name || 'Product',
                qty: line.quantity || 1,
                price: line.unit_price || line.line_total || line.total_price || 0
            }));

            const payload = {
                org_id: 1,
                printer: { mode: 'usb', printer_name: 'POS-Receipt' },
                receipt: {
                    receipt_number: t.transaction_number || `TXN-${t.id}`,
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

        this.showReturnModal = true;
    }

    async onReturnCompleted(event: { transaction: PosTransaction; returnResult: ReturnProcessedResult }): Promise<void> {
        if (!this.transaction) return;

        // Try to re-fetch latest full transaction from backend to get updated returned_quantity
        try {
            const full = await this.posTransactionService.getTransactionFull(this.transaction.id);
            if (full && full.lines && full.lines.length > 0) {
                this.transaction = {
                    ...this.transaction,
                    ...full,
                    lines: full.lines
                };
            }
        } catch (e) {
            console.warn('Could not re-fetch full transaction after return:', e);
        }

        // 1. Update local transaction status & metadata
        this.transaction.status = event.returnResult.updatedStatus;
        const currentMeta = this.transaction.metadata || {};
        this.transaction.metadata = {
            ...currentMeta,
            return: event.returnResult
        };

        // 2. Adjust cashier drawer if refund method was cash
        if (event.returnResult.refundMethod === 'cash') {
            this.cashierSessionService.adjustDrawerAmount(-event.returnResult.totalRefund);
        }

        // 3. Emit updated transaction to parent BillsListComponent
        this.billUpdated.emit(this.transaction);
    }

    onExchangeInCart(event: { transaction: PosTransaction; returnItems: ReturnItemModel[] }): void {
        if (!this.transaction || !event.returnItems.length) return;

        // Load returned items into NGXS CartState
        event.returnItems.forEach((item) => {
            this.store.dispatch(
                new AddItem({
                    id: `return_${item.product_id}_${Date.now()}_${Math.random()}`,
                    name: item.product_name,
                    price: item.unit_price,
                    quantity: item.return_quantity,
                    itemNo: item.product_sku,
                    isReturn: true,
                    returnReason: this.translate.instant(item.reason) || item.reason,
                    originalBillNumber: this.transaction?.transaction_number
                })
            );
        });

        this.toasty.success(
            `${event.returnItems.length} return items loaded into POS cart. Add exchange items or proceed to checkout.`
        );

        // Navigate to POS items view
        this.router.navigate(['/dashboard/items-grid']);
    }
}
