import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators, FormArray } from '@angular/forms';
import { Router } from '@angular/router';
import {
  OnboardingService,
  ProvisionJobStatus,
  ProvisionStoreInput,
  TenantProfile,
} from '../../../../core/services/onboarding.service';
import { ToastrService } from 'ngx-toastr';

const DRAFT_STORAGE_KEY = 'nembus.onboarding.wizard.draft.v2';

@Component({
  selector: 'app-add-tenant',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule, ReactiveFormsModule],
  templateUrl: './add-tenant.component.html',
  styleUrl: './add-tenant.component.scss'
})
export class AddTenantComponent implements OnInit, OnDestroy {
  submenuId = 6;
  submenuName = 'Onboard Tenant';
  submenuCode = 'add_tenant';

  tenantForm: FormGroup;
  isSubmitting = false;
  wizardStep = 1; // 1=Profile, 2=Identity, 3=Stores, 4=Integrations, 5=Admin & Review
  profiles: TenantProfile[] = [];

  slugStatus: 'idle' | 'checking' | 'available' | 'unavailable' = 'idle';
  slugReason = '';
  private slugTimer: ReturnType<typeof setTimeout> | null = null;

  // Async Job Progress & Success State
  activeJob: ProvisionJobStatus | null = null;
  oneTimePassword = '';
  passwordCopied = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  readonly stepLabels = [
    { step: 1, title: 'Profile' },
    { step: 2, title: 'Identity' },
    { step: 3, title: 'Stores' },
    { step: 4, title: 'Integrations' },
    { step: 5, title: 'Admin & Review' },
  ];

  readonly zatcaModes = [
    { value: 'disabled', label: 'Disabled' },
    { value: 'simulation', label: 'Simulation (Sandbox)' },
    { value: 'production', label: 'Production' },
  ];

  readonly policyPresets = [
    { value: 'standard', label: 'Standard (Balanced defaults)' },
    { value: 'strict', label: 'Strict (Lower discount threshold)' },
    { value: 'relaxed', label: 'Relaxed (Higher cashier flexibility)' },
  ];

  constructor(
    private fb: FormBuilder,
    private router: Router,
    private onboarding: OnboardingService,
    private toasty: ToastrService
  ) {
    this.tenantForm = this.fb.group({
      profile: ['retail', Validators.required],
      tenant_name: ['', [Validators.required, Validators.minLength(3)]],
      slug: ['', [Validators.required, Validators.pattern('^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$')]],
      organization_name: ['', Validators.required],
      organization_code: [''],
      tax_id: [''],
      currency_code: ['SAR', Validators.required],
      timezone: ['Asia/Riyadh', Validators.required],
      stores: this.fb.array([this.newStoreGroup('MAIN', 'Main Store', 'retail')]),
      enable_sap: [false],
      enable_zatca: [false],
      zatca_mode: ['disabled'],
      enable_zk: [false],
      policy_preset: ['standard'],
      admin_username: ['admin', [Validators.required, Validators.minLength(3)]],
      admin_email: ['', [Validators.required, Validators.email]],
    });

    this.tenantForm.get('tenant_name')?.valueChanges.subscribe((value) => {
      if (value && !this.tenantForm.get('slug')?.dirty) {
        const slug = String(value)
          .toLowerCase()
          .replace(/[^a-z0-9\s-]/g, '')
          .replace(/\s+/g, '-')
          .replace(/-+/g, '-')
          .replace(/^-|-$/g, '');
        this.tenantForm.patchValue({ slug }, { emitEvent: false });
        this.scheduleSlugCheck(slug);
      }
      if (value && !this.tenantForm.get('organization_name')?.dirty) {
        this.tenantForm.patchValue({ organization_name: value }, { emitEvent: false });
      }
    });

    this.tenantForm.get('slug')?.valueChanges.subscribe((slug) => {
      this.scheduleSlugCheck(String(slug || ''));
      if (slug && !this.tenantForm.get('admin_email')?.dirty) {
        const user = this.tenantForm.get('admin_username')?.value || 'admin';
        this.tenantForm.patchValue({ admin_email: `${user}@${slug}.nembus.local` }, { emitEvent: false });
      }
    });

    this.tenantForm.valueChanges.subscribe(() => this.persistDraft());
  }

