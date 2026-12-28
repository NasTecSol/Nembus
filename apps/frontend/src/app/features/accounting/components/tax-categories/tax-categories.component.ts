import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators, FormArray } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { TaxCategoriesService, TaxCategory, TaxCategoryComponent } from '../../../../core/services/tax-categories.service';

@Component({
  selector: 'app-tax-categories',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterModule],
  template: `
  <section class="animate-fade-in">
    <div class="container px-3 py-2">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-2xl font-bold tracking-tight text-slate-900" data-testid="tax-categories-title">Tax Categories</h2>
          <p class="text-sm text-slate-500">Configure atomic and stacked tax groups (parallel components, GL role links, compliance codes).</p>
        </div>
        <div class="flex gap-2">
          <a routerLink="/accounting/chart-of-accounts" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700">Chart of Accounts</a>
          <a routerLink="/accounting/payment-methods" class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700">Payment Methods</a>
          <button type="button" (click)="openNew()" data-testid="btn-new-tax-category" class="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white">+ New Tax Category</button>
        </div>
      </div>

      <div *ngIf="isLoading" class="py-10 text-center text-sm text-slate-500">Loading tax categories...</div>

      <div *ngIf="!isLoading" class="dashboard-card overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table class="min-w-full divide-y divide-slate-100 text-sm" data-testid="tax-categories-table">
          <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th class="px-4 py-3">Code</th>
              <th class="px-4 py-3">Name</th>
              <th class="px-4 py-3">Rate</th>
              <th class="px-4 py-3">GL Role / Account</th>
              <th class="px-4 py-3">Components</th>
              <th class="px-4 py-3">Compliance</th>
              <th class="px-4 py-3">Status</th>
              <th class="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr *ngFor="let t of categories" class="hover:bg-slate-50" [attr.data-testid]="'tax-row-' + t.code">
              <td class="px-4 py-3 font-mono font-semibold text-slate-800">{{ t.code }}</td>
              <td class="px-4 py-3 font-medium text-slate-900">
                {{ t.name }}
                <span *ngIf="t.is_compound" class="ml-2 rounded bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">stacked</span>
              </td>
              <td class="px-4 py-3 font-mono">{{ t.rate_percent }}%</td>
              <td class="px-4 py-3 text-xs">
                <span *ngIf="t.gl_role_key" class="rounded bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700">{{ t.gl_role_key }}</span>
                <span *ngIf="t.gl_account_id" class="ml-1 text-slate-500">#{{ t.gl_account_id }}</span>
              </td>
              <td class="px-4 py-3 text-xs text-slate-600">
                <div *ngFor="let c of (t.components || [])" class="mb-0.5">
                  <span class="font-mono">{{ c.code }}</span> {{ c.rate_percent }}%
                  <span class="text-slate-400">({{ c.applies_on }})</span>
                  <span *ngIf="c.gl_role_key" class="ml-1 text-indigo-600">{{ c.gl_role_key }}</span>
                </div>
                <span *ngIf="!t.components?.length" class="text-slate-400">—</span>
              </td>
              <td class="px-4 py-3 text-xs text-slate-600">{{ t.compliance_code || '—' }}</td>
              <td class="px-4 py-3">
                <span class="rounded-full px-2.5 py-0.5 text-xs font-semibold" [class.bg-emerald-50]="t.is_active" [class.text-emerald-700]="t.is_active" [class.bg-slate-100]="!t.is_active" [class.text-slate-500]="!t.is_active">{{ t.is_active ? 'Active' : 'Inactive' }}</span>
              </td>
              <td class="px-4 py-3 text-right">
                <button type="button" (click)="openEdit(t)" class="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">Edit</button>
              </td>
            </tr>
            <tr *ngIf="categories.length === 0">
              <td colspan="8" class="px-4 py-10 text-center text-sm text-slate-500">No tax categories found. Create one or provision a LocalePack.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div *ngIf="showForm" class="fixed inset-0 z-50 flex justify-end bg-slate-900/40" data-testid="tax-form-drawer">
      <div class="flex h-full w-full max-w-2xl flex-col bg-white shadow-xl">
        <div class="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h3 class="text-lg font-semibold text-slate-900">{{ editing ? 'Edit Tax Category' : 'New Tax Category' }}</h3>
          <button type="button" (click)="closeForm()" class="text-sm text-slate-500">Close</button>
        </div>
        <form [formGroup]="form" (ngSubmit)="save()" class="flex-1 space-y-4 overflow-y-auto p-6">
          <div class="grid grid-cols-2 gap-3">
            <div><label class="mb-1 block text-xs font-semibold text-slate-700">Code *</label><input formControlName="code" class="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm" /></div>
            <div><label class="mb-1 block text-xs font-semibold text-slate-700">Name *</label><input formControlName="name" class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></div>
            <div><label class="mb-1 block text-xs font-semibold text-slate-700">Rate %</label><input type="number" step="0.01" formControlName="rate_percent" class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></div>
            <div><label class="mb-1 block text-xs font-semibold text-slate-700">Compliance Code</label><input formControlName="compliance_code" class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="e.g. S / ST / Z" /></div>
            <div><label class="mb-1 block text-xs font-semibold text-slate-700">GL Role Key</label><input formControlName="gl_role_key" class="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm" placeholder="vat_payable" /></div>
            <div><label class="mb-1 block text-xs font-semibold text-slate-700">GL Account ID</label><input type="number" formControlName="gl_account_id" class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></div>
          </div>
          <label class="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" formControlName="is_compound" /> Stacked / compound group (parallel components)</label>
          <label class="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" formControlName="is_active" /> Active</label>

          <div class="rounded-xl border border-slate-200 p-4">
            <div class="mb-2 flex items-center justify-between">
              <div>
                <p class="text-sm font-semibold text-slate-800">Stacked Components (parallel on net base)</p>
                <p class="text-xs text-slate-500">Each component posts to its own GL role/account; use <span class="font-mono">base</span> for parallel taxes.</p>
              </div>
              <button type="button" (click)="addComponent()" class="rounded-lg border border-primary px-3 py-1.5 text-xs font-semibold text-primary">+ Add Component</button>
            </div>
            <div formArrayName="components" class="space-y-2">
              <div *ngFor="let c of componentsArray.controls; let i = index" [formGroupName]="i" class="grid grid-cols-2 gap-2 rounded-lg border border-slate-100 bg-slate-50 p-3 md:grid-cols-6">
                <input formControlName="code" placeholder="Code" class="rounded border bg-white px-2 py-1.5 font-mono text-xs" />
                <input formControlName="name" placeholder="Name" class="rounded border bg-white px-2 py-1.5 text-xs" />
                <input type="number" step="0.01" formControlName="rate_percent" placeholder="Rate %" class="rounded border bg-white px-2 py-1.5 text-xs" />
                <select formControlName="applies_on" class="rounded border bg-white px-2 py-1.5 text-xs"><option value="base">base</option><option value="base_plus_previous">base+previous</option></select>
                <input formControlName="gl_role_key" placeholder="GL role key" class="rounded border bg-white px-2 py-1.5 font-mono text-xs" />
                <div class="flex items-center gap-2">
                  <input formControlName="compliance_code" placeholder="Compliance" class="w-full rounded border bg-white px-2 py-1.5 text-xs" />
                  <button type="button" (click)="removeComponent(i)" class="text-xs text-red-600">✕</button>
                </div>
              </div>
              <p *ngIf="componentsArray.length === 0" class="text-xs text-slate-500">No components. Use for atomic tax categories or add parallel components for stacked groups.</p>
            </div>
          </div>

          <div class="flex justify-end gap-2 pt-2">
            <button type="button" (click)="closeForm()" class="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" [disabled]="form.invalid || isSaving" class="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white disabled:opacity-40">{{ isSaving ? 'Saving...' : 'Save Tax Category' }}</button>
          </div>
        </form>
      </div>
    </div>
  </section>
  `,
})
export class TaxCategoriesComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly svc = inject(TaxCategoriesService);
  private readonly toasty = inject(ToastrService);

  categories: TaxCategory[] = [];
  isLoading = false;
  isSaving = false;
  showForm = false;
  editing: TaxCategory | null = null;
  orgId = 1;

  form = this.fb.group({
    code: ['', Validators.required],
    name: ['', Validators.required],
    rate_percent: [0, Validators.required],
    compliance_code: [''],
    gl_role_key: [''],
    gl_account_id: [null as number | null],
    is_compound: [false],
    is_active: [true],
    components: this.fb.array([] as any[]),
  });

  get componentsArray(): FormArray { return this.form.get('components') as FormArray; }

  ngOnInit(): void {
    const storedOrg = Number(localStorage.getItem('organization_id') || '1');
    this.orgId = Number.isInteger(storedOrg) && storedOrg > 0 ? storedOrg : 1;
    void this.load();
  }

  async load(): Promise<void> {
    this.isLoading = true;
    try {
      const res = await firstValueFrom(this.svc.list(this.orgId));
      this.categories = res?.data ?? [];
    } catch {
      this.categories = [];
      this.toasty.error('Failed to load tax categories');
    } finally {
      this.isLoading = false;
    }
  }

  newComponent(c?: Partial<TaxCategoryComponent>) {
    return this.fb.group({
      code: [c?.code || '', Validators.required],
      name: [c?.name || '', Validators.required],
      rate_percent: [c?.rate_percent ?? 0, Validators.required],
      sequence: [c?.sequence ?? 1],
      is_inclusive: [!!c?.is_inclusive],
      applies_on: [c?.applies_on || 'base'],
      gl_role_key: [c?.gl_role_key || ''],
      gl_account_id: [c?.gl_account_id ?? null],
      compliance_code: [c?.compliance_code || ''],
      is_active: [c?.is_active ?? true],
    });
  }

  addComponent(c?: Partial<TaxCategoryComponent>): void { this.componentsArray.push(this.newComponent(c)); }
  removeComponent(i: number): void { this.componentsArray.removeAt(i); }

  openNew(): void {
    this.editing = null;
    this.form.reset({ code: '', name: '', rate_percent: 0, compliance_code: '', gl_role_key: '', gl_account_id: null, is_compound: false, is_active: true });
    this.componentsArray.clear();
    this.showForm = true;
  }

  openEdit(t: TaxCategory): void {
    this.editing = t;
    this.form.reset({
      code: t.code, name: t.name, rate_percent: t.rate_percent, compliance_code: t.compliance_code || '',
      gl_role_key: t.gl_role_key || '', gl_account_id: t.gl_account_id ?? null, is_compound: !!t.is_compound, is_active: t.is_active,
    });
    this.componentsArray.clear();
    (t.components || []).forEach((c) => this.addComponent(c));
    this.showForm = true;
  }

  closeForm(): void { this.showForm = false; this.editing = null; }

  async save(): Promise<void> {
    if (this.form.invalid || this.isSaving) return;
    this.isSaving = true;
    const v = this.form.value as any;
    const payload: Partial<TaxCategory> = {
      code: v.code, name: v.name, rate_percent: Number(v.rate_percent || 0),
      compliance_code: v.compliance_code || undefined, gl_role_key: v.gl_role_key || undefined,
      gl_account_id: v.gl_account_id ?? undefined, is_compound: !!v.is_compound, is_active: !!v.is_active,
      components: (v.components || []).map((c: any, idx: number) => ({
        code: c.code, name: c.name, rate_percent: Number(c.rate_percent || 0), sequence: idx + 1,
        is_inclusive: !!c.is_inclusive, applies_on: c.applies_on || 'base',
        gl_role_key: c.gl_role_key || undefined, gl_account_id: c.gl_account_id ?? undefined,
        compliance_code: c.compliance_code || undefined, is_active: c.is_active !== false,
      })),
    };
    try {
      if (this.editing) {
        await firstValueFrom(this.svc.update(this.orgId, this.editing.id, payload));
        this.toasty.success('Tax category updated');
      } else {
        await firstValueFrom(this.svc.create(this.orgId, payload));
        this.toasty.success('Tax category created');
      }
      this.closeForm();
      await this.load();
    } catch (e: any) {
      this.toasty.error(e?.error?.message || 'Failed to save tax category');
    } finally {
      this.isSaving = false;
    }
  }
}
