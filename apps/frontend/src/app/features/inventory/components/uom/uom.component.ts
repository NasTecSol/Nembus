import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { firstValueFrom } from 'rxjs';
import { ToastyService } from '../../../../core/services/toasty.service';
import { AuthService } from '../../../../core/services/auth.service';
import { ERP_UI_KIT } from '../../../../shared/ui-kit';

// ── API shapes ──────────────────────────────────────────────────────────────

interface UomApiItem {
  id: number;
  code: string;
  name: string;
  uom_type: string;
  decimal_places: number;
  is_active: boolean;
  metadata?: Record<string, unknown>;
}

interface TemplateLevel {
  level_order: number;
  uom_id: number;
  uomCode: string;
  uomName: string;
  multiplier: number;
}

// ── View row ────────────────────────────────────────────────────────────────

interface UomRow {
  id: number;
  name: string;
  code: string;
  uomType: string;
  decimalPlaces: number;
  isActive: boolean;
  metadata?: Record<string, any>;
}

type UomStatusFilter = 'All Statuses' | 'Active' | 'Inactive';

// ── Component ────────────────────────────────────────────────────────────────

@Component({
  selector: 'app-uom',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: './uom.component.html',
  styleUrl: './uom.component.scss',
})
export class UomComponent implements OnInit, OnDestroy {
  private readonly baseUrl = environment.baseUrl;
  private readonly apiUrl = `${this.baseUrl}/api/uoms`;
  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  // ── List state ─────────────────────────────────────────────────────────────
  public isLoading = false;
  public errorMessage = '';
  public searchTerm = '';
  public statusFilter: UomStatusFilter = 'All Statuses';
  public readonly statusOptions: UomStatusFilter[] = ['All Statuses', 'Active', 'Inactive'];
  public currentPage = 1;
  public readonly pageSize = 10;
  public allRows: UomRow[] = [];

  // ── Modal state ─────────────────────────────────────────────────────────────
  public isModalOpen = false;
  public isSaving = false;
  public saveError = '';
  public editingId: number | null = null;

  // ── Form fields (match API) ─────────────────────────────────────────────────
  public form = {
    name: '',
    code: '',
    uomType: 'packaging',
    decimalPlaces: 0,
    isActive: true,
  };
  public readonly uomTypeOptions = ['packaging', 'weight', 'volume', 'length', 'area', 'count', 'time', 'quantity', 'other'];

