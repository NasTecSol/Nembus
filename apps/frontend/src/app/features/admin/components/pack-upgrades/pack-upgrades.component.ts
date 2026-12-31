import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';
import { PackUpgradePlan, PackUpgradeResult, PackUpgradeService } from '../../../../core/services/pack-upgrade.service';

@Component({
  selector: 'app-pack-upgrades',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, ...ERP_UI_KIT],
  template: `
    <app-erp-page-shell
      title="Locale & Integration Pack Upgrades"
      subtitle="Preview and apply latest LocalePack changes and opt-in ZATCA/FBR/SAP integration activation without touching customized rows or historical tax rates."
    >
      <div actions class="flex flex-wrap items-center gap-2">
        <input type="text" [(ngModel)]="localePackCode" name="localePackCode" placeholder="Locale pack code (optional)"
          class="w-44 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700" data-testid="pack-upgrade-locale-code" />
        <button type="button" (click)="loadPreview()" [disabled]="loading || applying"
          class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50" data-testid="pack-upgrade-refresh">
          Refresh preview
        </button>
        <button type="button" (click)="applyUpgrade()" [disabled]="applying || loading || !plan || (plan.up_to_date && selectedIntegrations().length === 0)"
          class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40" data-testid="pack-upgrade-apply">
          {{ applying ? 'Applying...' : 'Apply upgrade' }}
        </button>
      </div>

      <div filters class="flex flex-wrap items-center gap-3 text-sm text-slate-600">
        <span class="font-semibold text-slate-700">Non-destructive:</span>
        <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">is_customized preserved</span>
        <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">historical tax rates untouched</span>
        <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">gateways disabled by default</span>
        <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">integrations opt-in only</span>
      </div>

      <div class="rounded-xl border border-slate-200 bg-white p-4" data-testid="pack-upgrade-integrations">
        <div class="mb-2 text-sm font-semibold text-slate-800">Opt-In Integration Activation (additive)</div>
        <div class="flex flex-wrap gap-4 text-sm">
          <label class="flex items-center gap-2"><input type="checkbox" [(ngModel)]="enableZatca" name="enableZatca" data-testid="pack-upgrade-enable-zatca" /> <span>ZATCA</span></label>
          <label class="flex items-center gap-2"><input type="checkbox" [(ngModel)]="enableFbr" name="enableFbr" data-testid="pack-upgrade-enable-fbr" /> <span>FBR</span></label>
          <label class="flex items-center gap-2"><input type="checkbox" [(ngModel)]="enableSap" name="enableSap" data-testid="pack-upgrade-enable-sap" /> <span>SAP</span></label>
          <span class="text-xs text-slate-500">Selecting a pack activates it (modules/permissions/policies) for this tenant; existing packs are never removed.</span>
        </div>
      </div>

      <div *ngIf="error" class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" data-testid="pack-upgrade-error">{{ error }}</div>

      <div *ngIf="result" class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" data-testid="pack-upgrade-result">
        <div class="font-semibold">Upgrade applied — pack version {{ result.locale_pack_version }}</div>
        <div class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-emerald-700">
          <span>Accounts +{{ result.accounts_inserted }}</span>
          <span>Tax categories +{{ result.tax_categories_inserted }}</span>
          <span>Tax components +{{ result.tax_components_inserted }}</span>
          <span>Payment methods +{{ result.payment_methods_inserted }}</span>
          <span>SAP scopes +{{ result.sap_sync_scopes_inserted }}</span>
          <span>SAP policies +{{ result.sap_policies_inserted }}</span>
          <span>Integrations activated: {{ (result.integrations_activated || []).join(', ') || 'none' }}</span>
          <span>Modules seeded: {{ result.integration_modules_seeded }}</span>
          <span>Policies seeded: {{ result.integration_policies_seeded }}</span>
          <span>Accounts backfilled: {{ result.accounts_backfilled }}</span>
          <span>Customized preserved: {{ result.customized_preserved }}</span>
          <span class="font-mono">hash: {{ result.content_hash }}</span>
        </div>
      </div>

      <div *ngIf="loading" class="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading pack upgrade preview...</div>

      <ng-container *ngIf="!loading && plan as p">
        <section class="grid gap-4 md:grid-cols-4" data-testid="pack-upgrade-summary">
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Locale Pack</div>
            <div class="mt-2 text-lg font-bold text-slate-900">{{ p.locale_pack_name || p.locale_pack_code }}</div>
            <div class="text-xs text-slate-500">{{ p.locale_pack_code }} · {{ p.country_code }}</div>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Version</div>
            <div class="mt-2 text-lg font-bold text-slate-900">{{ p.current_version || 'unversioned' }} <span class="text-slate-400">→</span> {{ p.latest_version }}</div>
            <div class="mt-1"><app-erp-status-pill [status]="p.up_to_date ? 'up to date' : 'upgrade available'" [tone]="p.up_to_date ? 'success' : 'warning'"></app-erp-status-pill></div>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Content hash</div>
            <div class="mt-2 break-all font-mono text-[11px] text-slate-600">{{ p.current_content_hash || '—' }}</div>
            <div class="break-all font-mono text-[11px] text-slate-900">{{ p.latest_content_hash }}</div>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Integrations</div>
            <div class="mt-2 text-sm text-slate-800">Current: <span class="font-semibold">{{ (p.current_integrations || []).join(', ') || 'none' }}</span></div>
            <div class="mt-1 text-xs text-slate-500">To activate: {{ (p.added_integrations || []).join(', ') || 'none selected' }}</div>
          </div>
        </section>

        <div *ngIf="p.up_to_date && !hasAnyAdditions(p)" class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" data-testid="pack-upgrade-noop">
          Tenant is already on the latest published LocalePack release and no new integration activation is pending.
        </div>

        <app-erp-table-card [empty]="p.added_accounts.length === 0 && p.backfill_accounts.length === 0" emptyTitle="No chart-of-accounts changes" emptyDescription="Every statutory account in the latest LocalePack already exists.">
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="pack-upgrade-accounts-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500"><tr><th class="px-4 py-3">Code</th><th class="px-4 py-3">Account</th><th class="px-4 py-3">Type</th><th class="px-4 py-3">Role key</th><th class="px-4 py-3">Change</th></tr></thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let acc of p.added_accounts"><td class="px-4 py-3 font-mono text-xs">{{ acc.code }}</td><td class="px-4 py-3">{{ acc.name }}</td><td class="px-4 py-3 text-xs">{{ acc.type }}</td><td class="px-4 py-3 font-mono text-xs">{{ acc.system_role_key || '—' }}</td><td class="px-4 py-3"><app-erp-status-pill status="added" tone="success"></app-erp-status-pill></td></tr>
              <tr *ngFor="let code of p.backfill_accounts"><td class="px-4 py-3 font-mono text-xs">{{ code }}</td><td class="px-4 py-3 text-xs" colspan="3">Backfill role key / multilingual labels on existing row</td><td class="px-4 py-3"><app-erp-status-pill status="backfill" tone="info"></app-erp-status-pill></td></tr>
            </tbody>
          </table>
        </app-erp-table-card>

        <app-erp-table-card [empty]="p.added_tax_categories.length === 0 && p.added_tax_components.length === 0" emptyTitle="No tax changes" emptyDescription="All statutory tax categories and stacked components are already present.">
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="pack-upgrade-tax-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500"><tr><th class="px-4 py-3">Tax / Component</th><th class="px-4 py-3">Code</th><th class="px-4 py-3">Rate %</th><th class="px-4 py-3">Change</th></tr></thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let tc of p.added_tax_categories"><td class="px-4 py-3 font-medium">{{ tc.name }}</td><td class="px-4 py-3 font-mono text-xs">{{ tc.code }}</td><td class="px-4 py-3 text-xs">{{ tc.tax_rate | number:'1.2-2' }}</td><td class="px-4 py-3"><app-erp-status-pill status="added" tone="success"></app-erp-status-pill></td></tr>
              <tr *ngFor="let c of p.added_tax_components"><td class="px-4 py-3 text-xs">Component for {{ c.tax_code }} (seq {{ c.sequence }})</td><td class="px-4 py-3 font-mono text-xs">{{ c.component?.code }}</td><td class="px-4 py-3 text-xs">{{ c.component?.rate_percent | number:'1.2-2' }}</td><td class="px-4 py-3"><app-erp-status-pill status="added" tone="success"></app-erp-status-pill></td></tr>
            </tbody>
          </table>
        </app-erp-table-card>

        <app-erp-table-card [empty]="p.added_payment_methods.length === 0" emptyTitle="No payment-method changes" emptyDescription="All LocalePack payment methods already exist.">
          <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="pack-upgrade-payments-table">
            <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500"><tr><th class="px-4 py-3">Code</th><th class="px-4 py-3">Name</th><th class="px-4 py-3">Kind</th><th class="px-4 py-3">Default</th></tr></thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let pm of p.added_payment_methods"><td class="px-4 py-3 font-mono text-xs">{{ pm.code }}</td><td class="px-4 py-3">{{ pm.name }}</td><td class="px-4 py-3 text-xs">{{ pm.method_kind }}</td><td class="px-4 py-3 text-xs">{{ pm.is_enabled_by_default ? 'enabled' : 'disabled' }}</td></tr>
            </tbody>
          </table>
        </app-erp-table-card>
      </ng-container>
    </app-erp-page-shell>
  `,
})
export class PackUpgradesComponent implements OnInit {
  loading = false;
  applying = false;
  error = '';
  localePackCode = '';
  enableZatca = false;
  enableFbr = false;
  enableSap = false;
  plan: PackUpgradePlan | null = null;
  result: PackUpgradeResult | null = null;

