import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { firstValueFrom } from 'rxjs';
import {
  AccountingV1Service,
  CostCenterOutput,
  CreateJournalEntryInput,
  JournalEntryOutput,
  JournalLineInput,
} from '../../../../core/services/accounting-v1.service';
import {
  ChartOfAccount,
  ChartOfAccountsService,
} from '../../../../core/services/chart-of-accounts.service';

@Component({
  selector: 'app-journal-entries',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <section class="min-h-screen bg-slate-50/70 p-4 sm:p-6">
      <div class="mx-auto max-w-7xl space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <h1 class="text-2xl font-bold text-slate-900">Journal Entries</h1>
            <p class="text-sm text-slate-500">Double-entry general ledger register with balanced multi-line posting</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <a routerLink="../chart-of-accounts" class="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              Chart of Accounts
            </a>
            <a routerLink="../trial-balance" class="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              Trial Balance
            </a>
            <a routerLink="../gl-mappings" class="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              GL Mappings
            </a>
            <button
              type="button"
              data-testid="btn-new-journal-entry"
              (click)="openDrawer()"
              class="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90"
            >
              + New Journal Entry
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div>
            <label class="mb-1 block text-xs font-semibold text-slate-600">Source Type</label>
            <select
              [(ngModel)]="selectedReferenceType"
              data-testid="filter-je-ref-type"
              class="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="">All Sources</option>
              <option value="manual">Manual</option>
              <option value="shift_close">POS Shift Close</option>
              <option value="opening">Opening Balance</option>
            </select>
          </div>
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
            data-testid="btn-filter-je"
            (click)="fetchJournalEntries()"
            class="rounded-lg border border-slate-300 bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-200"
          >
            Apply
          </button>
        </div>

        <div class="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div *ngIf="isLoading" class="p-8 text-center text-sm text-slate-500">Loading journal register...</div>
          <div *ngIf="!isLoading && journalEntries.length === 0" class="p-8 text-center text-sm text-slate-500">
            No journal entries found for the selected filter.
          </div>
          <table *ngIf="!isLoading && journalEntries.length > 0" class="min-w-full divide-y divide-slate-200 text-sm">
            <thead class="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th class="px-4 py-3 text-left">Entry #</th>
                <th class="px-4 py-3 text-left">Date</th>
                <th class="px-4 py-3 text-left">Source</th>
                <th class="px-4 py-3 text-left">Memo</th>
                <th class="px-4 py-3 text-right">Debit</th>
                <th class="px-4 py-3 text-right">Credit</th>
                <th class="px-4 py-3 text-right">Lines</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <ng-container *ngFor="let entry of journalEntries">
                <tr class="hover:bg-slate-50/70">
                  <td class="px-4 py-3 font-mono text-xs font-semibold text-slate-900">{{ entry.entry_number }}</td>
                  <td class="px-4 py-3 text-slate-600">{{ entry.posting_date }}</td>
                  <td class="px-4 py-3">
                    <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold capitalize text-slate-700">
                      {{ entry.reference_type || 'manual' }}
                    </span>
                  </td>
                  <td class="px-4 py-3 text-slate-700">{{ entry.memo || '—' }}</td>
                  <td class="px-4 py-3 text-right font-mono font-medium text-slate-900">{{ entry.total_debit | number:'1.2-2' }}</td>
                  <td class="px-4 py-3 text-right font-mono font-medium text-slate-900">{{ entry.total_credit | number:'1.2-2' }}</td>
                  <td class="px-4 py-3 text-right">
                    <button
                      type="button"
                      (click)="toggleExpand(entry.id)"
                      class="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {{ expandedEntryId === entry.id ? 'Hide' : 'Lines (' + (entry.lines.length || 0) + ')' }}
                    </button>
                  </td>
                </tr>
                <tr *ngIf="expandedEntryId === entry.id" class="bg-slate-50/80">
                  <td colspan="7" class="px-6 py-3">
                    <table class="min-w-full text-xs">
                      <thead>
                        <tr class="border-b border-slate-200 text-slate-500">
                          <th class="py-1.5 text-left">Account</th>
                          <th class="py-1.5 text-left">Line Memo</th>
                          <th class="py-1.5 text-right">Debit</th>
                          <th class="py-1.5 text-right">Credit</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr *ngFor="let line of entry.lines" class="border-b border-slate-100 last:border-0">
                          <td class="py-1.5 font-medium text-slate-800">{{ line.account_code }} — {{ line.account_name }}</td>
                          <td class="py-1.5 text-slate-500">{{ line.memo || '—' }}</td>
                          <td class="py-1.5 text-right font-mono">{{ line.debit | number:'1.2-2' }}</td>
                          <td class="py-1.5 text-right font-mono">{{ line.credit | number:'1.2-2' }}</td>
                        </tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
              </ng-container>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Slide-Over Journal Entry Drawer -->
      <div *ngIf="isDrawerOpen" class="fixed inset-0 z-50 flex justify-end bg-slate-900/40" data-testid="je-form-drawer">
        <div class="flex h-full w-full max-w-2xl flex-col bg-white shadow-xl">
          <div class="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div>
              <h3 class="text-lg font-semibold text-slate-900">New Double-Entry Journal</h3>
              <p class="text-xs text-slate-500">Debits must equal Credits before posting</p>
            </div>
            <button type="button" (click)="closeDrawer()" class="text-sm text-slate-500 hover:text-slate-800">Close</button>
          </div>

          <div class="flex-1 space-y-4 overflow-y-auto p-6">
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label class="mb-1 block text-xs font-semibold text-slate-700">Posting Date</label>
                <input type="date" [(ngModel)]="newEntryForm.posting_date" class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
              </div>
              <div>
                <label class="mb-1 block text-xs font-semibold text-slate-700">Source Type</label>
                <select [(ngModel)]="newEntryForm.reference_type" class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
                  <option value="manual">Manual Adjustment</option>
                  <option value="opening">Opening Balance</option>
                </select>
              </div>
              <div>
                <label class="mb-1 block text-xs font-semibold text-slate-700">Entry Number (Optional)</label>
                <input type="text" [(ngModel)]="newEntryForm.entry_number" placeholder="Auto-generated" class="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm" />
              </div>
            </div>

            <div>
              <label class="mb-1 block text-xs font-semibold text-slate-700">Journal Memo</label>
              <input type="text" [(ngModel)]="newEntryForm.memo" placeholder="e.g., Monthly rent accrual or opening cash" class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            </div>

            <div class="space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold uppercase tracking-wide text-slate-600">Journal Lines</span>
                <button
                  type="button"
                  data-testid="btn-add-je-line"
                  (click)="addLine()"
                  class="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  + Add Line
                </button>
              </div>

              <div *ngFor="let line of newEntryLines; let i = index" class="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-200 p-2.5">
                <div class="col-span-5">
                  <select [(ngModel)]="line.account_id" class="w-full rounded border border-slate-200 px-2 py-1.5 text-xs">
                    <option [ngValue]="0">Select Account...</option>
                    <option *ngFor="let acc of activeAccounts" [ngValue]="acc.id">
                      {{ acc.account_code }} — {{ acc.account_name }}
                    </option>
                  </select>
                </div>
                <div class="col-span-2">
                  <select [(ngModel)]="line.cost_center_id" class="w-full rounded border border-slate-200 px-2 py-1.5 text-xs">
                    <option [ngValue]="null">No Cost Ctr</option>
                    <option *ngFor="let cc of costCenters" [ngValue]="cc.id">{{ cc.code }}</option>
                  </select>
                </div>
                <div class="col-span-2">
                  <input type="number" step="0.01" min="0" [(ngModel)]="line.debit" placeholder="Debit" class="w-full rounded border border-slate-200 px-2 py-1.5 text-right font-mono text-xs" />
                </div>
                <div class="col-span-2">
                  <input type="number" step="0.01" min="0" [(ngModel)]="line.credit" placeholder="Credit" class="w-full rounded border border-slate-200 px-2 py-1.5 text-right font-mono text-xs" />
                </div>
                <div class="col-span-1 text-right">
                  <button
                    *ngIf="newEntryLines.length > 2"
                    type="button"
                    (click)="removeLineAt(i)"
                    class="text-xs font-semibold text-rose-600 hover:text-rose-800"
                  >
                    X
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="border-t border-slate-200 bg-slate-50 px-6 py-4">
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div class="space-x-4 font-mono text-slate-700">
                <span>Debits: <strong>{{ (totalDebitCents / 100) | number:'1.2-2' }}</strong></span>
                <span>Credits: <strong>{{ (totalCreditCents / 100) | number:'1.2-2' }}</strong></span>
              </div>
              <span
                data-testid="je-balance-pill"
                [ngClass]="isBalanced ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'"
                class="rounded-full px-3 py-1 font-semibold"
              >
                {{ isBalanced ? 'Balanced' : ('Out of balance by ' + (Math.abs(diffCents) / 100).toFixed(2)) }}
              </span>
            </div>
            <div class="flex justify-end gap-2">
              <button type="button" (click)="closeDrawer()" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-700">
                Cancel
              </button>
              <button
                type="button"
                data-testid="btn-post-journal-entry"
                [disabled]="!isBalanced || !hasValidLines || isSaving"
                (click)="submitEntry()"
                class="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white disabled:opacity-40"
              >
                {{ isSaving ? 'Posting...' : 'Post Journal Entry' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  `,
})
export class JournalEntriesComponent implements OnInit {
  private readonly accountingService = inject(AccountingV1Service);
  private readonly coaService = inject(ChartOfAccountsService);
  private readonly toasty = inject(ToastrService);
  protected readonly Math = Math;

  journalEntries: JournalEntryOutput[] = [];
  activeAccounts: ChartOfAccount[] = [];
  costCenters: CostCenterOutput[] = [];
  expandedEntryId: number | null = null;
  isLoading = false;
  selectedReferenceType = '';
  dateFrom = '';
  dateTo = '';
  isDrawerOpen = false;
  isSaving = false;
  orgId = 1;

  newEntryForm = {
    posting_date: new Date().toISOString().slice(0, 10),
    reference_type: 'manual',
    entry_number: '',
    memo: '',
  };

  newEntryLines: JournalLineInput[] = [
    { account_id: 0, cost_center_id: null, debit: 0, credit: 0, memo: '' },
    { account_id: 0, cost_center_id: null, debit: 0, credit: 0, memo: '' },
  ];

  ngOnInit(): void {
    const storedOrg = Number(localStorage.getItem('organization_id') || '1');
    this.orgId = Number.isInteger(storedOrg) && storedOrg > 0 ? storedOrg : 1;
    void this.loadDependencies();
    this.fetchJournalEntries();
  }

  async loadDependencies(): Promise<void> {
    try {
      const [coaRes, ccRes] = await Promise.all([
        firstValueFrom(this.coaService.list(this.orgId, true)),
        firstValueFrom(this.accountingService.listCostCenters(this.orgId, true)),
      ]);
      this.activeAccounts = coaRes?.data ?? [];
      this.costCenters = ccRes?.data ?? [];
    } catch {
      // Non-blocking: journal register still renders
    }
  }

  fetchJournalEntries(): void {
    this.isLoading = true;
    this.accountingService
      .listJournalEntries(this.orgId, {
        reference_type: this.selectedReferenceType || undefined,
        date_from: this.dateFrom || undefined,
        date_to: this.dateTo || undefined,
      })
      .subscribe({
        next: (res) => {
          this.journalEntries = res?.data ?? [];
          this.isLoading = false;
        },
        error: (err) => {
          this.toasty.error(err?.error?.message || 'Failed to load journal entries');
          this.isLoading = false;
        },
      });
  }

  toggleExpand(entryId: number): void {
    this.expandedEntryId = this.expandedEntryId === entryId ? null : entryId;
  }

  openDrawer(): void {
    this.newEntryForm = {
      posting_date: new Date().toISOString().slice(0, 10),
      reference_type: 'manual',
      entry_number: '',
      memo: '',
    };
    this.newEntryLines = [
      { account_id: 0, cost_center_id: null, debit: 0, credit: 0, memo: '' },
      { account_id: 0, cost_center_id: null, debit: 0, credit: 0, memo: '' },
    ];
    this.isDrawerOpen = true;
  }

  closeDrawer(): void {
    this.isDrawerOpen = false;
  }

  addLine(): void {
    this.newEntryLines.push({ account_id: 0, cost_center_id: null, debit: 0, credit: 0, memo: '' });
  }

  removeLineAt(index: number): void {
    if (this.newEntryLines.length > 2) {
      this.newEntryLines.splice(index, 1);
    }
  }

  get totalDebitCents(): number {
    return this.newEntryLines.reduce((acc, line) => acc + Math.round((Number(line.debit) || 0) * 100), 0);
  }

  get totalCreditCents(): number {
    return this.newEntryLines.reduce((acc, line) => acc + Math.round((Number(line.credit) || 0) * 100), 0);
  }

  get diffCents(): number {
    return this.totalDebitCents - this.totalCreditCents;
  }

  get isBalanced(): boolean {
    return this.totalDebitCents > 0 && this.diffCents === 0;
  }

  get hasValidLines(): boolean {
    return (
      this.newEntryLines.length >= 2 &&
      this.newEntryLines.every(
        (line) => Number(line.account_id) > 0 && ((Number(line.debit) || 0) > 0 || (Number(line.credit) || 0) > 0)
      )
    );
  }

  submitEntry(): void {
    if (!this.isBalanced || !this.hasValidLines || this.isSaving) return;
    this.isSaving = true;
    const payload: CreateJournalEntryInput = {
      posting_date: this.newEntryForm.posting_date,
      reference_type: this.newEntryForm.reference_type,
      entry_number: this.newEntryForm.entry_number || undefined,
      memo: this.newEntryForm.memo,
      lines: this.newEntryLines.map((l) => ({
        account_id: Number(l.account_id),
        cost_center_id: l.cost_center_id ? Number(l.cost_center_id) : null,
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        memo: l.memo || '',
      })),
    };

    this.accountingService.createJournalEntry(this.orgId, payload).subscribe({
      next: () => {
        this.isSaving = false;
        this.isDrawerOpen = false;
        this.toasty.success('Journal entry posted');
        this.fetchJournalEntries();
      },
      error: (err) => {
        this.isSaving = false;
        this.toasty.error(err?.error?.message || 'Failed to post journal entry');
      },
    });
  }
}
