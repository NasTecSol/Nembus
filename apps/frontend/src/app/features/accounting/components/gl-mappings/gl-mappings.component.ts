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
import {
  GlAccountMapping,
  GlAccountMappingsService,
} from '../../../../core/services/gl-account-mappings.service';
import { AccountingV1Service } from '../../../../core/services/accounting-v1.service';

@Component({
  selector: 'app-gl-mappings',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterModule],
  template: `
    <section class="animate-fade-in">
      <div class="container px-3 py-2">
        <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-2xl font-bold tracking-tight text-slate-900" data-testid="gl-mappings-title">
              GL Account Mappings
            </h2>
            <p class="text-sm text-slate-500">
              Map POS, AP, AR, VAT, and inventory posting dimensions to your Chart of Accounts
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
              routerLink="/accounting/chart-of-accounts"
              data-testid="link-coa"
              class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Back to Chart of Accounts
            </a>
          </div>
        </div>

        <!-- Add Mapping Form -->
        <div class="dashboard-card mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 class="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-600">Add / Update Mapping</h3>
          <form [formGroup]="form" (ngSubmit)="saveMapping()" class="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-600">Mapping Type</label>
              <select formControlName="mapping_type" data-testid="select-mapping-type"
                class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <option *ngFor="let mt of mappingTypes" [value]="mt">{{ mt }}</option>
              </select>
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-600">Store ID (blank = Org default)</label>
              <input type="number" formControlName="store_id" data-testid="input-mapping-store-id" placeholder="All stores"
                class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-600">GL Account</label>
              <select formControlName="gl_account_id" data-testid="select-gl-account"
                class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <option [ngValue]="null">Select account...</option>
                <option *ngFor="let a of accounts" [ngValue]="a.id">{{ a.account_code }} — {{ a.account_name }}</option>
              </select>
            </div>
            <div class="flex items-end">
              <button type="submit" data-testid="btn-save-mapping" [disabled]="form.invalid || isSaving"
                class="w-full rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
                {{ isSaving ? 'Saving...' : 'Save Mapping' }}
              </button>
            </div>
          </form>
        </div>

        <!-- Mappings Table -->
        <div class="dashboard-card mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" data-testid="gl-mappings-table">
          <table class="min-w-full divide-y divide-slate-100 text-sm">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Mapping Type</th>
                <th class="px-4 py-3">Scope</th>
                <th class="px-4 py-3">GL Account</th>
                <th class="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let m of mappings" class="hover:bg-slate-50" [attr.data-testid]="'mapping-row-' + m.mapping_type">
                <td class="px-4 py-3 font-mono font-semibold text-slate-800">{{ m.mapping_type }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ m.store_id ? 'Store #' + m.store_id : 'Org Default' }}</td>
                <td class="px-4 py-3 font-medium text-slate-900">{{ accountLabel(m.gl_account_id) }}</td>
                <td class="px-4 py-3 text-right">
                  <button type="button" (click)="deleteMapping(m.id)"
                    class="rounded-lg border border-red-200 px-3 py-1 text-xs font-medium text-red-600 hover:bg-red-50">
                    Delete
                  </button>
                </td>
              </tr>
              <tr *ngIf="mappings.length === 0">
                <td colspan="4" class="px-4 py-8 text-center text-sm text-slate-500">
                  No GL account mappings configured yet.
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Live Shift Close -> GL Journal Posting Preview -->
        <div class="dashboard-card rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 shadow-sm" data-testid="journal-preview-card">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-bold text-slate-900">Shift Close → GL Journal Integration</h3>
              <p class="mt-0.5 text-xs text-slate-600">
                Uses your org GL mappings to post a balanced double-entry journal for a 115.00 SAR cash sale (100.00 net + 15.00 VAT 15%).
              </p>
            </div>
            <div class="flex items-center gap-2">
              <span *ngIf="lastPostedEntryNumber" class="rounded-full bg-emerald-100 px-3 py-1 font-mono text-xs font-semibold text-emerald-800">
                Posted {{ lastPostedEntryNumber }}
              </span>
              <button
                type="button"
                data-testid="btn-post-shift-journal"
                [disabled]="isPostingShift"
                (click)="postSampleShiftJournal()"
                class="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
              >
                {{ isPostingShift ? 'Posting...' : 'Post Sample Shift Journal' }}
              </button>
            </div>
          </div>
          <div class="mt-3 overflow-x-auto rounded-lg border border-amber-200 bg-white">
            <table class="min-w-full divide-y divide-slate-100 text-xs">
              <thead class="bg-slate-50 text-left font-semibold text-slate-600">
                <tr>
                  <th class="px-3 py-2">Mapping</th>
                  <th class="px-3 py-2">Account</th>
                  <th class="px-3 py-2 text-right">Debit (SAR)</th>
                  <th class="px-3 py-2 text-right">Credit (SAR)</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <tr>
                  <td class="px-3 py-2 font-mono">cash</td>
                  <td class="px-3 py-2">{{ mappedAccountLabel('cash') }}</td>
                  <td class="px-3 py-2 text-right font-mono">115.00</td>
                  <td class="px-3 py-2 text-right font-mono">0.00</td>
                </tr>
                <tr>
                  <td class="px-3 py-2 font-mono">sales_revenue</td>
                  <td class="px-3 py-2">{{ mappedAccountLabel('sales_revenue') }}</td>
                  <td class="px-3 py-2 text-right font-mono">0.00</td>
                  <td class="px-3 py-2 text-right font-mono">100.00</td>
                </tr>
                <tr>
                  <td class="px-3 py-2 font-mono">vat_payable</td>
                  <td class="px-3 py-2">{{ mappedAccountLabel('vat_payable') }}</td>
                  <td class="px-3 py-2 text-right font-mono">0.00</td>
                  <td class="px-3 py-2 text-right font-mono">15.00</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  `,
})
export class GlMappingsComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly coaService = inject(ChartOfAccountsService);
  private readonly mappingService = inject(GlAccountMappingsService);
  private readonly accountingService = inject(AccountingV1Service);
  private readonly toasty = inject(ToastrService);

  accounts: ChartOfAccount[] = [];
  mappings: GlAccountMapping[] = [];
  isSaving = false;
  isPostingShift = false;
  lastPostedEntryNumber = '';
  orgId = 1;

  readonly mappingTypes = [
    'cash',
    'card_clearing',
    'ar',
    'ap',
    'sales_revenue',
    'cogs',
    'inventory',
    'vat_payable',
  ];

  form = this.fb.group({
    mapping_type: ['sales_revenue', Validators.required],
    store_id: [null as number | null],
    gl_account_id: [null as number | null, Validators.required],
  });

  ngOnInit(): void {
    const storedOrg = Number(localStorage.getItem('organization_id') || '1');
    this.orgId = Number.isInteger(storedOrg) && storedOrg > 0 ? storedOrg : 1;
    void this.loadAll();
  }

  async loadAll(): Promise<void> {
    try {
      const [coaRes, mapRes] = await Promise.all([
        firstValueFrom(this.coaService.list(this.orgId)),
        firstValueFrom(this.mappingService.list(this.orgId)),
      ]);
      this.accounts = coaRes?.data ?? [];
      this.mappings = mapRes?.data ?? [];
    } catch (err: any) {
      this.toasty.error(err?.error?.message || 'Failed to load GL mappings');
    }
  }

  accountLabel(id: number): string {
    const a = this.accounts.find((x) => x.id === id);
    return a ? `${a.account_code} — ${a.account_name}` : `Account #${id}`;
  }

  mappedAccountLabel(type: string): string {
    const m = this.mappings.find((x) => x.mapping_type === type);
    return m ? this.accountLabel(m.gl_account_id) : 'Unmapped';
  }

  async saveMapping(): Promise<void> {
    if (this.form.invalid || this.isSaving) return;
    this.isSaving = true;
    try {
      const payload = {
        mapping_type: String(this.form.value.mapping_type),
        store_id: this.form.value.store_id ? Number(this.form.value.store_id) : null,
        gl_account_id: Number(this.form.value.gl_account_id),
      };
      await firstValueFrom(this.mappingService.create(this.orgId, payload));
      this.toasty.success('GL mapping saved');
      await this.loadAll();
    } catch (err: any) {
      this.toasty.error(err?.error?.message || 'Failed to save GL mapping');
    } finally {
      this.isSaving = false;
    }
  }

  async deleteMapping(id: number): Promise<void> {
    try {
      await firstValueFrom(this.mappingService.delete(this.orgId, id));
      this.toasty.info('GL mapping removed');
      await this.loadAll();
    } catch (err: any) {
      this.toasty.error(err?.error?.message || 'Failed to delete GL mapping');
    }
  }

  async postSampleShiftJournal(): Promise<void> {
    if (this.isPostingShift) return;
    this.isPostingShift = true;
    try {
      const shiftId = `sample-shift-${new Date().toISOString().slice(0, 10)}`;
      const res = await firstValueFrom(
        this.accountingService.postShiftCloseJournal(this.orgId, {
          shift_id: shiftId,
          posting_date: new Date().toISOString().slice(0, 10),
          cash_total: 115.0,
          card_total: 0,
          net_sales: 100.0,
          vat_total: 15.0,
          memo: 'Sample POS Shift Close GL posting',
        })
      );
      this.lastPostedEntryNumber = res?.data?.entry_number || 'OK';
      this.toasty.success(`Posted shift close journal ${this.lastPostedEntryNumber}`);
    } catch (err: any) {
      this.toasty.error(err?.error?.message || 'Failed to post shift journal (verify cash, sales_revenue, and vat_payable mappings exist)');
    } finally {
      this.isPostingShift = false;
    }
  }
}
