import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators, FormArray } from '@angular/forms';
import { Router } from '@angular/router';
import { TenantService } from '../../../../core/services/tenant.service';
import { OnboardingService, TenantProfile } from '../../../../core/services/onboarding.service';
import { ToastrService } from 'ngx-toastr';

@Component({
  selector: 'app-add-tenant',
  standalone: true,
  imports: [CommonModule, TranslateModule, FormsModule, ReactiveFormsModule],
  templateUrl: './add-tenant.component.html',
  styleUrl: './add-tenant.component.scss'
})
export class AddTenantComponent implements OnInit {
  submenuId = 6;
  submenuName = 'Add Tenant';
  submenuCode = 'add_tenant';

  tenantForm: FormGroup;
  isSubmitting: boolean = false;
  wizardStep = 1;
  useProvisionWizard = true;
  profiles: TenantProfile[] = [];

  // Settings options
  planOptions = [
    { value: 'basic', label: 'Basic' },
    { value: 'professional', label: 'Professional' },
    { value: 'enterprise', label: 'Enterprise' }
  ];

  featureOptions = [
    { value: 'pos', label: 'Point of Sale' },
    { value: 'inventory', label: 'Inventory Management' },
    { value: 'reports', label: 'Reports & Analytics' },
    { value: 'basic_analytics', label: 'Basic Analytics' },
    { value: 'advanced_analytics', label: 'Advanced Analytics' },
    { value: 'crm', label: 'Customer Relationship Management' },
    { value: 'multi_store', label: 'Multi-Store Support' }
  ];

  selectedFeatures: string[] = [];

  constructor(
    private fb: FormBuilder,
    private router: Router,
    private tenantService: TenantService,
    private onboarding: OnboardingService,
    private toasty: ToastrService
  ) {
    this.tenantForm = this.fb.group({
  tenant_name: ['', [Validators.required, Validators.minLength(3)]],
  slug: ['', [Validators.required, Validators.pattern('^[a-z0-9-]+$')]],
  profile: ['retail', Validators.required],
  organization_name: ['', Validators.required],
  organization_code: [''],
  db_conn_str: ['postgres://nembus_admin_user:Nembus_Client2023@postgres:5432/'],
  plan: ['professional', Validators.required],
  max_users: [100, [Validators.required, Validators.min(1)]],
  is_active: [true],
  admin_username: ['admin', Validators.required],
  admin_email: ['', Validators.email],
  admin_password: ['', [Validators.required, Validators.minLength(8)]],
  enable_sap: [false],
  enable_zatca: [false],
  stores: this.fb.array([this.newStoreGroup('MAIN', 'Main store', 'retail')]),
});

    // Auto-generate slug from tenant name
this.tenantForm.get('tenant_name')?.valueChanges.subscribe(value => {
    if (value) {
      const slug = value.toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .trim();
      this.tenantForm.patchValue({ slug }, { emitEvent: false });
      
      // Auto-update db_conn_str with new database name
      const baseConnStr = 'postgres://nembus_admin_user:Nembus_Client2023@postgres:5432/';
      this.tenantForm.patchValue({ 
        db_conn_str: `${baseConnStr}${slug}?sslmode=disable` 
      }, { emitEvent: false });
    }
  });
}

  toggleFeature(feature: string): void {
    const index = this.selectedFeatures.indexOf(feature);
    if (index > -1) {
      this.selectedFeatures.splice(index, 1);
    } else {
      this.selectedFeatures.push(feature);
    }
  }

  isFeatureSelected(feature: string): boolean {
    return this.selectedFeatures.includes(feature);
  }

  ngOnInit(): void {
    void this.onboarding.listProfiles().then((p) => (this.profiles = p)).catch(() => {
      this.profiles = [
        { code: 'retail', label: 'Retail store', description: '', module_codes: [], store_types: ['retail'] },
        { code: 'coffee_shop', label: 'Coffee / restaurant', description: '', module_codes: [], store_types: ['restaurant'] },
        { code: 'wholesale', label: 'Wholesale', description: '', module_codes: [], store_types: ['wholesale'] },
        { code: 'enterprise', label: 'Enterprise', description: '', module_codes: [], store_types: ['retail'] },
      ];
    });
    this.tenantForm.get('tenant_name')?.valueChanges.subscribe((v) => {
      if (v && !this.tenantForm.get('organization_name')?.dirty) {
        this.tenantForm.patchValue({ organization_name: v }, { emitEvent: false });
      }
    });
  }

