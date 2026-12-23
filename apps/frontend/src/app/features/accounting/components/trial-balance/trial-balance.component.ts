import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import {
  AccountingV1Service,
  TrialBalanceOutput,
} from '../../../../core/services/accounting-v1.service';

@Component({
  selector: 'app-trial-balance',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <section class="min-h-screen bg-slate-50/70 p-4 sm:p-6">
      <div class="mx-auto max-w-7xl space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <h1 class="text-2xl font-bold text-slate-900">Trial Balance</h1>
            <p class="text-sm text-slate-500">Double-entry ledger verification across all posted accounts</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <a routerLink="../chart-of-accounts" class="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              Chart of Accounts
            </a>
            <a routerLink="../journal-entries" class="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              Journal Entries
            </a>
            <button
              type="button"
              data-testid="btn-export-tb-csv"
              [disabled]="!trialBalance || trialBalance.rows.length === 0"
              (click)="exportToCSV()"
              class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              Export CSV
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div class="flex flex-wrap items-end gap-3">
            <div>
              <label class="mb-1 block text-xs font-semibold text-slate-600">From Date</label>
              <input type="date" [(ngModel)]="dateFrom" class="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold text-slate-600">To Date</label>
              <input type="date" [(ngModel)]="dateTo" class="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            </div>
            <button
              type="button"
              (click)="fetchTrialBalance()"
              class="rounded-lg border border-slate-300 bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-200"
            >
              Refresh
            </button>
          </div>

          <div *ngIf="trialBalance" class="flex flex-wrap items-center gap-4 text-sm">
            <div class="font-mono text-slate-700">
              Debits: <strong>{{ trialBalance.grand_total_debit | number:'1.2-2' }}</strong>
            </div>
            <div class="font-mono text-slate-700">
              Credits: <strong>{{ trialBalance.grand_total_credit | number:'1.2-2' }}</strong>
            </div>
            <span
              data-testid="tb-balanced-badge"
              [ngClass]="trialBalance.is_balanced ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'"
              class="rounded-full px-3 py-1 text-xs font-semibold"
            >
              {{ trialBalance.is_balanced ? 'Balanced' : 'Out of Balance' }}
            </span>
          </div>
        </div>

        <div class="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div *ngIf="isLoading" class="p-8 text-center text-sm text-slate-500">Calculating trial balance...</div>
          <div *ngIf="!isLoading && (!trialBalance || trialBalance.rows.length === 0)" class="p-8 text-center text-sm text-slate-500">
            No accounts or posted ledger entries found.
          </div>
          <table *ngIf="!isLoading && trialBalance && trialBalance.rows.length > 0" class="min-w-full divide-y divide-slate-200 text-sm">
            <thead class="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th class="px-4 py-3 text-left">Code</th>
                <th class="px-4 py-3 text-left">Account Name</th>
                <th class="px-4 py-3 text-left">Type</th>
                <th class="px-4 py-3 text-right">Total Debit</th>
                <th class="px-4 py-3 text-right">Total Credit</th>
                <th class="px-4 py-3 text-right">Net Balance</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let row of trialBalance.rows" class="hover:bg-slate-50/70">
                <td class="px-4 py-2.5 font-mono text-xs font-semibold text-slate-800">{{ row.account_code }}</td>
                <td class="px-4 py-2.5 font-medium text-slate-900">{{ row.account_name }}</td>
                <td class="px-4 py-2.5">
                  <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium capitalize text-slate-700">
                    {{ row.account_type }}
                  </span>
                </td>
                <td class="px-4 py-2.5 text-right font-mono text-slate-700">{{ row.total_debit | number:'1.2-2' }}</td>
                <td class="px-4 py-2.5 text-right font-mono text-slate-700">{{ row.total_credit | number:'1.2-2' }}</td>
                <td class="px-4 py-2.5 text-right font-mono font-semibold text-slate-900">{{ row.net_balance | number:'1.2-2' }}</td>
              </tr>
            </tbody>
            <tfoot class="border-t-2 border-slate-300 bg-slate-50 font-semibold text-slate-900">
              <tr>
                <td colspan="3" class="px-4 py-3 text-right uppercase tracking-wide text-xs">Grand Totals</td>
                <td class="px-4 py-3 text-right font-mono">{{ trialBalance.grand_total_debit | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right font-mono">{{ trialBalance.grand_total_credit | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-right font-mono">{{ (trialBalance.grand_total_debit - trialBalance.grand_total_credit) | number:'1.2-2' }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </section>
  `,
})
export class TrialBalanceComponent implements OnInit {
  private readonly accountingService = inject(AccountingV1Service);
  private readonly toasty = inject(ToastrService);

  trialBalance: TrialBalanceOutput | null = null;
  isLoading = false;
  dateFrom = '';
  dateTo = '';
  orgId = 1;

  ngOnInit(): void {
    const storedOrg = Number(localStorage.getItem('organization_id') || '1');
    this.orgId = Number.isInteger(storedOrg) && storedOrg > 0 ? storedOrg : 1;
    this.fetchTrialBalance();
  }

  fetchTrialBalance(): void {
    this.isLoading = true;
    this.accountingService
      .getTrialBalance(this.orgId, {
        date_from: this.dateFrom || undefined,
        date_to: this.dateTo || undefined,
      })
      .subscribe({
        next: (res) => {
          this.trialBalance = res?.data ?? null;
          this.isLoading = false;
        },
        error: (err) => {
          this.toasty.error(err?.error?.message || 'Failed to load trial balance');
          this.isLoading = false;
        },
      });
  }

  exportToCSV(): void {
    if (!this.trialBalance) return;
    let csv = 'Account Code,Account Name,Account Type,Total Debit,Total Credit,Net Balance\n';
    for (const row of this.trialBalance.rows) {
      const safeName = (row.account_name || '').replace(/"/g, '""');
      csv += `${row.account_code},"${safeName}",${row.account_type},${row.total_debit.toFixed(2)},${row.total_credit.toFixed(2)},${row.net_balance.toFixed(2)}\n`;
    }
    csv += `Grand Total,,,"${this.trialBalance.grand_total_debit.toFixed(2)}","${this.trialBalance.grand_total_credit.toFixed(2)}",0.00\n`;

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `trial-balance-${this.dateFrom || 'all'}-${this.dateTo || 'all'}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
}
