import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import {
  PackUpgradePlan,
  PackUpgradeResult,
  PackUpgradeService,
} from '../../../../core/services/pack-upgrade.service';

@Component({
  selector: 'app-pack-upgrades',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, ...ERP_UI_KIT],
  template: `
    <app-erp-page-shell
      title="Locale & SAP Pack Upgrades"
      subtitle="Preview and apply the latest published LocalePack and opt-in SAP IntegrationPack changes without touching customized rows or historical tax rates."
    >
      <div actions class="flex flex-wrap items-center gap-2">
        <input
          type="text"
          [(ngModel)]="localePackCode"
          name="localePackCode"
          placeholder="Locale pack code (optional)"
          class="w-44 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          data-testid="pack-upgrade-locale-code"
        />
        <button
          type="button"
          (click)="loadPreview()"
          [disabled]="loading || applying"
          class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"
          data-testid="pack-upgrade-refresh"
        >
          Refresh preview
        </button>
        <button
          type="button"
          (click)="applyUpgrade()"
          [disabled]="applying || loading || !plan || plan.up_to_date"
          class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          data-testid="pack-upgrade-apply"
        >
          {{ applying ? 'Applying...' : 'Apply upgrade' }}
        </button>
      </div>

      <div filters class="flex flex-wrap items-center gap-3 text-sm text-slate-600">
        <span class="font-semibold text-slate-700">Non-destructive upgrade rules:</span>
        <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">is_customized rows preserved</span>
        <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">historical tax rates untouched</span>
        <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">gateways disabled by default</span>
        <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">SAP opt-in only</span>
      </div>

      <div
        *ngIf="error"
        class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        data-testid="pack-upgrade-error"
      >
        {{ error }}
      </div>

      <div
        *ngIf="result"
        class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        data-testid="pack-upgrade-result"
      >
        <div class="font-semibold">Upgrade applied — pack version {{ result.locale_pack_version }}</div>
        <div class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-emerald-700">
          <span>Accounts added: {{ result.accounts_inserted }}</span>
          <span>Tax categories added: {{ result.tax_categories_inserted }}</span>
          <span>Tax components added: {{ result.tax_components_inserted }}</span>
          <span>Payment methods added: {{ result.payment_methods_inserted }}</span>
          <span>SAP sync scopes added: {{ result.sap_sync_scopes_inserted }}</span>
          <span>SAP policies added: {{ result.sap_policies_inserted }}</span>
          <span>Accounts backfilled: {{ result.accounts_backfilled }}</span>
          <span>Tax categories backfilled: {{ result.tax_categories_backfilled }}</span>
          <span>Customized preserved: {{ result.customized_preserved }}</span>
          <span>Historical rates preserved: {{ result.historical_rates_preserved }}</span>
          <span class="font-mono">hash: {{ result.content_hash }}</span>
        </div>
      </div>

      <div *ngIf="loading" class="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading pack upgrade preview...
      </div>

      <ng-container *ngIf="!loading && plan as p">
        <section class="grid gap-4 md:grid-cols-4" data-testid="pack-upgrade-summary">
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Locale Pack</div>
            <div class="mt-2 text-lg font-bold text-slate-900">{{ p.locale_pack_name || p.locale_pack_code }}</div>
            <div class="text-xs text-slate-500">{{ p.locale_pack_code }} · {{ p.country_code }}</div>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Version</div>
            <div class="mt-2 text-lg font-bold text-slate-900">
              {{ p.current_version || 'unversioned' }} <span class="text-slate-400">→</span> {{ p.latest_version }}
            </div>
            <div class="mt-1">
              <app-erp-status-pill
                [status]="p.up_to_date ? 'up to date' : 'upgrade available'"
                [tone]="p.up_to_date ? 'success' : 'warning'"
              ></app-erp-status-pill>
            </div>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Content hash</div>
            <div class="mt-2 break-all font-mono text-[11px] text-slate-600">{{ p.current_content_hash || '—' }}</div>
            <div class="break-all font-mono text-[11px] text-slate-900">{{ p.latest_content_hash }}</div>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">SAP IntegrationPack</div>
            <div class="mt-2">
              <app-erp-status-pill
                [status]="p.sap_entitled ? 'entitled' : 'not entitled'"
                [tone]="p.sap_entitled ? 'info' : 'neutral'"
              ></app-erp-status-pill>
            </div>
            <div class="mt-1 text-xs text-slate-500">
              SAP scopes: {{ p.added_sap_sync_scopes.length }} · policies: {{ p.added_sap_policies.length }}
            </div>
          </div>
        </section>

        <div
          *ngIf="p.up_to_date && !hasAnyAdditions(p)"
          class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          data-testid="pack-upgrade-noop"
        >
          Tenant is already on the latest published LocalePack release. No additions are pending.
        </div>

        <app-erp-table-card
          [empty]="p.added_accounts.length === 0 && p.backfill_accounts.length === 0"
          emptyTitle="No chart-of-accounts changes"
          emptyDescription="Every statutory account in the latest LocalePack already exists in the tenant chart of accounts."
        >
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="pack-upgrade-accounts-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Code</th>
                <th class="px-4 py-3">Account</th>
                <th class="px-4 py-3">Type</th>
                <th class="px-4 py-3">System role key</th>
                <th class="px-4 py-3">Labels</th>
                <th class="px-4 py-3">Change</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let acc of p.added_accounts" [attr.data-testid]="'pack-account-add-' + acc.code">
                <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ acc.code }}</td>
                <td class="px-4 py-3 font-medium text-slate-900">{{ acc.name }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ acc.type }}</td>
                <td class="px-4 py-3 font-mono text-xs text-slate-600">{{ acc.system_role_key || '—' }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">
                  <span *ngIf="acc.labels?.['ar']">AR: {{ acc.labels?.['ar'] }}</span>
                  <span *ngIf="acc.labels?.['en']" class="ml-2">EN: {{ acc.labels?.['en'] }}</span>
                </td>
                <td class="px-4 py-3">
                  <app-erp-status-pill status="added" tone="success"></app-erp-status-pill>
                </td>
              </tr>
              <tr *ngFor="let code of p.backfill_accounts" [attr.data-testid]="'pack-account-backfill-' + code">
                <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ code }}</td>
                <td class="px-4 py-3 text-xs text-slate-600" colspan="3">Backfill role key / multilingual labels on existing row</td>
                <td class="px-4 py-3 text-xs text-slate-600">—</td>
                <td class="px-4 py-3">
                  <app-erp-status-pill status="backfill" tone="info"></app-erp-status-pill>
                </td>
              </tr>
            </tbody>
          </table>
        </app-erp-table-card>

        <app-erp-table-card
          [empty]="p.added_tax_categories.length === 0 && p.added_tax_components.length === 0"
          emptyTitle="No tax changes"
          emptyDescription="All statutory tax categories and stacked components are already present."
        >
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="pack-upgrade-tax-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Tax / Component</th>
                <th class="px-4 py-3">Code</th>
                <th class="px-4 py-3">Rate %</th>
                <th class="px-4 py-3">Compliance</th>
                <th class="px-4 py-3">Components</th>
                <th class="px-4 py-3">Change</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let tc of p.added_tax_categories" [attr.data-testid]="'pack-tax-add-' + tc.code">
                <td class="px-4 py-3 font-medium text-slate-900">{{ tc.name }}</td>
                <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ tc.code }}</td>
                <td class="px-4 py-3 text-xs text-slate-700">{{ tc.tax_rate | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ tc.compliance_code || '—' }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">
                  <span *ngFor="let comp of tc.components || []" class="mr-2 whitespace-nowrap">
                    {{ comp.code }} ({{ comp.rate | number:'1.2-2' }}%)
                  </span>
                  <span *ngIf="!(tc.components?.length)">—</span>
                </td>
                <td class="px-4 py-3">
                  <app-erp-status-pill status="added" tone="success"></app-erp-status-pill>
                </td>
              </tr>
              <tr *ngFor="let add of p.added_tax_components" [attr.data-testid]="'pack-tax-component-add-' + add.tax_code + '-' + add.component.code">
                <td class="px-4 py-3 font-medium text-slate-900">{{ add.component.name }}</td>
                <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ add.component.code }}</td>
                <td class="px-4 py-3 text-xs text-slate-700">{{ add.component.rate | number:'1.2-2' }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ add.component.compliance_code || '—' }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">Stacked on {{ add.tax_code }} (seq {{ add.sequence }})</td>
                <td class="px-4 py-3">
                  <app-erp-status-pill status="component added" tone="success"></app-erp-status-pill>
                </td>
              </tr>
              <tr *ngFor="let code of p.backfill_tax_categories" [attr.data-testid]="'pack-tax-backfill-' + code">
                <td class="px-4 py-3 text-xs text-slate-600" colspan="5">Backfill metadata on existing tax category</td>
                <td class="px-4 py-3">
                  <app-erp-status-pill status="backfill" tone="info"></app-erp-status-pill>
                </td>
              </tr>
            </tbody>
          </table>
        </app-erp-table-card>

        <app-erp-table-card
          [empty]="p.added_payment_methods.length === 0"
          emptyTitle="No new payment methods"
          emptyDescription="All LocalePack payment methods already exist for this tenant (gateway methods remain opt-in)."
        >
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="pack-upgrade-payment-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Method</th>
                <th class="px-4 py-3">Code</th>
                <th class="px-4 py-3">Kind</th>
                <th class="px-4 py-3">Provider</th>
                <th class="px-4 py-3">Clearing role</th>
                <th class="px-4 py-3">Default state</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let pm of p.added_payment_methods" [attr.data-testid]="'pack-payment-add-' + pm.code">
                <td class="px-4 py-3 font-medium text-slate-900">{{ pm.name }}</td>
                <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ pm.code }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ pm.method_kind }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ pm.provider || '—' }}</td>
                <td class="px-4 py-3 font-mono text-xs text-slate-600">{{ pm.clearing_gl_role_key || '—' }}</td>
                <td class="px-4 py-3">
                  <app-erp-status-pill
                    [status]="isGateway(pm) ? 'gateway · disabled by default' : (pm.is_enabled_by_default ? 'enabled' : 'disabled')"
                    [tone]="isGateway(pm) ? 'warning' : (pm.is_enabled_by_default ? 'success' : 'neutral')"
                  ></app-erp-status-pill>
                </td>
              </tr>
            </tbody>
          </table>
        </app-erp-table-card>

        <app-erp-table-card
          [empty]="p.added_sap_sync_scopes.length === 0 && p.added_sap_policies.length === 0"
          emptyTitle="No SAP IntegrationPack changes"
          emptyDescription="SAP sync scopes and policies are only proposed for SAP-entitled tenants."
        >
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="pack-upgrade-sap-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Domain / Policy</th>
                <th class="px-4 py-3">Direction</th>
                <th class="px-4 py-3">Mode</th>
                <th class="px-4 py-3">Quarantine policy</th>
                <th class="px-4 py-3">Approval required</th>
                <th class="px-4 py-3">Change</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let sc of p.added_sap_sync_scopes" [attr.data-testid]="'pack-sap-scope-add-' + sc.domain">
                <td class="px-4 py-3 font-medium text-slate-900">{{ sc.domain }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ sc.direction }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ sc.mode }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ sc.quarantine_policy }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ sc.approval_required ? 'yes' : 'no' }}</td>
                <td class="px-4 py-3">
                  <app-erp-status-pill status="scope added" tone="success"></app-erp-status-pill>
                </td>
              </tr>
              <tr *ngFor="let pol of p.added_sap_policies" [attr.data-testid]="'pack-sap-policy-add-' + pol.key">
                <td class="px-4 py-3 font-medium text-slate-900">
                  {{ pol.name }}
                  <div class="font-mono text-[11px] text-slate-400">{{ pol.key }} · {{ pol.domain }}</div>
                </td>
                <td class="px-4 py-3 text-xs text-slate-600" colspan="3">{{ pol.description || '—' }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ pol.override_level || '—' }}</td>
                <td class="px-4 py-3">
                  <app-erp-status-pill status="policy added" tone="success"></app-erp-status-pill>
                </td>
              </tr>
            </tbody>
          </table>
        </app-erp-table-card>

        <app-erp-table-card
          [empty]="p.skipped_customized.length === 0 && p.preserved_historical_rates.length === 0"
          emptyTitle="Nothing skipped"
          emptyDescription="No customized rows or historical tax rates were involved in this diff."
        >
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="pack-upgrade-skipped-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th class="px-4 py-3">Kind</th>
                <th class="px-4 py-3">Code</th>
                <th class="px-4 py-3">Name</th>
                <th class="px-4 py-3">Reason</th>
                <th class="px-4 py-3">Decision</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let skip of p.skipped_customized" [attr.data-testid]="'pack-skip-' + skip.kind + '-' + skip.code">
                <td class="px-4 py-3 text-xs text-slate-600">{{ skip.kind }}</td>
                <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ skip.code }}</td>
                <td class="px-4 py-3 text-xs text-slate-700">{{ skip.name || '—' }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ skip.reason }}</td>
                <td class="px-4 py-3">
                  <app-erp-status-pill status="skipped (customized)" tone="warning"></app-erp-status-pill>
                </td>
              </tr>
              <tr *ngFor="let keep of p.preserved_historical_rates" [attr.data-testid]="'pack-preserve-' + keep.kind + '-' + keep.code">
                <td class="px-4 py-3 text-xs text-slate-600">{{ keep.kind }}</td>
                <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ keep.code }}</td>
                <td class="px-4 py-3 text-xs text-slate-700">{{ keep.name || '—' }}</td>
                <td class="px-4 py-3 text-xs text-slate-600">{{ keep.reason }}</td>
                <td class="px-4 py-3">
                  <app-erp-status-pill status="preserved (historical rate)" tone="info"></app-erp-status-pill>
                </td>
              </tr>
            </tbody>
          </table>
        </app-erp-table-card>
      </ng-container>
    </app-erp-page-shell>
  `,
})
export class PackUpgradesComponent implements OnInit {
  private readonly packUpgradeService = inject(PackUpgradeService);

