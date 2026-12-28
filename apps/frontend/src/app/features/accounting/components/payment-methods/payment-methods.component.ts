import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { PaymentMethodsService, TenantPaymentMethod } from '../../../../core/services/payment-methods.service';

@Component({
  selector: 'app-payment-methods',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
  <section class="animate-fade-in">
    <div class="container px-3 py-2">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-2xl font-bold tracking-tight text-slate-900" data-testid="payment-methods-title">Payment Methods</h2>
          <p class="text-sm text-slate-500">Activate instruments/gateways and review linked clearing accounts. Gateway credentials are masked.</p>
        </div>
        <div class="flex gap-2">
          <a routerLink="/accounting/chart-of-accounts" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700">Chart of Accounts</a>
          <a routerLink="/accounting/tax-categories" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700">Tax Categories</a>
        </div>
      </div>

      <div *ngIf="isLoading" class="py-10 text-center text-sm text-slate-500">Loading payment methods...</div>

      <div *ngIf="!isLoading" class="dashboard-card overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="payment-methods-table">
          <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th class="px-4 py-3">Code</th>
              <th class="px-4 py-3">Name</th>
              <th class="px-4 py-3">Kind / Provider</th>
              <th class="px-4 py-3">Clearing Account</th>
              <th class="px-4 py-3">Gateway Config</th>
              <th class="px-4 py-3">Origin</th>
              <th class="px-4 py-3">Enabled</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr *ngFor="let m of methods" class="hover:bg-slate-50" [attr.data-testid]="'pm-row-' + m.code">
              <td class="px-4 py-3 font-mono font-semibold text-slate-800">{{ m.code }}</td>
              <td class="px-4 py-3 font-medium text-slate-900">{{ m.name }}</td>
              <td class="px-4 py-3 text-xs">
                <span class="rounded-full px-2 py-0.5 font-semibold" [class.bg-blue-50]="m.method_kind === 'gateway'" [class.text-blue-700]="m.method_kind === 'gateway'" [class.bg-slate-100]="m.method_kind !== 'gateway'" [class.text-slate-700]="m.method_kind !== 'gateway'">{{ m.method_kind }}</span>
                <span class="ml-1 text-slate-500">{{ m.provider }}</span>
              </td>
              <td class="px-4 py-3 text-xs">
                <span *ngIf="m.clearing_gl_role_key" class="rounded bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700">{{ m.clearing_gl_role_key }}</span>
                <span *ngIf="m.clearing_account_id" class="ml-1 text-slate-500">#{{ m.clearing_account_id }}</span>
                <span *ngIf="!m.clearing_gl_role_key && !m.clearing_account_id" class="text-slate-400">—</span>
              </td>
              <td class="px-4 py-3 text-xs text-slate-500">
                <span *ngIf="m.method_kind === 'gateway'">{{ maskedConfig(m) }}</span>
                <span *ngIf="m.method_kind !== 'gateway'" class="text-slate-400">n/a</span>
              </td>
              <td class="px-4 py-3 text-xs text-slate-500">{{ m.catalog_origin || '—' }}<span *ngIf="m.is_customized" class="ml-1 text-amber-700">(custom)</span></td>
              <td class="px-4 py-3">
                <button type="button" (click)="toggle(m)" [attr.data-testid]="'pm-toggle-' + m.code"
                  class="relative inline-flex h-6 w-11 items-center rounded-full transition-colors"
                  [class.bg-emerald-500]="m.is_enabled" [class.bg-slate-300]="!m.is_enabled">
                  <span class="inline-block h-4 w-4 transform rounded-full bg-white transition-transform" [class.translate-x-6]="m.is_enabled" [class.translate-x-1]="!m.is_enabled"></span>
                </button>
              </td>
            </tr>
            <tr *ngIf="methods.length === 0">
              <td colspan="7" class="px-4 py-10 text-center text-sm text-slate-500">
                No payment methods found. Provision a tenant with a LocalePack (SA/PK) to seed defaults.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="mt-3 text-xs text-slate-500">Gateways are disabled by default for safety. Enabling a gateway requires valid provider credentials configured server-side.</p>
    </div>
  </section>
  `,
})
export class PaymentMethodsComponent implements OnInit {
  private readonly svc = inject(PaymentMethodsService);
  private readonly toasty = inject(ToastrService);
  methods: TenantPaymentMethod[] = [];
  isLoading = false;
  orgId = 1;

  ngOnInit(): void {
    const storedOrg = Number(localStorage.getItem('organization_id') || '1');
    this.orgId = Number.isInteger(storedOrg) && storedOrg > 0 ? storedOrg : 1;
    void this.load();
  }

  async load(): Promise<void> {
    this.isLoading = true;
    try {
      const res = await firstValueFrom(this.svc.list(this.orgId));
      this.methods = res?.data ?? [];
    } catch {
      this.methods = [];
      this.toasty.error('Failed to load payment methods');
    } finally {
      this.isLoading = false;
    }
  }

  maskedConfig(m: TenantPaymentMethod): string {
    const cfg = m.config || {};
    const keys = Object.keys(cfg);
    if (keys.length === 0) return 'credentials not set';
    return keys.map((k) => `${k}: ****`).join(', ');
  }

  async toggle(m: TenantPaymentMethod): Promise<void> {
    const next = !m.is_enabled;
    try {
      await firstValueFrom(this.svc.update(this.orgId, m.id, { is_enabled: next }));
      m.is_enabled = next;
      this.toasty.success(`${m.name} ${next ? 'enabled' : 'disabled'}`);
    } catch (e: any) {
      this.toasty.error(e?.error?.message || 'Failed to update payment method');
    }
  }
}
