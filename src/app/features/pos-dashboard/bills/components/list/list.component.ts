import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BillSidebarComponent } from '../bill-sidebar/bill-sidebar.component';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { PosTransactionService, PosTransaction } from '../../../../../core/services/pos-transaction.service';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';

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

    constructor(
        private posTransactionService: PosTransactionService,
        private cashierSessionService: CashierSessionService,
        private translate: TranslateService
    ) {}

    ngOnInit(): void {
        this.loadTransactions();
    }

    async loadTransactions(): Promise<void> {
        this.isLoading = true;
        this.errorMessage = '';
        try {
            const cashierId = this.cashierSessionService.getCashierId();
            if (!cashierId) {
                this.errorMessage = this.translate.instant('POS.BILLS.NO_CASHIER_ERROR');
                return;
            }
            this.transactions = await this.posTransactionService.getTransactionsByCashierSession(cashierId);
        } catch (err: any) {
            console.error('❌ Failed to load transactions:', err);
            this.errorMessage = this.translate.instant('POS.BILLS.LOAD_ERROR');
        } finally {
            this.isLoading = false;
        }
    }

    selectBill(transaction: PosTransaction): void {
        this.showBillItem = true;
        this.selectedBill = transaction;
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

    onBillUpdated(updatedTxn: PosTransaction): void {
        const index = this.transactions.findIndex(t => t.id === updatedTxn.id);
        if (index > -1) {
            this.transactions[index] = { ...updatedTxn };
            this.transactions = [...this.transactions];
        }
        this.selectedBill = { ...updatedTxn };
    }
}
