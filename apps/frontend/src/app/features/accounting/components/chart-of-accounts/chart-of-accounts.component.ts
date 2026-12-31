import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import {
  ChartOfAccount,
  ChartOfAccountsService,
} from '../../../../core/services/chart-of-accounts.service';
import { AccountingV1Service } from '../../../../core/services/accounting-v1.service';

@Component({
  selector: 'app-chart-of-accounts',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterModule],
  template: `
    <section class="animate-fade-in">
      <div class="container px-3 py-2">
        <!-- QuickBooks-style Header & Sub-Navigation -->
        <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-2xl font-bold tracking-tight text-slate-900" data-testid="coa-title">
              Chart of Accounts
            </h2>
            <p class="text-sm text-slate-500">
              SAP-aligned account hierarchy with QuickBooks-style quick search and filters
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <a
              routerLink="/accounting/journal-entries"
              data-testid="link-journal-entries"
              class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Journal Entries
            </a>
            <a
              routerLink="/accounting/trial-balance"
              data-testid="link-trial-balance"
              class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Trial Balance
            </a>
            <a
              routerLink="/accounting/gl-mappings"
              data-testid="link-gl-mappings"
              class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              GL Mappings
            </a>
            <button
              type="button"
              (click)="openCreate()"
              data-testid="btn-new-account"
              class="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
            >
              + New Account
            </button>
          </div>
        </div>

        <!-- Search & Type Filter Chips -->
        <div class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <input
            type="text"
            [(ngModel)]="searchTerm"
            data-testid="input-coa-search"
            placeholder="Search by account code or name..."
            class="w-full max-w-sm rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary"
          />
          <div class="flex flex-wrap gap-1.5" data-testid="coa-type-chips">
            <button
              *ngFor="let t of accountTypes"
              type="button"
              (click)="selectedType = t.value"
              [attr.data-testid]="'chip-type-' + t.value"
              class="rounded-full px-3 py-1 text-xs font-semibold transition-colors"
              [class.bg-slate-900]="selectedType === t.value"
              [class.text-white]="selectedType === t.value"
              [class.bg-slate-100]="selectedType !== t.value"
              [class.text-slate-700]="selectedType !== t.value"
            >
              {{ t.label }}
            </button>
          </div>
        </div>

        <!-- Loading -->
        <div *ngIf="isLoading" class="flex justify-center py-12 text-sm text-slate-500">
          Loading chart of accounts...
        </div>

        <!-- Empty State (QuickBooks Pattern) -->
        <div
          *ngIf="!isLoading && filteredAccounts.length === 0"
          data-testid="coa-empty-state"
          class="dashboard-card rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-sm"
        >
          <h3 class="text-lg font-semibold text-slate-900">Set up your chart of accounts</h3>
          <p class="mt-1 text-sm text-slate-500">
            No accounts match your filter. Add an account to start mapping POS sales, VAT, and payables.
          </p>
          <button
            type="button"
            (click)="openCreate()"
            class="mt-4 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white"
          >
            + Create First Account
          </button>
        </div>

        <!-- Accounts Table -->
        <div
          *ngIf="!isLoading && filteredAccounts.length > 0"
          class="dashboard-card overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
          data-testid="coa-table"
        >
          <table class="min-w-full divide-y divide-slate-100 text-sm">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Code</th>
                <th class="px-4 py-3">Account Name</th>
                <th class="px-4 py-3">Role / Locale</th>
                <th class="px-4 py-3">Type</th>
                <th class="px-4 py-3">Parent</th>
                <th class="px-4 py-3 text-right">Net Balance</th>
                <th class="px-4 py-3">Status</th>
                <th class="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let acc of filteredAccounts" class="hover:bg-slate-50" [attr.data-testid]="'coa-row-' + acc.account_code">
                <td class="px-4 py-3 font-mono font-semibold text-slate-800">{{ acc.account_code }}</td>
                <td class="px-4 py-3 font-medium text-slate-900" [class.pl-8]="!!acc.parent_account_id">
                  <span *ngIf="acc.parent_account_id" class="mr-1.5 text-slate-400">↳</span>{{ acc.account_name }}
                  <div *ngIf="acc.name_ar" class="mt-0.5 text-xs font-normal text-slate-500" dir="rtl">{{ acc.name_ar }}</div>
                </td>
                <td class="px-4 py-3">
                  <span *ngIf="acc.system_role_key" class="rounded bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700" [attr.data-testid]="'coa-role-' + acc.account_code">{{ acc.system_role_key }}</span>
                  <span *ngIf="!acc.system_role_key" class="text-xs text-slate-400">—</span>
                </td>
                <td class="px-4 py-3">
                  <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium capitalize text-slate-700">
                    {{ acc.account_type }}
                  </span>
                </td>
                <td class="px-4 py-3 text-xs text-slate-500">{{ parentName(acc.parent_account_id) }}</td>
                <td class="px-4 py-3 text-right font-mono font-semibold text-slate-800">{{ balanceFor(acc.id) | number:'1.2-2' }}</td>
                <td class="px-4 py-3">
                  <span
                    class="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                    [class.bg-emerald-50]="acc.is_active"
                    [class.text-emerald-700]="acc.is_active"
                    [class.bg-slate-100]="!acc.is_active"
                    [class.text-slate-500]="!acc.is_active"
                  >
                    {{ acc.is_active ? 'Active' : 'Inactive' }}
                  </span>
                </td>
                <td class="px-4 py-3 text-right">
                  <button
                    type="button"
                    (click)="openEdit(acc)"
                    [attr.data-testid]="'btn-edit-' + acc.account_code"
                    class="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Edit
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Slide-Over Account Form Modal -->
      <div *ngIf="showForm" class="fixed inset-0 z-50 flex justify-end bg-slate-900/40" data-testid="coa-form-drawer">
        <div class="flex h-full w-full max-w-md flex-col bg-white shadow-xl">
          <div class="flex items-center justify-between border-b border-slate-100 px-6 py-4">
            <h3 class="text-lg font-semibold text-slate-900">
              {{ editingAccount ? 'Edit Account' : 'New Account' }}
            </h3>
            <button type="button" (click)="closeForm()" class="text-sm text-slate-500 hover:text-slate-800">Close</button>
          </div>
          <form [formGroup]="form" (ngSubmit)="saveAccount()" class="flex-1 space-y-4 overflow-y-auto p-6">
            <div>
              <label class="mb-1 block text-xs font-semibold text-slate-700">Account Code *</label>
              <input formControlName="account_code" data-testid="input-account-code" placeholder="e.g., 4010"
                class="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm" />
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold text-slate-700">Account Name *</label>
              <input formControlName="account_name" data-testid="input-account-name" placeholder="e.g., Retail Sales Revenue"
                class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold text-slate-700">Account Type *</label>
              <select formControlName="account_type" data-testid="select-account-type"
                class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <option value="asset">Asset</option>
                <option value="liability">Liability</option>
                <option value="equity">Equity</option>
                <option value="revenue">Revenue</option>
                <option value="expense">Expense</option>
              </select>
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold text-slate-700">Parent Account (Optional)</label>
              <select formControlName="parent_account_id" data-testid="select-parent-account"
                class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <option [ngValue]="null">— Top-Level Account —</option>
                <option *ngFor="let a of accounts" [ngValue]="a.id">{{ a.account_code }} — {{ a.account_name }}</option>
              </select>
            </div>
            <label class="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" formControlName="is_active" /> Active
            </label>
            <p
              *ngIf="editingAccount && !form.value.is_active && balanceFor(editingAccount.id) !== 0"
              class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
            >
              This account has a non-zero ledger balance ({{ balanceFor(editingAccount.id) | number:'1.2-2' }}). Deactivating prevents new postings; historical journals remain intact.
            </p>
            <div class="flex justify-end gap-2 pt-4">
              <button type="button" (click)="closeForm()" class="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancel</button>
              <button type="submit" data-testid="btn-save-account" [disabled]="form.invalid || isSaving"
                class="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white disabled:opacity-40">
                {{ isSaving ? 'Saving...' : 'Save Account' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </section>
  `,
})
export class ChartOfAccountsComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly coaService = inject(ChartOfAccountsService);
  private readonly accountingService = inject(AccountingV1Service);
  private readonly toasty = inject(ToastrService);

  accounts: ChartOfAccount[] = [];
  balanceByAccountId: Record<number, number> = {};
  isLoading = false;
  isSaving = false;
  showForm = false;
  editingAccount: ChartOfAccount | null = null;
  searchTerm = '';
  selectedType = 'all';
  orgId = 1;

  readonly accountTypes = [
    { value: 'all', label: 'All' },
    { value: 'asset', label: 'Asset' },
    { value: 'liability', label: 'Liability' },
    { value: 'equity', label: 'Equity' },
    { value: 'revenue', label: 'Revenue' },
    { value: 'expense', label: 'Expense' },
  ];

  form = this.fb.group({
    account_code: ['', [Validators.required, Validators.maxLength(32)]],
    account_name: ['', [Validators.required, Validators.maxLength(150)]],
    account_type: ['asset', Validators.required],
    parent_account_id: [null as number | null],
    is_active: [true],
  });

  ngOnInit(): void {
    const storedOrg = Number(localStorage.getItem('organization_id') || '1');
    this.orgId = Number.isInteger(storedOrg) && storedOrg > 0 ? storedOrg : 1;
    void this.loadAccounts();
  }

  get filteredAccounts(): ChartOfAccount[] {
    const q = this.searchTerm.trim().toLowerCase();
    return this.accounts.filter((a) => {
      const matchType = this.selectedType === 'all' || a.account_type.toLowerCase() === this.selectedType;
      const matchText =
        !q ||
        a.account_code.toLowerCase().includes(q) ||
        a.account_name.toLowerCase().includes(q) ||
        String(a.name_ar || '').toLowerCase().includes(q) ||
        String(a.system_role_key || '').toLowerCase().includes(q);
      return matchType && matchText;
    });
  }

  parentName(parentId?: number | null): string {
    if (!parentId) return '—';
    const found = this.accounts.find((a) => a.id === parentId);
    return found ? `${found.account_code} ${found.account_name}` : `#${parentId}`;
  }

  balanceFor(accountId: number): number {
    return this.balanceByAccountId[accountId] ?? 0;
  }

  async loadAccounts(): Promise<void> {
    this.isLoading = true;
    try {
      const [res, tbRes] = await Promise.all([
        firstValueFrom(this.coaService.list(this.orgId)),
        firstValueFrom(this.accountingService.getTrialBalance(this.orgId)).catch(() => null),
      ]);
      this.accounts = res?.data ?? [];
      const nextMap: Record<number, number> = {};
      for (const row of tbRes?.data?.rows ?? []) {
        nextMap[row.account_id] = Number(row.net_balance) || 0;
      }
      this.balanceByAccountId = nextMap;
    } catch (err: any) {
      this.toasty.error(err?.error?.message || 'Failed to load chart of accounts');
    } finally {
      this.isLoading = false;
    }
  }

  openCreate(): void {
    this.editingAccount = null;
    this.form.reset({
      account_code: '',
      account_name: '',
      account_type: 'revenue',
      parent_account_id: null,
      is_active: true,
    });
    this.showForm = true;
  }

  openEdit(acc: ChartOfAccount): void {
    this.editingAccount = acc;
    this.form.reset({
      account_code: acc.account_code,
      account_name: acc.account_name,
      account_type: acc.account_type,
      parent_account_id: acc.parent_account_id ?? null,
      is_active: acc.is_active,
    });
    this.showForm = true;
  }

  closeForm(): void {
    this.showForm = false;
    this.editingAccount = null;
  }

  async saveAccount(): Promise<void> {
    if (this.form.invalid || this.isSaving) return;
    this.isSaving = true;
    try {
      const payload = {
        account_code: String(this.form.value.account_code || '').trim(),
        account_name: String(this.form.value.account_name || '').trim(),
        account_type: String(this.form.value.account_type || 'asset'),
        parent_account_id: this.form.value.parent_account_id ?? null,
        is_active: !!this.form.value.is_active,
      };
      if (this.editingAccount) {
        await firstValueFrom(this.coaService.update(this.orgId, this.editingAccount.id, payload));
        this.toasty.success('Account updated');
      } else {
        await firstValueFrom(this.coaService.create(this.orgId, payload));
        this.toasty.success('Account created');
      }
      this.closeForm();
      await this.loadAccounts();
    } catch (err: any) {
      this.toasty.error(err?.error?.message || 'Failed to save account');
    } finally {
      this.isSaving = false;
    }
  }
}
