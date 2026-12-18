import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { firstValueFrom } from 'rxjs';
import {
  OrgPoliciesService,
  OrgPolicyOutput,
} from '../../../../core/services/org-policies.service';

@Component({
  selector: 'app-org-policies',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <section class="min-h-screen bg-slate-50/70 p-4 sm:p-6">
      <div class="mx-auto max-w-7xl space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <h1 class="text-2xl font-bold text-slate-900" data-testid="org-policies-title">Organization Policies</h1>
            <p class="text-sm text-slate-500">
              Domain governance rules, accounting/POS guardrails, and tenant catalog overrides
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <a
              routerLink="/admin/organizations/approval-policies"
              class="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Approval Policies
            </a>
            <a
              routerLink="/admin/users/list"
              class="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Users &amp; Roles
            </a>
            <button
              type="button"
              (click)="loadPolicies()"
              class="rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200"
            >
              Refresh
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <input
            type="text"
            [(ngModel)]="searchTerm"
            data-testid="input-policy-search"
            placeholder="Search policy key, name, or domain..."
            class="w-full max-w-sm rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary"
          />
          <div class="flex flex-wrap gap-1.5">
            <button
              type="button"
              (click)="selectedDomain = 'all'"
              [ngClass]="selectedDomain === 'all' ? 'bg-primary text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'"
              class="rounded-full px-3 py-1 text-xs font-semibold"
            >
              All ({{ policies.length }})
            </button>
            <button
              *ngFor="let dom of domains"
              type="button"
              (click)="selectedDomain = dom"
              [ngClass]="selectedDomain === dom ? 'bg-primary text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'"
              class="rounded-full px-3 py-1 text-xs font-semibold capitalize"
            >
              {{ dom }}
            </button>
          </div>
        </div>

        <div *ngIf="isLoading" class="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading organization policies...
        </div>

        <div
          *ngIf="!isLoading && filteredPolicies.length === 0"
          class="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500"
        >
          No policies match the current filter.
        </div>

        <div *ngIf="!isLoading && filteredPolicies.length > 0" class="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <article
            *ngFor="let policy of filteredPolicies"
            [attr.data-testid]="'policy-card-' + policy.policy_key"
            class="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div class="space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                  {{ policy.domain }}
                </span>
                <div class="flex items-center gap-1.5">
                  <span class="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700">
                    {{ policy.catalog_origin || 'system' }}
                  </span>
                  <span
                    [ngClass]="policy.is_customized ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700'"
                    class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  >
                    {{ policy.is_customized ? 'Customized' : 'Default' }}
                  </span>
                </div>
              </div>

              <div>
                <h2 class="text-base font-bold text-slate-900">{{ policy.name }}</h2>
                <div class="font-mono text-xs text-slate-500">{{ policy.policy_key }}</div>
              </div>
              <p class="text-xs text-slate-600">{{ policy.description || 'Governance control setting' }}</p>
            </div>

            <div class="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <ng-container *ngIf="isBooleanType(policy.value_type); else nonBoolEditor">
                <label class="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
                  <input
                    type="checkbox"
                    [ngModel]="boolDrafts[policy.policy_key]"
                    (ngModelChange)="toggleBoolean(policy, $event)"
                    [disabled]="savingKey === policy.policy_key"
                    class="h-4 w-4 rounded border-slate-300"
                  />
                  <span>{{ boolDrafts[policy.policy_key] ? 'Enabled' : 'Disabled' }}</span>
                </label>
              </ng-container>

              <ng-template #nonBoolEditor>
                <div class="flex flex-1 items-center gap-2">
                  <input
                    *ngIf="isNumericType(policy.value_type); else textOrJsonInput"
                    type="number"
                    step="any"
                    [(ngModel)]="draftValues[policy.policy_key]"
                    class="w-36 rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm"
                  />
                  <ng-template #textOrJsonInput>
                    <input
                      type="text"
                      [(ngModel)]="draftValues[policy.policy_key]"
                      class="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs"
                    />
                  </ng-template>
                  <button
                    type="button"
                    [disabled]="savingKey === policy.policy_key"
                    (click)="saveTypedPolicy(policy)"
                    class="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
                  >
                    {{ savingKey === policy.policy_key ? 'Saving...' : 'Save' }}
                  </button>
                </div>
              </ng-template>

              <span class="text-[11px] font-mono text-slate-400">
                Type: {{ policy.value_type }}
              </span>
            </div>
          </article>
        </div>
      </div>
    </section>
  `,
})
export class OrgPoliciesComponent implements OnInit {
  private readonly policiesService = inject(OrgPoliciesService);
  private readonly toasty = inject(ToastrService);

  orgId = 1;
  policies: OrgPolicyOutput[] = [];
  boolDrafts: Record<string, boolean> = {};
  draftValues: Record<string, string> = {};
  searchTerm = '';
  selectedDomain = 'all';
  isLoading = false;
  savingKey: string | null = null;

  get domains(): string[] {
    return Array.from(new Set(this.policies.map((p) => p.domain).filter(Boolean))).sort();
  }

  get filteredPolicies(): OrgPolicyOutput[] {
    const q = this.searchTerm.trim().toLowerCase();
    return this.policies.filter((p) => {
      const domOk = this.selectedDomain === 'all' || p.domain === this.selectedDomain;
      const textOk =
        !q ||
        p.policy_key.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.domain.toLowerCase().includes(q);
      return domOk && textOk;
    });
  }

  ngOnInit(): void {
    const storedOrg = Number(localStorage.getItem('organization_id') || '1');
    this.orgId = Number.isInteger(storedOrg) && storedOrg > 0 ? storedOrg : 1;
    void this.loadPolicies();
  }

  async loadPolicies(): Promise<void> {
    this.isLoading = true;
    try {
      const res = await firstValueFrom(this.policiesService.listPolicies(this.orgId));
      this.policies = res?.data ?? [];
      this.syncDrafts();
    } catch (err: any) {
      this.toasty.error(err?.error?.message || 'Failed to load organization policies');
    } finally {
      this.isLoading = false;
    }
  }

  isBooleanType(vt: string): boolean {
    const norm = (vt || '').toLowerCase().trim();
    return norm === 'boolean' || norm === 'bool';
  }

  isNumericType(vt: string): boolean {
    const norm = (vt || '').toLowerCase().trim();
    return norm === 'number' || norm === 'integer' || norm === 'int' || norm === 'decimal' || norm === 'float';
  }

  async toggleBoolean(policy: OrgPolicyOutput, nextVal: boolean): Promise<void> {
    this.boolDrafts[policy.policy_key] = nextVal;
    await this.commitUpdate(policy, nextVal);
  }

  async saveTypedPolicy(policy: OrgPolicyOutput): Promise<void> {
    const raw = this.draftValues[policy.policy_key] ?? '';
    let parsed: unknown = raw;
    if (this.isNumericType(policy.value_type)) {
      const num = Number(raw);
      if (!Number.isFinite(num)) {
        this.toasty.error('Enter a valid number');
        return;
      }
      parsed = num;
    } else if (['json', 'array', 'object'].includes((policy.value_type || '').toLowerCase())) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        this.toasty.error('Enter valid JSON');
        return;
      }
    }
    await this.commitUpdate(policy, parsed);
  }

  private async commitUpdate(policy: OrgPolicyOutput, value: unknown): Promise<void> {
    this.savingKey = policy.policy_key;
    try {
      const res = await firstValueFrom(this.policiesService.updatePolicy(this.orgId, policy.policy_key, value));
      const updated = res?.data;
      if (updated) {
        this.policies = this.policies.map((p) => (p.policy_key === updated.policy_key ? updated : p));
        this.syncDrafts();
      }
      this.toasty.success(`Updated ${policy.policy_key}`);
    } catch (err: any) {
      this.syncDrafts();
      this.toasty.error(err?.error?.message || `Failed to update ${policy.policy_key}`);
    } finally {
      this.savingKey = null;
    }
  }

  private syncDrafts(): void {
    const nextBool: Record<string, boolean> = {};
    const nextDraft: Record<string, string> = {};
    for (const p of this.policies) {
      const val = p.effective_value !== undefined ? p.effective_value : p.default_value;
      if (this.isBooleanType(p.value_type)) {
        nextBool[p.policy_key] = Boolean(val);
      } else if (typeof val === 'string') {
        nextDraft[p.policy_key] = val;
      } else {
        nextDraft[p.policy_key] = JSON.stringify(val ?? '');
      }
    }
    this.boolDrafts = nextBool;
    this.draftValues = nextDraft;
  }
}