  ngOnInit(): void {
    this.restoreDraft();
    void this.onboarding.listProfiles().then((p) => {
      this.profiles = p;
    }).catch(() => {
      this.profiles = [
        { code: 'retail', label: 'Retail store', description: 'Single or multi-store retail POS with inventory and customers.', module_codes: ['dashboard', 'stores', 'pos', 'products', 'inventory', 'customers', 'reports'], store_types: ['retail'], default_integrations: { sap: false, zatca: false } },
        { code: 'coffee_shop', label: 'Coffee / restaurant', description: 'Cafe or restaurant with kitchen, menus, and POS.', module_codes: ['dashboard', 'stores', 'pos', 'products', 'inventory', 'restaurant', 'reports'], store_types: ['coffee_shop', 'restaurant'], default_integrations: { sap: false, zatca: false } },
        { code: 'wholesale', label: 'Wholesale & distribution', description: 'Wholesale, purchasing, suppliers, and warehouse stores.', module_codes: ['dashboard', 'organizations', 'stores', 'products', 'inventory', 'suppliers', 'purchasing', 'wholesale'], store_types: ['wholesale', 'warehouse'], default_integrations: { sap: true, zatca: false } },
        { code: 'enterprise', label: 'Enterprise (full cloud)', description: 'Full module set including ZATCA, SAP, and multi-org.', module_codes: ['dashboard', 'organizations', 'users', 'stores', 'pos', 'products', 'inventory', 'purchasing', 'wholesale', 'restaurant', 'zatca', 'reports'], store_types: ['retail', 'wholesale', 'warehouse'], default_integrations: { sap: true, zatca: true } },
      ];
    });
  }

  ngOnDestroy(): void {
    this.stopPolling();
    if (this.slugTimer) clearTimeout(this.slugTimer);
  }

  get storesArray(): FormArray {
    return this.tenantForm.get('stores') as FormArray;
  }

  get selectedProfile(): TenantProfile | undefined {
    const code = this.tenantForm.get('profile')?.value;
    return this.profiles.find((p) => p.code === code);
  }

  newStoreGroup(code = '', name = '', storeType = 'retail'): FormGroup {
    return this.fb.group({
      code: [code, Validators.required],
      name: [name, Validators.required],
      store_type: [storeType, Validators.required],
      address: [''],
      terminal_count: [1, [Validators.min(1)]],
      price_list: ['RETAIL'],
      sap_warehouse: ['WH-' + (code || 'MAIN')],
      sap_tax_code: ['VAT15'],
      sap_customer_code: ['WALK-IN'],
      sap_series: ['POS-' + (code || 'MAIN')],
    });
  }

  addStore(): void {
    const idx = this.storesArray.length + 1;
    const defType = this.selectedProfile?.store_types?.[0] ?? 'retail';
    this.storesArray.push(this.newStoreGroup(`BR${idx}`, `Branch ${idx}`, defType));
  }

  removeStore(index: number): void {
    if (this.storesArray.length <= 1) return;
    if (String(this.storesArray.at(index).get('code')?.value).toUpperCase() === 'MAIN') {
      this.toasty.warning('MAIN store is required');
      return;
    }
    this.storesArray.removeAt(index);
  }

  selectProfile(code: string): void {
    this.tenantForm.patchValue({ profile: code });
    const prof = this.profiles.find((p) => p.code === code);
    const storeType = prof?.store_types?.[0] ?? 'retail';
    if (this.storesArray.length >= 1) {
      this.storesArray.at(0).patchValue({ store_type: storeType });
    }
    const sap = prof?.default_integrations?.['sap'] ?? (code === 'wholesale' || code === 'enterprise');
    const zatca = prof?.default_integrations?.['zatca'] ?? (code === 'enterprise');
    this.tenantForm.patchValue({
      enable_sap: sap,
      enable_zatca: zatca,
      zatca_mode: zatca ? 'simulation' : 'disabled',
    });
  }

