import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BillSidebarComponent } from '../bill-sidebar/bill-sidebar.component';
import { TranslateModule } from '@ngx-translate/core';
import { PosTransactionService, PosTransaction } from '../../../../../core/services/pos-transaction.service';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';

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
        private cashierSessionService: CashierSessionService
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
                this.errorMessage = 'No cashier ID found. Please log in.';
                return;
            }
            this.transactions = await this.posTransactionService.getTransactionsByCashierSession(cashierId);
        } catch (err: any) {
            console.error('❌ Failed to load transactions:', err);
            this.errorMessage = 'Failed to load bills. Please try again.';
        } finally {
            this.isLoading = false;
        }
    }

    selectBill(transaction: PosTransaction): void {
        this.showBillItem = true;
        this.selectedBill = transaction;
    }

    formatAmount(amount: number): string {
        return amount.toFixed(2) + ' SAR';
    }

    formatDate(dateStr: string): string {
        const d = new Date(dateStr);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    getStatusClass(status: string): string {
        switch (status?.toLowerCase()) {
            case 'completed': return 'status-completed';
            case 'voided': return 'status-voided';
            case 'pending': return 'status-pending';
            default: return '';
        }
    }
}
