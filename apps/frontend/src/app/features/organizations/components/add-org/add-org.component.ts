import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { forkJoin, of } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { OrganizationService, Organization, ZatcaSeller } from '../../../../core/services/organization.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { environment } from '../../../../../environments/environment';

export interface OrgFormErrors extends Partial<Record<keyof ZatcaSeller, string>> {
  name?: string;
  code?: string;
  currency_code?: string;
  tax_id?: string;
}

interface TaxCategoryOption {
  id: number;
  name: string;
  code?: string | null;
  tax_rate?: number | string | null;
}
@Component({
  selector: 'app-add-org',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './add-org.component.html'
})
export class AddOrgComponent implements OnInit {
submenuId!: number;
submenuName!: string;
submenuCode!: string;

  // ── Mode flags ──
  isEditMode = false;
  isLoading = false;
  isSaving = false;

  // ── ZATCA Configuration ──
  zatcaEnabled = false;
  zatcaSeller: ZatcaSeller = {
    city: '',
    street: '',
    district: '',
    postal_code: '',
    country_code: '',
    building_number: '',
    commercial_registration_number: ''
  };
  readonly zatcaSellerFields: { key: keyof ZatcaSeller; label: string; placeholder: string }[] = [
    { key: 'city', label: 'City', placeholder: 'e.g. Tabuk' },
    { key: 'street', label: 'Street', placeholder: 'Street address' },
    { key: 'district', label: 'District', placeholder: 'e.g. Tabuk' },
    { key: 'postal_code', label: 'Postal Code', placeholder: 'e.g. 44000' },
    { key: 'country_code', label: 'Country Code', placeholder: 'e.g. SA' },
    { key: 'building_number', label: 'Building Number', placeholder: 'e.g. 3435' },
    { key: 'commercial_registration_number', label: 'Commercial Registration Number', placeholder: 'e.g. 5165476231' }
  ];

  // ── Form model ──
  form: Organization = {
    name: '',
    code: '',
    legal_name: null,
    tax_id: null,
    default_tax_category_id: null,
    currency_code: '',
    fiscal_year_variant: null,
    is_active: true,
    metadata: { ui_theme: 'legacy' },
  };

  // ── Inline validation errors ──
 errors: OrgFormErrors = {};

  // ── Dropdown data ──
  currencies = [
    { code: 'SAR', name: 'Saudi Riyal' },
    { code: 'USD', name: 'US Dollar' },
    { code: 'EUR', name: 'Euro' },
    { code: 'GBP', name: 'British Pound' },
    { code: 'AED', name: 'UAE Dirham' },
    { code: 'PKR', name: 'Pakistani Rupee' },
    { code: 'EGP', name: 'Egyptian Pound' },
    { code: 'KWD', name: 'Kuwaiti Dinar' },
    { code: 'BHD', name: 'Bahraini Dinar' },
    { code: 'QAR', name: 'Qatari Riyal' },
    { code: 'OMR', name: 'Omani Rial' },
    { code: 'JOD', name: 'Jordanian Dinar' }
  ];

  fiscalYearOptions = [
    { value: 'Jan-Dec', label: 'January – December' },
    { value: 'Apr-Mar', label: 'April – March' },
    { value: 'Jul-Jun', label: 'July – June' },
    { value: 'Oct-Sep', label: 'October – September' }
  ];
  taxCategories: TaxCategoryOption[] = [];
  isLoadingTaxCategories = false;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private http: HttpClient,
    private organizationService: OrganizationService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    this.fetchActiveTaxCategories();
    const id = this.route.snapshot.paramMap.get('id');