  scheduleSlugCheck(slug: string): void {
    if (this.slugTimer) clearTimeout(this.slugTimer);
    const clean = slug.trim().toLowerCase();
    if (!clean || clean.length < 3) {
      this.slugStatus = 'idle';
      this.slugReason = '';
      return;
    }
    this.slugStatus = 'checking';
    this.slugTimer = setTimeout(() => {
      void this.onboarding.checkSlug(clean).then((res) => {
        this.slugStatus = res.available ? 'available' : 'unavailable';
        this.slugReason = res.reason || '';
      }).catch(() => {
        this.slugStatus = 'idle';
      });
    }, 350);
  }

  isStepValid(step: number): boolean {
    switch (step) {
      case 1:
        return !!this.tenantForm.get('profile')?.valid;
      case 2:
        return !!(
          this.tenantForm.get('tenant_name')?.valid &&
          this.tenantForm.get('slug')?.valid &&
          this.tenantForm.get('organization_name')?.valid &&
          this.slugStatus !== 'unavailable'
        );
      case 3: {
        if (!this.storesArray.valid || this.storesArray.length === 0) return false;
        const hasMain = this.storesArray.controls.some(
          (c) => String(c.get('code')?.value || '').trim().toUpperCase() === 'MAIN'
        );
        return hasMain;
      }
      case 4:
        return true;
      case 5:
        return !!(
          this.tenantForm.get('admin_username')?.valid &&
          this.tenantForm.get('admin_email')?.valid &&
          this.isStepValid(2) &&
          this.isStepValid(3)
        );
      default:
        return false;
    }
  }

  nextStep(): void {
    if (this.wizardStep < 5 && this.isStepValid(this.wizardStep)) {
      this.wizardStep++;
    } else {
      this.tenantForm.markAllAsTouched();
    }
  }

  prevStep(): void {
    if (this.wizardStep > 1) {
      this.wizardStep--;
    }
  }

  goToStep(step: number): void {
    if (step >= 1 && step <= 5 && !this.activeJob) {
      this.wizardStep = step;
    }
  }

  async onSubmit(): Promise<void> {
    if (!this.isStepValid(5) || this.isSubmitting) {
      this.tenantForm.markAllAsTouched();
      return;
    }
    this.isSubmitting = true;
    try {
      const v = this.tenantForm.value;
      const orgCode = v.organization_code || String(v.slug).toUpperCase().replace(/-/g, '_');
      const stores: ProvisionStoreInput[] = (v.stores || []).map((st: any) => ({
        name: st.name,
        code: String(st.code).toUpperCase(),
        store_type: st.store_type,
        address: st.address || undefined,
        terminal_count: Number(st.terminal_count || 1),
        price_list: st.price_list || 'RETAIL',
        sap: v.enable_sap
          ? {
              warehouse: st.sap_warehouse || `WH-${st.code}`,
              tax_code: st.sap_tax_code || 'VAT15',
              customer_code: st.sap_customer_code || 'WALK-IN',
              series: st.sap_series || `POS-${st.code}`,
            }
          : undefined,
      }));

      const job = await this.onboarding.provisionTenant({
        tenant_name: v.tenant_name,
        slug: String(v.slug).trim().toLowerCase(),
        profile: v.profile,
        organization_name: v.organization_name,
        organization_code: orgCode,
        tax_id: v.tax_id || undefined,
        currency_code: v.currency_code || 'SAR',
        timezone: v.timezone || 'Asia/Riyadh',
        stores,
        admin_username: v.admin_username,
        admin_email: v.admin_email,
        enable_sap: !!v.enable_sap,
        enable_zatca: !!v.enable_zatca,
        zatca_mode: v.enable_zatca ? (v.zatca_mode || 'simulation') : 'disabled',
        enable_zk: !!v.enable_zk,
        policy_preset: v.policy_preset || 'standard',
      });

      this.activeJob = job;
      this.clearDraft();
      this.startPolling(job.job_id);
    } catch (error: any) {
      const msg = error?.error?.message || error?.message || 'Failed to queue provisioning job';
      this.toasty.error(msg);
    } finally {
      this.isSubmitting = false;
    }
  }

