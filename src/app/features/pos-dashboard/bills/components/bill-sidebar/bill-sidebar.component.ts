import { CommonModule } from '@angular/common';
import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PosTransaction, PosTransactionLine } from '../../../../../core/services/pos-transaction.service';
import { TranslateModule } from '@ngx-translate/core';
import { parseUtcDate } from '../../../../../core/utils/date-time.utils';
import { ReceiptPrinterService } from '../../../../../core/services/receipt-printer.service';

@Component({
    selector: 'app-bill-sidebar',
    imports: [CommonModule, FormsModule, TranslateModule],
    templateUrl: './bill-sidebar.component.html',
})
export class BillSidebarComponent implements OnChanges {
    @Input() showBillItem: boolean = false;
    @Input() transaction: PosTransaction | null = null;

    public isLogBill: boolean = false;
    public isEditBill: boolean = false;
    public activeTab: string = '';
    public isPrinting: boolean = false;

    constructor(
        private printerService: ReceiptPrinterService
    ) {}

    get lines(): PosTransactionLine[] {
        return this.transaction?.lines ?? [];
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['transaction']) {
            // Reset view when a new bill is selected
            this.isLogBill = false;
            this.isEditBill = false;
            this.activeTab = '';
            this.isPrinting = false;
        }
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
}