    if (id) {
      // ── Edit mode: fetch existing org & ZATCA configuration ──
      this.isEditMode = true;
      this.submenuId = 8;
      this.submenuName = 'Organization List';
      this.submenuCode = 'org_list';

      this.isLoading = true;
      forkJoin({
        org: this.organizationService.getOrganization(+id),
        zatca: this.organizationService.getZatcaConfig(+id).pipe(
          catchError((err) => {
            console.warn('Failed to load ZATCA config for organization:', err);
            return of(null);
          })
        )
      }).subscribe({
        next: ({ org, zatca }) => {
          this.form = {
            ...org,
            metadata: {
              ...org.metadata,
              ui_theme: org.metadata?.ui_theme === 'modern' ? 'modern' : 'legacy',
            },
          };
          this.zatcaSeller = { ...this.zatcaSeller, ...org.metadata?.zatca?.seller };
          this.zatcaEnabled = !!(org.metadata?.zatca?.enabled ?? zatca?.enabled);
          this.isLoading = false;
        },
        error: (err) => {
          console.error('Failed to load organization:', err);
          this.isLoading = false;
          this.navigateBack();
        }
      });
    } else {
      this.isEditMode = false;
      this.submenuId = 9;
      this.submenuName = 'Add Organization';
      this.submenuCode = 'add_org';
      this.zatcaEnabled = false;
    }
  }

  selectUiTheme(theme: 'legacy' | 'modern'): void {
    this.form.metadata = { ...this.form.metadata, ui_theme: theme };
  }

  fetchActiveTaxCategories(): void {
    this.isLoadingTaxCategories = true;
    this.http.get<{ data?: TaxCategoryOption[] }>(`${environment.baseUrl}/api/tax-categories/active`).subscribe({
      next: response => {
        this.taxCategories = response?.data ?? [];
        this.isLoadingTaxCategories = false;
      },
      error: err => {
        console.error('Failed to load active tax categories:', err);
        this.taxCategories = [];
        this.isLoadingTaxCategories = false;
      },
    });
  }

  // ── Validation ──
  validate(): boolean {
    this.errors = {};

    if (!this.form.name?.trim()) {
      this.errors['name'] = 'Organization name is required';
    }
    if (!this.form.code?.trim()) {
      this.errors['code'] = 'Organization code is required';
    }
    if (!this.form.currency_code) {
      this.errors['currency_code'] = 'Please select a currency';
    }
    if (this.zatcaEnabled) {
      if (!this.form.tax_id?.trim()) {
        this.errors.tax_id = 'Tax ID is required when ZATCA is enabled';
      }
      for (const field of this.zatcaSellerFields) {
        if (!this.zatcaSeller[field.key]?.trim()) {
          this.errors[field.key] = `${field.label} is required`;
        }
      }
    }

    return Object.keys(this.errors).length === 0;
  }

  // ── Submit ──
  onSubmit(): void {
    if (this.isLoading) return;
    if (!this.validate()) return;
    if (this.isSaving) return;

    this.isSaving = true;
    const payload: Organization = {
      ...this.form,
      metadata: {
        ...this.form.metadata,
        zatca: {
          ...this.form.metadata?.zatca,
          seller: { ...this.form.metadata?.zatca?.seller, ...this.zatcaSeller },
          enabled: this.zatcaEnabled
        }
      }
    };

    if (this.isEditMode) {
      // Save metadata before synchronizing the existing ZATCA toggle endpoint.
      this.organizationService.updateOrganization(this.form.id!, payload).pipe(
        switchMap(() => this.organizationService.updateZatcaConfig(this.form.id!, { enabled: this.zatcaEnabled }).pipe(
          catchError((zatcaErr) => {
            console.error('Failed to update ZATCA configuration:', zatcaErr);
            this.toasty.warning('Organization updated, but ZATCA configuration could not be saved');
            return of(null);
          })
        ))
      ).subscribe({
        next: () => {
          this.toasty.success('Organization updated successfully');
          this.navigateBack();
        },
        error: (err) => {
          console.error('Failed to update organization:', err);
          this.toasty.error(err?.error?.message || 'Failed to update organization');
          this.isSaving = false;
        }
      });
    } else {
      // ── Create: First create organization, then hit ZATCA PUT endpoint ──
      this.organizationService.createOrganization(payload).pipe(
        switchMap((createdOrg: Organization) => {
          const orgId = createdOrg?.id || (createdOrg as any)?.data?.id;
          if (!orgId) {
            return of(null);
          }
          return this.organizationService.updateZatcaConfig(orgId, { enabled: this.zatcaEnabled }).pipe(
            catchError((zatcaErr) => {
              console.error('Organization created, but failed to configure ZATCA:', zatcaErr);
              this.toasty.warning('Organization created, but ZATCA configuration could not be saved');
              return of(null);
            })
          );
        })
      ).subscribe({
        next: () => {
          this.toasty.success('Organization created successfully');
          this.navigateBack();
        },
        error: (err) => {
          console.error('Failed to create organization:', err);
          this.toasty.error(err?.error?.message || 'Failed to create organization');
          this.isSaving = false;
        }
      });
    }
  }

  // ── Navigation ──
  navigateBack(): void {
    this.router.navigate(['admin/organizations/list']);
  }
}
