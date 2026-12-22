import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { ToastyService } from '../../../../core/services/toasty.service';
import { environment } from '../../../../../environments/environment';

interface TaxCategory {
  id: number;
  name: string;
  code: string;
  taxRate: number | string;
  isInclusive: boolean;
  isActive: boolean;
}

interface TaxForm {
  id: number | null;
  name: string;
  code: string;
  taxRate: string;
  isInclusive: boolean;
  isActive: boolean;
}

@Component({
  selector: 'app-tax-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './tax-settings.component.html',
  styleUrl: './tax-settings.component.scss',
})
export class TaxSettingsComponent implements OnInit {
  taxCategories: TaxCategory[] = [];
  isLoading = false;
  loadError = '';
  isSaving = false;
  formOpen = false;
  form: TaxForm = this.emptyForm();
  private apiBaseUrl = environment.baseUrl;

  constructor(
    private http: HttpClient,
    private toasty: ToastyService,
  ) {}

  ngOnInit(): void {
    this.fetchTaxCategories();
  }

  fetchTaxCategories(): void {
    this.isLoading = true;
    this.loadError = '';
    this.http.get<any>(`${this.apiBaseUrl}/api/tax-categories`).subscribe({
      next: (res) => {
        const rows = Array.isArray(res?.data) ? res.data : [];
        this.taxCategories = rows.map((row: any) => ({
          id: Number(row.id),
          name: row.name ?? '',
          code: row.code ?? '',
          taxRate: row.tax_rate ?? 0,
          isInclusive: row.is_inclusive === true,
          isActive: row.is_active === true,
        }));
        this.isLoading = false;
      },
      error: (err) => {
        console.error('Failed to load tax categories', err);
        this.taxCategories = [];
        this.loadError = 'Failed to load tax categories. Check the connection and retry.';
        this.isLoading = false;
      },
    });
  }

  startCreate(): void {
    this.form = this.emptyForm();
    this.formOpen = true;
  }

  startEdit(category: TaxCategory): void {
    this.form = {
      id: category.id,
      name: category.name,
      code: category.code,
      taxRate: this.normalizeRate(category.taxRate),
      isInclusive: category.isInclusive,
      isActive: category.isActive,
    };
    this.formOpen = true;
  }

  cancelForm(): void {
    this.formOpen = false;
    this.form = this.emptyForm();
  }

  save(): void {
    if (this.isSaving) return;
    const name = this.form.name.trim();
    const code = this.form.code.trim();
    const rawRate =
      this.form.taxRate === null || this.form.taxRate === undefined
        ? ''
        : String(this.form.taxRate).trim();
    const rate = Number(rawRate);

    if (!name) {
      this.toasty.error('Tax category name is required.');
      return;
    }
    if (this.form.id === null && !code) {
      this.toasty.error('Tax category code is required.');
      return;
    }
    if (!rawRate || !Number.isFinite(rate) || rate < 0 || rate > 100) {
      this.toasty.error('Tax rate must be a number between 0 and 100.');
      return;
    }

    this.isSaving = true;
    const payload: any = {
      name,
      tax_rate: this.normalizeRate(rate),
      is_inclusive: this.form.isInclusive,
      is_active: this.form.isActive,
    };

    const request =
      this.form.id === null
        ? this.http.post<any>(`${this.apiBaseUrl}/api/tax-categories`, { ...payload, code })
        : this.http.put<any>(`${this.apiBaseUrl}/api/tax-categories/${this.form.id}`, payload);

    request.subscribe({
      next: () => {
        this.toasty.success(
          this.form.id === null ? 'Tax category created.' : 'Tax category updated.',
        );
        this.isSaving = false;
        this.cancelForm();
        this.fetchTaxCategories();
      },
      error: (err) => {
        console.error('Failed to save tax category', err);
        this.toasty.error(err?.error?.message || 'Saving the tax category failed.');
        this.isSaving = false;
      },
    });
  }

  toggleActive(category: TaxCategory): void {
    // The backend PATCH route binds is_active with `required`, which rejects
    // `false`, so a full update via PUT is used for both directions.
    const payload = {
      name: category.name,
      tax_rate: this.normalizeRate(category.taxRate),
      is_inclusive: category.isInclusive,
      is_active: !category.isActive,
    };
    this.http.put<any>(`${this.apiBaseUrl}/api/tax-categories/${category.id}`, payload).subscribe({
      next: () => {
        this.toasty.success(
          !category.isActive ? 'Tax category activated.' : 'Tax category deactivated.',
        );
        this.fetchTaxCategories();
      },
      error: (err) => {
        console.error('Failed to toggle tax category', err);
        this.toasty.error(err?.error?.message || 'Updating the tax category failed.');
      },
    });
  }

  deleteCategory(category: TaxCategory): void {
    if (!confirm(`Delete tax category "${category.name}" (${category.code})?`)) {
      return;
    }
    this.http.delete<any>(`${this.apiBaseUrl}/api/tax-categories/${category.id}`).subscribe({
      next: () => {
        this.toasty.success('Tax category deleted.');
        this.fetchTaxCategories();
      },
      error: (err) => {
        console.error('Failed to delete tax category', err);
        this.toasty.error(
          err?.error?.message || 'Deleting the tax category failed. It may be in use.',
        );
      },
    });
  }

  formatRate(rate: number | string): string {
    const value = Number(rate);
    return Number.isFinite(value) ? `${value.toFixed(2)}%` : '—';
  }

  private normalizeRate(rate: number | string): string {
    const value = Number(rate);
    return Number.isFinite(value) ? String(value) : '0';
  }

  private emptyForm(): TaxForm {
    return {
      id: null,
      name: '',
      code: '',
      taxRate: '15',
      isInclusive: false,
      isActive: true,
    };
  }
}
