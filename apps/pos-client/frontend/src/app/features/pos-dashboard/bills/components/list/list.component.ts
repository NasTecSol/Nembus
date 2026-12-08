import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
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
    public errorDetail: string = '';
    public errorStatus: number | null = null;
    public currentPage: number = 1;
    public readonly pageSize: number = 50;
    public totalTransactions: number | null = null;
    public hasNextPage: boolean = false;

    constructor(
        private posTransactionService: PosTransactionService,
        private cashierSessionService: CashierSessionService,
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

            const selectedOnPage = this.transactions.find(t => t.id === this.selectedBill?.id);
            if (selectedOnPage) {
                this.selectedBill = selectedOnPage;
            } else if (this.transactions.length > 0) {
                this.selectBill(this.transactions[0]);
            } else {
                this.selectedBill = null;
                this.showBillItem = false;
            }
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
}