  get storesArray(): FormArray {
    return this.tenantForm.get('stores') as FormArray;
  }

  newStoreGroup(code = '', name = '', storeType = 'retail'): FormGroup {
    return this.fb.group({
      code: [code, Validators.required],
      name: [name, Validators.required],
      store_type: [storeType, Validators.required],
    });
  }

  addStore(): void {
    this.storesArray.push(this.newStoreGroup());
  }

  get isFormValid(): boolean {
    if (this.useProvisionWizard) {
      return this.tenantForm.valid;
    }
    return this.tenantForm.valid && this.selectedFeatures.length > 0;
  }

  nextStep(): void {
    if (this.wizardStep < 4) {
      this.wizardStep++;
    }
  }

  prevStep(): void {
    if (this.wizardStep > 1) {
      this.wizardStep--;
    }
  }

  onProfileChange(code: string): void {
    const prof = this.profiles.find((p) => p.code === code);
    const storeType = prof?.store_types?.[0] ?? 'retail';
    if (this.storesArray.length === 1) {
      this.storesArray.at(0).patchValue({ store_type: storeType });
    }
    this.tenantForm.patchValue({
      enable_sap: code === 'wholesale' || code === 'enterprise',
      enable_zatca: code === 'enterprise',
    });
  }

// Updated onSubmit() in AddTenantComponent - send settings as plain object (no base64)
async onSubmit(): Promise<void> {
  if (!this.isFormValid || this.isSubmitting) {
    return;
  }

  this.isSubmitting = true;

  try {
    const formValue = this.tenantForm.value;

    if (this.useProvisionWizard) {
      const orgCode =
        formValue.organization_code ||
        String(formValue.slug).toUpperCase().replace(/-/g, '_');
      await this.onboarding.provisionTenant({
        tenant_name: formValue.tenant_name,
        slug: formValue.slug,
        profile: formValue.profile,
        organization_name: formValue.organization_name,
        organization_code: orgCode,
        stores: formValue.stores,
        admin_username: formValue.admin_username,
        admin_email: formValue.admin_email || `${formValue.admin_username}@${formValue.slug}.local`,
        admin_password: formValue.admin_password,
        enable_sap: !!formValue.enable_sap,
        enable_zatca: !!formValue.enable_zatca,
      });
      this.toasty.success('Tenant provisioned (database, navigation seed, org & admin user)');
      this.router.navigate(['/admin/tenants/list']);
      return;
    }

    // Build settings object (plain JSON - no encoding)
    const settings = {
      plan: formValue.plan,
      features: this.selectedFeatures,
      max_users: formValue.max_users
    };

    // Prepare payload - send settings directly as object
    const payload = {
      tenant_name: formValue.tenant_name,
      slug: formValue.slug,
      db_conn_str: formValue.db_conn_str,  // ← snake_case to match your desired/example payload
      is_active: formValue.is_active,
      settings: settings  // ← Plain object, no base64
    };

    console.log('🔵 Settings object (plain):', settings);
    console.log('🔵 Final payload:', JSON.stringify(payload, null, 2));

    // Call API
    const response = await this.tenantService.createTenant(payload);
    
    console.log('✅ Tenant created successfully:', response);
    this.toasty.success('Tenant created successfully');
    
    // Navigate back to tenant list
    this.router.navigate(['/admin/tenants']);

  } catch (error: any) {
    console.error('❌ Error creating tenant:', error);
    console.error('❌ Error details:', error.error);
    const errorMessage = error.error?.message || error.message || 'Failed to create tenant';
    this.toasty.error(errorMessage);
  } finally {
    this.isSubmitting = false;
  }
}
  onCancel(): void {
    this.router.navigate(['/admin/tenants']);
  }
}