  // ── Multiple Packaging templates state ──────────────────────────────────────
  public packagingTemplates: Array<{
    name: string;
    levels: Array<{ name: string; code: string; multiplier: number }>;
  }> = [
    { name: 'Template A', levels: [] }
  ];
  public activeTemplateIdx = 0;

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
    private readonly toasty: ToastyService,
    private readonly authService: AuthService
  ) {}

  public ngOnInit(): void {
    this.fetchUoms();
  }

  public ngOnDestroy(): void {
    if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
  }

  // ── Computed ────────────────────────────────────────────────────────────────

  public get filteredRows(): UomRow[] {
    const q = this.searchTerm.trim().toLowerCase();
    return this.allRows.filter((row) => {
      const matchesSearch =
        !q ||
        row.name.toLowerCase().includes(q) ||
        row.code.toLowerCase().includes(q) ||
        row.uomType.toLowerCase().includes(q);
      const matchesStatus =
        this.statusFilter === 'All Statuses' ||
        (this.statusFilter === 'Active' && row.isActive) ||
        (this.statusFilter === 'Inactive' && !row.isActive);
      return matchesSearch && matchesStatus;
    });
  }

  public get paginatedRows(): UomRow[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredRows.slice(start, start + this.pageSize);
  }

  public get totalPages(): number {
    return Math.max(1, Math.ceil(this.filteredRows.length / this.pageSize));
  }

  public get showingFrom(): number {
    return this.filteredRows.length === 0 ? 0 : (this.currentPage - 1) * this.pageSize + 1;
  }

  public get showingTo(): number {
    return Math.min(this.currentPage * this.pageSize, this.filteredRows.length);
  }

  public get pageTokens(): Array<number | '...'> {
    const total = this.totalPages;
    const cur = this.currentPage;
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const tokens: Array<number | '...'> = [1];
    if (cur > 3) tokens.push('...');
    for (let p = Math.max(2, cur - 1); p <= Math.min(total - 1, cur + 1); p++) tokens.push(p);
    if (cur < total - 2) tokens.push('...');
    tokens.push(total);
    return tokens;
  }

  // ── Filter state helpers ───────────────────────────────────────────────────

  public get isAllUomSelected(): boolean {
    return this.searchTerm.trim() === '' && this.statusFilter === 'All Statuses';
  }

  public resetFiltersToShowAll(): void {
    this.searchTerm = '';
    this.statusFilter = 'All Statuses';
    this.currentPage = 1;
  }

  // ── Table actions ────────────────────────────────────────────────────────────

  public onSearchChange(): void {
    if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
    this.searchDebounceTimer = setTimeout(() => { this.currentPage = 1; }, 200);
  }

  public onStatusFilterChange(): void { this.currentPage = 1; }

  public setPage(page: number): void {
    if (page >= 1 && page <= this.totalPages) this.currentPage = page;
  }

  public prevPage(): void { this.setPage(this.currentPage - 1); }
  public nextPage(): void { this.setPage(this.currentPage + 1); }

  public refresh(): void { this.fetchUoms(); }

  public trackByRow(_i: number, row: UomRow): number { return row.id; }

  public getTypeClass(type: string): string {
    const map: Record<string, string> = {
      packaging: 'bg-[#ecfdf3] text-[#027a48]',
      weight: 'bg-[#fdf2fa] text-[#c11574]',
      volume: 'bg-[#fff7ed] text-[#c4320a]',
      length: 'bg-[#f0f9ff] text-[#026aa2]',
      area: 'bg-[#fefce8] text-[#854d0e]',
      count: 'bg-[#f1f5f9] text-[#475467]',
      time: 'bg-[#eff8ff] text-[#175cd3]',
      quantity: 'bg-[#f0fdf4] text-[#16a34a]',
      other: 'bg-[#f4f3ff] text-[#6941c6]',
    };
    return map[type?.toLowerCase()] ?? 'bg-[#f2f4f7] text-[#667085]';
  }

  public getInitials(name: string): string {
    return (name || '').trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('');
  }

  public async toggleActive(row: UomRow): Promise<void> {
    const prev = row.isActive;
    row.isActive = !row.isActive;
    try {
      await firstValueFrom(
        this.http.patch(`${this.apiUrl}/${row.id}`, { is_active: row.isActive }, { headers: this.getHeaders() })
      );
      this.toasty.success(`UOM status updated to ${row.isActive ? 'Active' : 'Inactive'}.`, 'UOM Updated');
    } catch {
      row.isActive = prev;
      this.toasty.error('Failed to update status.', 'Error');
    }
  }

  // ── Modal: open/close ────────────────────────────────────────────────────────

  public openAddModal(): void {
    this.editingId = null;
    this.form = { name: '', code: '', uomType: 'packaging', decimalPlaces: 0, isActive: true };
    this.packagingTemplates = [{ name: 'Template A', levels: [] }];
    this.activeTemplateIdx = 0;
    this.saveError = '';
    this.isModalOpen = true;
  }

  public openEditModal(row: UomRow): void {
    this.editingId = row.id;
    this.form = {
      name: row.name,
      code: row.code,
      uomType: row.uomType,
      decimalPlaces: row.decimalPlaces,
      isActive: row.isActive,
    };
    this.packagingTemplates = [];

    // Hydrate packaging templates if there is a hierarchy in metadata
    if (row.metadata && Array.isArray(row.metadata['packaging_templates'])) {
      const savedTemplates = row.metadata['packaging_templates'];
      savedTemplates.forEach((savedTpl: any) => {
        const levels: Array<{ name: string; code: string; multiplier: number }> = [];
        if (Array.isArray(savedTpl.hierarchy)) {
          const sorted = [...savedTpl.hierarchy].sort((a: any, b: any) => a.level_order - b.level_order);
          // Skip the base level (order === 1) as it maps to the main form inputs
          const startIndex = sorted[0]?.level_order === 1 ? 1 : 0;
          for (let i = startIndex; i < sorted.length; i++) {
            levels.push({
              name: sorted[i].uom_name || '',
              code: (sorted[i].uom_code || '').toUpperCase(),
              multiplier: Number(sorted[i].multiplier) || 1,
            });
          }
        }
        this.packagingTemplates.push({
          name: savedTpl.name || 'Packaging Path',
          levels
        });
      });
    } else if (row.metadata && Array.isArray(row.metadata['packaging_hierarchy'])) {
      // Backwards compatibility for single hierarchy metadata format
      const hierarchy = row.metadata['packaging_hierarchy'];
      const sorted = [...hierarchy].sort((a: any, b: any) => a.level_order - b.level_order);
      const levels: Array<{ name: string; code: string; multiplier: number }> = [];
      const startIndex = sorted[0]?.level_order === 1 ? 1 : 0;
      for (let i = startIndex; i < sorted.length; i++) {
        levels.push({
          name: sorted[i].uom_name || '',
          code: (sorted[i].uom_code || '').toUpperCase(),
          multiplier: Number(sorted[i].multiplier) || 1,
        });
      }
      this.packagingTemplates.push({ name: 'Template A', levels });
    }

    if (this.packagingTemplates.length === 0) {
      this.packagingTemplates.push({ name: 'Template A', levels: [] });
    }
    this.activeTemplateIdx = 0;
    this.saveError = '';
    this.isModalOpen = true;
  }

  public closeModal(): void {
    this.isModalOpen = false;
    this.saveError = '';
  }

  // ── Packaging hierarchy builder ────────────────────────────────────────────

  public get activeTemplate() {
    return this.packagingTemplates[this.activeTemplateIdx] || this.packagingTemplates[0];
  }

  public addPackagingTemplate(): void {
    const nextChar = String.fromCharCode(65 + this.packagingTemplates.length);
    this.packagingTemplates.push({
      name: `Template ${nextChar}`,
      levels: []
    });
    this.activeTemplateIdx = this.packagingTemplates.length - 1;
  }

  public removePackagingTemplate(idx: number, event: Event): void {
    event.stopPropagation();
    if (this.packagingTemplates.length > 1) {
      this.packagingTemplates.splice(idx, 1);
      if (this.activeTemplateIdx >= this.packagingTemplates.length) {
        this.activeTemplateIdx = this.packagingTemplates.length - 1;
      }
    } else {
      this.packagingTemplates[0] = { name: 'Template A', levels: [] };
      this.activeTemplateIdx = 0;
    }
  }

  public selectTemplateTab(idx: number): void {
    this.activeTemplateIdx = idx;
  }

  public addCustomLevel(): void {
    this.activeTemplate.levels.push({ name: '', code: '', multiplier: 1 });
  }

  public removeCustomLevel(idx: number): void {
    const levels = this.activeTemplate.levels;
    if (idx >= 0 && idx < levels.length) {
      levels.splice(idx, 1);
    }
  }

  public onLevelUomChange(lvl: { name: string; code: string; multiplier: number }): void {
    const found = this.allRows.find(u => u.code.trim().toUpperCase() === lvl.code.trim().toUpperCase());
    if (found) {
      lvl.name = found.name;
    }
  }

  public getAvailableUoms(currentLvlCode: string): UomRow[] {
    const baseCode = (this.form.code || '').trim().toUpperCase();
    const selectedCodes = this.activeTemplate.levels
      .map(lvl => (lvl.code || '').trim().toUpperCase())
      .filter(c => c !== currentLvlCode.trim().toUpperCase());

    return this.allRows.filter(uom => {
      const code = (uom.code || '').trim().toUpperCase();
      return code !== baseCode && !selectedCodes.includes(code);
    });
  }

  public get dynamicLevels(): TemplateLevel[] {
    const list: TemplateLevel[] = [];
    const baseCode = (this.form.code || this.form.name || 'BASE').toUpperCase();
    list.push({
      level_order: 1,
      uom_id: 0,
      uomCode: baseCode,
      uomName: this.form.name || 'Base',
      multiplier: 1
    });

    this.activeTemplate.levels.forEach((lvl, idx) => {
      list.push({
        level_order: idx + 2,
        uom_id: 0,
        uomCode: (lvl.code || '').toUpperCase(),
        uomName: lvl.name || '',
        multiplier: lvl.multiplier || 1
      });
    });
    return list;
  }

  public getNextLevelMultiplier(idx: number): number | undefined {
    return this.dynamicLevels[idx + 1]?.multiplier;
  }

  public get exampleConversion(): string {
    const baseCode = (this.form.code || this.form.name || 'BASE').toUpperCase();
    const formulaParts: string[] = [];
    let prevCode = baseCode;
    for (const lvl of this.activeTemplate.levels) {
      const curCode = (lvl.code || 'LEVEL').toUpperCase();
      const m = lvl.multiplier || 1;
      formulaParts.push(`${m} ${prevCode} = 1 ${curCode}`);
      prevCode = curCode;
    }
    return formulaParts.join(', ') || 'No conversions defined';
  }

  // ── Modal: save ──────────────────────────────────────────────────────────────

  public async saveUom(): Promise<void> {
    if (!this.form.name.trim() || !this.form.code.trim()) {
      this.saveError = 'Name and Code are required.';
      return;
    }

    this.isSaving = true;
    this.saveError = '';
    try {
      const payloadTemplates = this.packagingTemplates.map((tpl) => {
        const hierarchy = [
          {
            level_order: 1,
            uom_name: this.form.name.trim(),
            uom_code: this.form.code.trim().toUpperCase(),
            multiplier: 1,
          },
          ...tpl.levels.map((lvl, index) => ({
            level_order: index + 2,
            uom_name: lvl.name.trim(),
            uom_code: lvl.code.trim().toUpperCase(),
            multiplier: Number(lvl.multiplier) || 1,
          })),
        ];
        return {
          name: tpl.name.trim(),
          hierarchy
        };
      });

      // Build the base payload required by the backend UOM model
      const payload: Record<string, any> = {
        name: this.form.name.trim(),
        uom_type: this.form.uomType,
        decimal_places: Number(this.form.decimalPlaces),
        is_active: this.form.isActive,
        metadata: {
          packaging_templates: payloadTemplates,
        },
      };

      let uomId = this.editingId;
      if (this.editingId === null) {
        // Create mode (POST) includes code field
        payload['code'] = this.form.code.trim().toUpperCase();
        console.log('[UOM Create] POST /api/uoms payload:', JSON.stringify(payload, null, 2));
        const res = await firstValueFrom(
          this.http.post<any>(this.apiUrl, payload, { headers: this.getHeaders() })
        );
        uomId = res?.data?.id ?? res?.id;
        this.toasty.success('Unit of measurement created successfully.', 'UOM Created');
      } else {
        // Edit mode (PUT) uses specific structure without code
        console.log('[UOM Update] PUT /api/uoms/' + this.editingId + ' payload:', JSON.stringify(payload, null, 2));
        await firstValueFrom(this.http.put(`${this.apiUrl}/${this.editingId}`, payload, { headers: this.getHeaders() }));
        this.toasty.success('Unit of measurement updated successfully.', 'UOM Updated');
      }

      // Sync packaging templates to backend pipeline if uomId exists
      if (uomId) {
        const templatesToSave = this.packagingTemplates
          .filter((tpl) => tpl.levels && tpl.levels.length > 0)
          .map((tpl) => {
            const levels = [
              {
                level_order: 1,
                uom_code: this.form.code.trim().toUpperCase(),
                multiplier: (1).toFixed(6),
              },
              ...tpl.levels.map((lvl, index) => ({
                level_order: index + 2,
                uom_code: lvl.code.trim().toUpperCase(),
                multiplier: Number(lvl.multiplier).toFixed(6),
              })),
            ];
            const template_code = [1, ...tpl.levels.map((lvl) => lvl.multiplier || 1)].join('-');
            return {
              template_name: tpl.name.trim() || 'Standard Pattern',
              template_code,
              template_active: true,
              levels,
            };
          });

        const pipelinePayload = {
          organization_id: this.getOrganizationId(),
          uom_id: uomId,
          templates: templatesToSave,
        };

        console.log('[Packaging Templates Pipeline] POST /api/uom-packaging-templates/pipeline payload:', JSON.stringify(pipelinePayload, null, 2));
        await firstValueFrom(
          this.http.post(
            `${this.baseUrl}/api/uom-packaging-templates/pipeline`,
            pipelinePayload,
            { headers: this.getHeaders() }
          )
        );
      }

      this.closeModal();
      await this.fetchUoms();
    } catch (err: any) {
      console.error('[UOM Save] failed:', err);
      this.saveError = err?.error?.message || 'Failed to save. Please try again.';
      this.toasty.error(this.saveError, 'Save Failed');
    } finally {
      this.isSaving = false;
    }
  }

  // ── Private: API ─────────────────────────────────────────────────────────────

  private async fetchUoms(): Promise<void> {
    this.isLoading = true;
    this.errorMessage = '';
    try {
      const resp = await firstValueFrom(
        this.http.get<{ statusCode: number; data: UomApiItem[] }>(this.apiUrl, { headers: this.getHeaders() })
      );
      this.allRows = (resp?.data ?? []).map((item) => ({
        id: item.id,
        name: item.name ?? '',
        code: item.code ?? '',
        uomType: item.uom_type ?? '',
        decimalPlaces: item.decimal_places ?? 0,
        isActive: item.is_active !== false,
        metadata: item.metadata || {},
      }));
      this.currentPage = 1;
    } catch {
      this.errorMessage = 'Unable to load units of measurement.';
      this.allRows = [];
    } finally {
      this.isLoading = false;
    }
  }

  private getHeaders(): HttpHeaders {
    const tenantId = localStorage.getItem('tenantId') ?? '';
    const token = localStorage.getItem('token') || localStorage.getItem('authToken') || '';
    return new HttpHeaders({
      'Content-Type': 'application/json',
      'x-tenant-id': tenantId,
      Authorization: `Bearer ${token}`,
    });
  }

  private getOrganizationId(): number {
    return this.authService.getOrganizationId();
  }
}