  constructor(private api: PackUpgradeService) {}

  ngOnInit(): void { void this.loadPreview(); }

  selectedIntegrations(): string[] {
    const out: string[] = [];
    if (this.enableZatca) out.push('zatca');
    if (this.enableFbr) out.push('fbr');
    if (this.enableSap) out.push('sap');
    return out;
  }

  private body() {
    const body: { locale_pack_code?: string; enabled_integrations?: string[] } = {};
    const code = this.localePackCode.trim();
    if (code) body.locale_pack_code = code.toUpperCase();
    const integrations = this.selectedIntegrations();
    if (integrations.length > 0) body.enabled_integrations = integrations;
    return body;
  }

  async loadPreview(): Promise<void> {
    this.loading = true;
    this.error = '';
    this.result = null;
    try {
      const res = await firstValueFrom(this.api.preview(this.body()));
      this.plan = res?.data || null;
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || 'Failed to load pack upgrade preview';
    } finally {
      this.loading = false;
    }
  }

  async applyUpgrade(): Promise<void> {
    this.applying = true;
    this.error = '';
    try {
      const res = await firstValueFrom(this.api.apply(this.body()));
      this.result = res?.data || null;
      this.plan = this.result?.plan || this.plan;
      await this.loadPreview();
      if (this.result) this.result = res?.data || this.result;
    } catch (e: any) {
      this.error = e?.error?.message || e?.message || 'Failed to apply pack upgrade';
    } finally {
      this.applying = false;
    }
  }

  hasAnyAdditions(p: PackUpgradePlan): boolean {
    return (p.added_accounts?.length || 0) > 0 || (p.backfill_accounts?.length || 0) > 0
      || (p.added_tax_categories?.length || 0) > 0 || (p.added_tax_components?.length || 0) > 0
      || (p.added_payment_methods?.length || 0) > 0 || (p.added_sap_sync_scopes?.length || 0) > 0
      || (p.added_sap_policies?.length || 0) > 0 || (p.added_integrations?.length || 0) > 0;
  }
}