  private startPolling(jobId: string): void {
    this.stopPolling();
    const poll = async () => {
      try {
        const job = await this.onboarding.getJob(jobId, true);
        this.activeJob = job;
        if (job.one_time_admin_password) {
          this.oneTimePassword = job.one_time_admin_password;
        }
        if (job.status === 'active') {
          this.stopPolling();
          this.toasty.success(`Tenant ${job.slug} provisioned successfully`);
        } else if (job.status === 'failed' || job.status === 'cancelled') {
          this.stopPolling();
        }
      } catch (err: any) {
        this.stopPolling();
        this.toasty.error(err?.error?.message || 'Lost connection while polling provisioning job');
      }
    };
    void poll();
    this.pollTimer = setInterval(() => void poll(), 2000);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async onRetryJob(): Promise<void> {
    if (!this.activeJob) return;
    try {
      const job = await this.onboarding.retryJob(this.activeJob.job_id);
      this.activeJob = job;
      this.startPolling(job.job_id);
    } catch (err: any) {
      this.toasty.error(err?.error?.message || 'Failed to retry job');
    }
  }

  async onResetJob(): Promise<void> {
    if (!this.activeJob) return;
    try {
      await this.onboarding.resetJob(this.activeJob.job_id);
      this.stopPolling();
      this.activeJob = null;
      this.oneTimePassword = '';
      this.toasty.info('Provisioning job cancelled and database dropped');
    } catch (err: any) {
      this.toasty.error(err?.error?.message || 'Failed to reset job');
    }
  }

  async copyPassword(): Promise<void> {
    if (!this.oneTimePassword) return;
    try {
      await navigator.clipboard.writeText(this.oneTimePassword);
      this.passwordCopied = true;
      this.toasty.success('One-time password copied to clipboard');
    } catch {
      this.toasty.warning('Copy failed — please select and copy manually');
    }
  }

  goToTenantsList(): void {
    this.router.navigate(['/admin/tenants/list']);
  }

  onCancel(): void {
    this.clearDraft();
    this.router.navigate(['/admin/tenants/list']);
  }

  private persistDraft(): void {
    if (this.activeJob) return;
    try {
      sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({
        step: this.wizardStep,
        value: this.tenantForm.getRawValue(),
      }));
    } catch {
      // ignore storage quota errors
    }
  }

  private restoreDraft(): void {
    try {
      const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed?.value) {
        const { stores, ...rest } = parsed.value;
        this.tenantForm.patchValue(rest, { emitEvent: false });
        if (Array.isArray(stores) && stores.length > 0) {
          this.storesArray.clear();
          for (const st of stores) {
            this.storesArray.push(this.fb.group({
              code: [st.code || 'MAIN', Validators.required],
              name: [st.name || 'Main Store', Validators.required],
              store_type: [st.store_type || 'retail', Validators.required],
              address: [st.address || ''],
              terminal_count: [st.terminal_count || 1, [Validators.min(1)]],
              price_list: [st.price_list || 'RETAIL'],
              sap_warehouse: [st.sap_warehouse || 'WH-MAIN'],
              sap_tax_code: [st.sap_tax_code || 'VAT15'],
              sap_customer_code: [st.sap_customer_code || 'WALK-IN'],
              sap_series: [st.sap_series || 'POS-MAIN'],
            }));
          }
        }
      }
    } catch {
      // ignore malformed draft
    }
  }

  private clearDraft(): void {
    try {
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}