  loading = false;
  applying = false;
  error = '';
  localePackCode = '';
  plan: PackUpgradePlan | null = null;
  result: PackUpgradeResult | null = null;

  ngOnInit(): void {
    void this.loadPreview();
  }

  async loadPreview(): Promise<void> {
    this.loading = true;
    this.error = '';
    try {
      const res = await firstValueFrom(
        this.packUpgradeService.preview(this.request())
      );
      this.plan = res.data;
    } catch (err) {
      this.error = this.errorMessage(err, 'Failed to load pack upgrade preview.');
      this.plan = null;
    } finally {
      this.loading = false;
    }
  }

  async applyUpgrade(): Promise<void> {
    if (!this.plan || this.plan.up_to_date || this.applying) {
      return;
    }
    this.applying = true;
    this.error = '';
    this.result = null;
    try {
      const res = await firstValueFrom(
        this.packUpgradeService.apply(this.request())
      );
      this.result = res.data;
      this.plan = res.data.plan;
    } catch (err) {
      this.error = this.errorMessage(err, 'Failed to apply pack upgrade.');
    } finally {
      this.applying = false;
    }
  }

  hasAnyAdditions(plan: PackUpgradePlan): boolean {
    return (
      plan.added_accounts.length > 0 ||
      plan.backfill_accounts.length > 0 ||
      plan.added_tax_categories.length > 0 ||
      plan.added_tax_components.length > 0 ||
      plan.backfill_tax_categories.length > 0 ||
      plan.added_payment_methods.length > 0 ||
      plan.added_sap_sync_scopes.length > 0 ||
      plan.added_sap_policies.length > 0
    );
  }

  isGateway(pm: { method_kind?: string; gateway_disabled_by_default?: boolean }): boolean {
    return pm.method_kind === 'gateway' || pm.gateway_disabled_by_default === true;
  }

  private request(): { locale_pack_code?: string } {
    const code = this.localePackCode.trim();
    return code ? { locale_pack_code: code } : {};
  }

  private errorMessage(err: unknown, fallback: string): string {
    if (typeof err === 'object' && err !== null) {
      const maybe = err as { error?: { message?: string }; message?: string };
      return maybe.error?.message || maybe.message || fallback;
    }
    return fallback;
  }
}
