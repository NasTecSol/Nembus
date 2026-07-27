import { CommonModule } from '@angular/common';
import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PosTransaction, PosTransactionLine } from '../../../../../core/services/pos-transaction.service';

import { TranslateModule } from '@ngx-translate/core';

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

    get lines(): PosTransactionLine[] {
        return this.transaction?.lines ?? [];
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['transaction']) {
            // Reset view when a new bill is selected
            this.isLogBill = false;
            this.isEditBill = false;
            this.activeTab = '';
        }
    }

    formatAmount(amount: number): string {
        return (amount ?? 0).toFixed(2) + ' SAR';
    }

    formatDate(dateStr: string): string {
        if (!dateStr) return '';
        const d = new Date(dateStr);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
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
