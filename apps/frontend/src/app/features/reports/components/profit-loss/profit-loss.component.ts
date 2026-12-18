import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import {
  AccountingV1Service,
  TrialBalanceRow,
} from '../../../../core/services/accounting-v1.service';

@Component({
  selector: 'app-profit-loss',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './profit-loss.component.html',
  styleUrl: './profit-loss.component.scss',
})
export class ProfitLossComponent implements OnInit {
  private readonly accountingService = inject(AccountingV1Service);
  private readonly toasty = inject(ToastrService);

  orgId = 1;
  dateFrom = '';
  dateTo = '';
  isLoading = false;
  revenueRows: TrialBalanceRow[] = [];
  expenseRows: TrialBalanceRow[] = [];
  totalRevenue = 0;
  totalExpenses = 0;

  get netIncome(): number {
    return this.totalRevenue - this.totalExpenses;
  }

  ngOnInit(): void {
    const storedOrg = Number(localStorage.getItem('organization_id') || '1');
    this.orgId = Number.isInteger(storedOrg) && storedOrg > 0 ? storedOrg : 1;
    this.loadProfitLoss();
  }

  loadProfitLoss(): void {
    this.isLoading = true;
    this.accountingService
      .getTrialBalance(this.orgId, {
        date_from: this.dateFrom || undefined,
        date_to: this.dateTo || undefined,
      })
      .subscribe({
        next: (res) => {
          const rows = res?.data?.rows ?? [];
          this.revenueRows = rows.filter((r) => (r.account_type || '').toLowerCase() === 'revenue');
          this.expenseRows = rows.filter((r) => (r.account_type || '').toLowerCase() === 'expense');
          this.totalRevenue = this.revenueRows.reduce(
            (sum, r) => sum + ((Number(r.total_credit) || 0) - (Number(r.total_debit) || 0)),
            0
          );
          this.totalExpenses = this.expenseRows.reduce(
            (sum, r) => sum + ((Number(r.total_debit) || 0) - (Number(r.total_credit) || 0)),
            0
          );
          this.isLoading = false;
        },
        error: (err) => {
          this.toasty.error(err?.error?.message || 'Failed to load Profit & Loss');
          this.isLoading = false;
        },
      });
  }
}
