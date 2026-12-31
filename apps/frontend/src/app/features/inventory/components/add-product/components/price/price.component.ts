import { ChangeDetectorRef, Component, EventEmitter, Input, OnDestroy, OnInit, Output } from "@angular/core";
import { TranslateModule } from "@ngx-translate/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { HttpClient } from "@angular/common/http";
import { catchError, forkJoin, of, Subscription, tap } from "rxjs";
import { environment } from "../../../../../../../environments/environment";
import { AddProductService } from "../../../../../../core/services/add-product.service";
import { ToastyService } from "../../../../../../core/services/toasty.service";

export interface PricingRow {
  id?: number;
  barcodeId?: number;
  originalBarcode?: string;
  originalPrice?: number | null;
  originalMinQty?: number | null;
  originalMaxQty?: number | null;
  uomId: number | null;
  uomName?: string;
  priceListId: number | null;
  productVariantId: number | null;
  barcode: string;
  price: number | null;
  minQty: number | null;
  maxQty: number | null;
  duplicateError?: boolean;
  isManualPrice?: boolean;
  isDeleting?: boolean;
}

export interface UnitOption {
  uomId: number;
  label: string;
  multiplierToBase: number;
  isBase: boolean;
}

export interface UomRow {
  conversionId?: number;
  parentUomId?: number;
  originalConversionFactor?: number | null;
  uomId: string | null;
  uomName: string;
  convFactor: number | null;
  convUnit: string;
  priceListId: number | null;
  productVariantId: number | null;
  barcode: string;
  price: number | null;
  minQty: number | null;
  maxQty: number | null;
  duplicateError?: boolean;
  isManualPrice?: boolean;
}

export interface PackagingTemplate {
  id: number;
  organization_id: number;
  name: string;
  code: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
  levels?: any[];
}

@Component({
  selector: "add-price",
  standalone: true,
  imports: [TranslateModule, FormsModule, CommonModule],
  templateUrl: "./price.component.html",
})
export class PriceComponent implements OnInit, OnDestroy {
  @Output() stepComplete = new EventEmitter<void>();
  @Output() backStep = new EventEmitter<void>();
  @Input() isEditMode = false;
  @Input() previousStepLabel = "Inventory";
  apiUrl = environment.baseUrl;
  baseUnit: string = "";
  baseUomId: number | null = null;
  currencySymbol = "SAR ";
  hasVariants = false;
  productVariants: { id: number; name: string }[] = [];
  selectedEditVariantId: number | null = null;
  private hasChosenEditVariant = false;

  priceList: { id: number; name: string }[] = [];
  uomOptions: { value: string; label: string; code?: string }[] = [];
  pricingRows: PricingRow[] = [this.emptyPricingRow()];
  pendingPriceDelete: PricingRow | null = null;
  isUpdatingUomConversions = false;
  uomRows: UomRow[] = [];
  packagingTemplates: PackagingTemplate[] = [];
  selectedPackagingTemplateId: number | null = null;
  selectedPackagingTemplate: PackagingTemplate | null = null;
  isDropdownOpen = false;
  searchQuery = '';
  saveAsTemplate = true;
  customTemplateName = '';
  templateNameError = false;
  private baseUomData: any = null;

  get filteredTemplates(): PackagingTemplate[] {
    const q = this.searchQuery.trim().toLowerCase();
    if (!q) return this.packagingTemplates;
    return this.packagingTemplates.filter(t =>
      (t.name || '').toLowerCase().includes(q) ||
      (t.code || '').toLowerCase().includes(q)
    );
  }

  private variantsSub?: Subscription;

  constructor(
    private http: HttpClient,
    private addProductService: AddProductService,
    private cdr: ChangeDetectorRef,
    private toasty: ToastyService
  ) { }

  ngOnInit(): void {
    this.fetchPriceLists();
    this.fetchUomOptions();

    this.hasVariants = !!this.addProductService.getPayload()?.has_variants;
    this.currencySymbol = (this.addProductService.getCurrencyCode() || 'SAR') + ' ';

    const product = this.addProductService.getCreatedProduct();
    const rawBaseUomId = product?.base_uom_id ?? this.addProductService.getPayload()?.base_uom_id;

    if (rawBaseUomId) {
      this.baseUomId = Number(rawBaseUomId);
      this.http.get<any>(`${this.apiUrl}/api/uoms/${this.baseUomId}`).subscribe({
        next: (res) => {
          if (res?.data) {
            this.baseUomData = res.data;
            this.baseUnit = res.data.code || res.data.name || "";
            this.addProductService.setBaseUnit(this.baseUnit);
            this.packagingTemplates = this.mapPackagingTemplatesFromUom(res.data);
          } else {
            this.fetchPackagingTemplates();
          }
          this.syncBaseUomOnRows();
        },
        error: (err) => {
          console.error('Failed to fetch UOM by id', err);
          this.baseUnit = this.addProductService.getBaseUnit() ?? "";
          this.fetchPackagingTemplates();
        }
      });
    } else {
      this.baseUnit = this.addProductService.getBaseUnit() ?? "";
      this.fetchPackagingTemplates();
    }

    this.loadCreatedVariants();
    this.loadExistingPrices();
    this.variantsSub = this.addProductService
      .getCreatedProductVariants$()
      .subscribe(() => {
        this.loadCreatedVariants();
        this.loadExistingPrices();
      });
  }

  ngOnDestroy(): void {
    this.variantsSub?.unsubscribe();
  }

  get pricingGridTemplate(): string {
    return this.hasVariants
      ? "100px 1fr 160px 100px 100px 180px 160px 52px"
      : "100px 1fr 160px 100px 100px 52px";
  }

  get uomGridTemplate(): string {
    return this.hasVariants
      ? "44px 150px 20px 110px 110px 1fr 85px 85px 120px 180px 160px 52px"
      : "44px 150px 20px 110px 110px 1fr 85px 85px 120px 52px";
  }

  fetchPriceLists(): void {
    this.http.get<any>(`${this.apiUrl}/api/price-lists/active`).subscribe((res) => {
      this.priceList = res.data.map((pl: any) => ({ id: pl.id, name: pl.name }));
      if (this.priceList.length > 0) {
        this.pricingRows.forEach((row) => {
          if (!row.priceListId) {
            row.priceListId = this.priceList[0].id;
          }
        });
      }
    });
  }

  fetchUomOptions(): void {
    this.http.get<any>(`${this.apiUrl}/api/uoms/active`).subscribe((res) => {
      this.uomOptions = (res?.data || []).map((u: any) => ({
        value: String(u.id),
        label: u.name,
        code: u.code,
      }));
      this.loadExistingUomConversions();
    });
  }

  private mapPackagingTemplatesFromUom(uom: any): PackagingTemplate[] {
    const rawTemplates = uom?.metadata?.packaging_templates;
    if (!Array.isArray(rawTemplates)) {
      return [];
    }

    return rawTemplates
      .map((t: any, index: number) => {
        const rawLevels = Array.isArray(t?.hierarchy)
          ? t.hierarchy
          : Array.isArray(t?.levels)
            ? t.levels
            : [];
        const levels = [...rawLevels].sort(
          (a: any, b: any) => Number(a?.level_order ?? 0) - Number(b?.level_order ?? 0)
        );
        const code = String(
          t?.code ||
            levels
              .map((lvl: any) => lvl?.multiplier)
              .filter((m: any) => m !== undefined && m !== null && m !== "")
              .join("-")
        );

        return {
          id: Number(t?.id ?? index + 1),
          organization_id: Number(t?.organization_id ?? 0),
          name: String(t?.name ?? ""),
          code,
          is_active: t?.is_active !== false,
          levels,
        };
      })
      .filter((t: PackagingTemplate) => t.is_active !== false && !!t.name && (t.levels?.length ?? 0) > 0);
  }

  fetchPackagingTemplates(): void {
    const baseUomId = Number(this.addProductService.getPayload()?.base_uom_id || this.baseUomId);
    if (!baseUomId) {
      this.packagingTemplates = [];
      return;
    }
    this.http
      .get<any>(`${this.apiUrl}/api/uoms/${baseUomId}`)
      .subscribe({
        next: (res) => {
          this.baseUomData = res?.data ?? null;
          this.packagingTemplates = this.mapPackagingTemplatesFromUom(res?.data);
        },
        error: () => {
          this.packagingTemplates = [];
        },
      });
  }

  availablePriceLists(_currentIndex: number): { id: number; name: string }[] {
    return this.priceList;
  }

  get availableUnits(): UnitOption[] {
    const units: UnitOption[] = [];
    if (this.baseUomId) {
      units.push({
        uomId: this.baseUomId,
        label: this.baseUnit || "Base",
        multiplierToBase: 1,
        isBase: true,
      });
    }

    const baseLabel = this.baseUnit || "-";
    let runningMultiplier = 1;
    for (const row of this.uomRows) {
      const id = Number(row.uomId || 0);
      const factor = Number(row.convFactor || 0);
      if (!id || factor <= 0) continue;

      if (!row.convUnit || row.convUnit === baseLabel) {
        runningMultiplier = factor;
      } else {
        runningMultiplier = runningMultiplier * factor;
      }

      if (!units.some((u) => u.uomId === id)) {
        const unitName = row.uomName || this.uomOptions.find(option => option.value === String(id))?.label || `UOM #${id}`;
        const parentUnit = row.convUnit || baseLabel;
        units.push({
          uomId: id,
          label: `${unitName} (${factor} ${parentUnit})`,
          multiplierToBase: runningMultiplier,
          isBase: false,
        });
      }
    }

    // A product can have legacy/direct prices in a UOM without a corresponding
    // conversion row. Keep those saved price UOMs selectable in edit mode.
    for (const row of this.pricingRows) {
      const id = Number(row.uomId || 0);
      if (!id || units.some(unit => unit.uomId === id)) continue;
      const option = this.uomOptions.find(unit => Number(unit.value) === id);
      units.push({
        uomId: id,
        label: row.uomName || option?.label || `UOM #${id}`,
        multiplierToBase: 1,
        isBase: false,
      });
    }
    return units;
  }

  get hasPackUnits(): boolean {
    return this.availableUnits.some((u) => !u.isBase);
  }

  private syncBaseUomOnRows(): void {
    if (!this.baseUomId) return;
    this.pricingRows.forEach((row) => {
      if (!row.uomId) {
        row.uomId = this.baseUomId;
      }
    });
    this.uomRows.forEach((row) => {
      if (row.parentUomId === this.baseUomId) {
        row.convUnit = this.baseUnit || "-";
      }
    });
  }

  autoFillPackPrices(): void {
    const packUnits = this.availableUnits.filter((u) => !u.isBase);
    if (packUnits.length === 0) return;

    const baseRows = this.pricingRows.filter(
      (r) =>
        Number(r.uomId) === Number(this.baseUomId) &&
        r.priceListId &&
        r.price != null &&
        r.price !== ("" as any) &&
        !Number.isNaN(Number(r.price))
    );
    if (baseRows.length === 0) {
      this.toasty.warning("Enter a base unit price first to calculate pack prices.");
      return;
    }

    this.syncPackPricesFromBase(true, true);
  }

  onPricingPriceChange(index: number): void {
    const row = this.pricingRows[index];
    if (!row) return;

    if (Number(row.uomId) === Number(this.baseUomId)) {
      this.syncPackPricesFromBase(false, false);
    } else {
      row.isManualPrice = row.price != null && row.price !== ("" as any);
    }
  }

  syncPackPricesFromBase(showToast = false, overwriteManual = false): void {
    const packUnits = this.availableUnits.filter((u) => !u.isBase);
    if (packUnits.length === 0) return;

    const baseRows = this.pricingRows.filter(
      (r) =>
        Number(r.uomId) === Number(this.baseUomId) &&
        r.priceListId &&
        r.price != null &&
        r.price !== ("" as any) &&
        !Number.isNaN(Number(r.price))
    );
    if (baseRows.length === 0) return;

    const nextRows = [...this.pricingRows];
    let addedOrUpdated = 0;

    for (const baseRow of baseRows) {
      for (const pack of packUnits) {
        const calculatedPrice = Number((Number(baseRow.price) * pack.multiplierToBase).toFixed(2));
        const existingIdx = nextRows.findIndex(
          (r) =>
            Number(r.uomId) === pack.uomId &&
            Number(r.priceListId) === Number(baseRow.priceListId) &&
            (!this.hasVariants || Number(r.productVariantId) === Number(baseRow.productVariantId))
        );

        if (existingIdx >= 0) {
          if (overwriteManual || !nextRows[existingIdx].isManualPrice) {
            if (nextRows[existingIdx].price !== calculatedPrice) {
              nextRows[existingIdx] = {
                ...nextRows[existingIdx],
                price: calculatedPrice,
                isManualPrice: false,
              };
              addedOrUpdated++;
            }
          }
        } else {
          nextRows.push({
            uomId: pack.uomId,
            priceListId: baseRow.priceListId,
            productVariantId: baseRow.productVariantId,
            barcode: "",
            price: calculatedPrice,
            minQty: baseRow.minQty ?? 0,
            maxQty: baseRow.maxQty ?? 0,
            duplicateError: false,
            isManualPrice: false,
          });
          addedOrUpdated++;
        }
      }
    }

    this.pricingRows = nextRows;
    this.clearPricingErrors();
    if (showToast && addedOrUpdated > 0) {
      this.toasty.success("Pack prices calculated from base price.");
    }
  }

  addPricingRow(): void {
    const row = this.emptyPricingRow();
    if (this.isEditMode && this.hasVariants) {
      row.productVariantId = this.selectedEditVariantId;
    }
    this.pricingRows.push(row);
  }

  shouldShowPricingRow(row: PricingRow): boolean {
    return !this.isEditMode ||
      !this.hasVariants ||
      row.productVariantId === this.selectedEditVariantId;
  }

  onEditVariantChange(variantId: number | null): void {
    this.selectedEditVariantId = variantId;
    this.hasChosenEditVariant = true;
  }

  get hasVisiblePricingRows(): boolean {
    return this.pricingRows.some(row => this.shouldShowPricingRow(row));
  }

  removePricingRow(index: number): void {
    const row = this.pricingRows[index];
    if (this.isEditMode && row?.id) {
      this.pendingPriceDelete = row;
      return;
    }

    if (this.pricingRows.length > 1) {
      this.removePricingRowAt(index);
    }
  }

  cancelPriceDelete(): void {
    if (this.pendingPriceDelete?.isDeleting) return;
    this.pendingPriceDelete = null;
  }

  confirmPriceDelete(): void {
    const row = this.pendingPriceDelete;
    if (!row?.id || row.isDeleting) return;

    row.isDeleting = true;
    this.addProductService.deleteProductPrice(row.id).subscribe({
      next: () => {
        const index = this.pricingRows.indexOf(row);
        if (index >= 0) {
          this.removePricingRowAt(index);
        }
        this.pendingPriceDelete = null;
        this.toasty.success("Price deleted successfully.");
      },
      error: () => {
        row.isDeleting = false;
        this.toasty.error("Failed to delete price.");
      },
    });
  }

  private removePricingRowAt(index: number): void {
    this.pricingRows.splice(index, 1);
    if (this.pricingRows.length === 0) {
      this.pricingRows.push(this.emptyPricingRow());
    }
    this.clearPricingErrors();
  }

  onPricingChange(index: number): void {
    this.checkPricingDuplicate(this.pricingRows[index], index);
  }

  private checkPricingDuplicate(row: PricingRow, index: number): boolean {
    const isDuplicate = this.pricingRows.some(
      (r, i) =>
        i !== index &&
        r.uomId !== null &&
        row.uomId !== null &&
        Number(r.uomId) === Number(row.uomId) &&
        r.priceListId !== null &&
        row.priceListId !== null &&
        Number(r.priceListId) === Number(row.priceListId) &&
        (!this.hasVariants ||
          (r.productVariantId !== null &&
            row.productVariantId !== null &&
            Number(r.productVariantId) === Number(row.productVariantId)))
    );
    row.duplicateError = isDuplicate;
    return isDuplicate;
  }

  private clearPricingErrors(): void {
    this.pricingRows.forEach((r) => (r.duplicateError = false));
    this.pricingRows.forEach((r, i) => this.checkPricingDuplicate(r, i));
  }

  private emptyPricingRow(): PricingRow {
    return {
      uomId: this.baseUomId,
      priceListId: this.priceList[0]?.id ?? null,
      productVariantId: null,
      barcode: "",
      price: null,
      minQty: null,
      maxQty: null,
      duplicateError: false,
    };
  }

  getConvUnitOptions(rowIndex: number): string[] {
    const options = new Set<string>([this.baseUnit || "-"]);
    if (this.isEditMode) {
      const currentUomId = this.uomRows[rowIndex]?.uomId;
      this.uomOptions.forEach((unit) => {
        if (unit.value !== currentUomId) {
          options.add(unit.label);
        }
      });
    } else {
      for (let i = 0; i < rowIndex; i++) {
        const prev = this.uomRows[i];
        if (prev?.uomName) options.add(prev.uomName);
      }
    }
    if (this.isEditMode) {
      const currentParent = this.uomRows[rowIndex]?.convUnit;
      if (currentParent) options.add(currentParent);
    }
    return Array.from(options);
  }

  onUomChange(index: number): void {
    const row = this.uomRows[index];
    if (row.uomId) {
      const match = this.uomOptions.find((opt) => opt.value === row.uomId);
      row.uomName = match?.label ?? "";
    } else {
      row.uomName = "";
    }

    row.convUnit = this.baseUnit || "-";
    row.duplicateError = false;
    this.checkUomDuplicate(row, index);
    this.syncNextConvUnit(index);
    this.syncPackPricesFromBase(false, false);
    this.cdr.detectChanges();
  }

  onUomPriceListChange(index: number): void {
    this.checkUomDuplicate(this.uomRows[index], index);
  }

  startCustomPack(): void {
    this.selectedPackagingTemplate = null;
    this.selectedPackagingTemplateId = null;
    this.saveAsTemplate = true;
    this.templateNameError = false;

    const box = this.createPresetPackRow(["BOX", "Box"], this.baseUnit || "-");
    const carton = this.createPresetPackRow(
      ["CTN", "Carton"],
      box.uomName || this.baseUnit || "-"
    );
    this.uomRows = [box, carton];
    this.clearUomErrors();
    this.syncPackPricesFromBase(false, false);
    this.cdr.detectChanges();
  }

  private createPresetPackRow(names: string[], parentUnit: string): UomRow {
    const row = this.emptyUomRow();
    const option = this.uomOptions.find(unit =>
      names.some(name =>
        unit.code?.toLowerCase() === name.toLowerCase() ||
        unit.label.toLowerCase() === name.toLowerCase()
      )
    );

    row.uomId = option?.value || null;
    row.uomName = option?.label || "";
    row.convUnit = parentUnit;
    return row;
  }

  addUomRow(): void {
    const last = this.uomRows[this.uomRows.length - 1];
    const newRow = this.emptyUomRow();
    if (last && last.uomName) {
      newRow.convUnit = last.uomName;
    } else {
      newRow.convUnit = this.baseUnit || "-";
    }
    this.uomRows.push(newRow);
  }

  removeUomRow(index: number): void {
    this.uomRows.splice(index, 1);
    this.clearUomErrors();
  }

  private checkUomDuplicate(row: UomRow, index: number): boolean {
    const isDuplicate = this.uomRows.some(
      (r, i) =>
        i !== index &&
        r.uomId !== null &&
        r.uomId === row.uomId &&
        r.priceListId !== null &&
        Number(r.priceListId) === Number(row.priceListId) &&
        (!this.hasVariants ||
          (r.productVariantId !== null &&
            row.productVariantId !== null &&
            Number(r.productVariantId) === Number(row.productVariantId)))
    );
    row.duplicateError = isDuplicate;
    return isDuplicate;
  }

  private clearUomErrors(): void {
    this.uomRows.forEach((r) => (r.duplicateError = false));
    this.uomRows.forEach((r, i) => this.checkUomDuplicate(r, i));
  }

  private emptyUomRow(): UomRow {
    return {
      uomId: null,
      uomName: "",
      convFactor: null,
      convUnit: this.baseUnit || "-",
      priceListId: null,
      productVariantId: null,
      barcode: "",
      price: null,
      minQty: null,
      maxQty: null,
      duplicateError: false,
    };
  }

  applyPackagingTemplate(template: PackagingTemplate): void {
    this.selectedPackagingTemplateId = template.id;

    const levels = Array.isArray(template.levels) ? [...template.levels].sort((a: any, b: any) => a.level_order - b.level_order) : [];
    if (levels.length <= 1) {
      if (template.code) {
        const factors = this.parseTemplateCode(template.code);
        if (factors.length > 0) {
          this.uomRows = factors.map((factor, index) => {
            const row = this.emptyUomRow();
            row.convFactor = factor;
            row.convUnit = this.baseUnit || "-";
            return row;
          });
          this.clearUomErrors();
          this.cdr.detectChanges();
        }
      }
      return;
    }

    const rows: UomRow[] = [];
    let prevUomName = this.baseUnit || levels[0].uom_name || "-";

    for (let i = 1; i < levels.length; i++) {
      const lvl = levels[i];
      const row = this.emptyUomRow();
      const matchedOption = this.uomOptions.find(
        (opt) =>
          (lvl.uom_id != null && opt.value === String(lvl.uom_id)) ||
          (lvl.uom_code && opt.code?.toLowerCase() === String(lvl.uom_code).toLowerCase()) ||
          (lvl.uom_name && opt.label.toLowerCase() === String(lvl.uom_name).toLowerCase())
      );
      row.uomId = matchedOption?.value || (lvl.uom_id != null ? String(lvl.uom_id) : "");
      row.uomName = matchedOption?.label || lvl.uom_name || lvl.uom_code || "";
      row.convFactor = Number(lvl.multiplier) || 1;
      row.convUnit = prevUomName;
      rows.push(row);
      prevUomName = row.uomName;
    }

    this.uomRows = rows;
    this.clearUomErrors();
    this.syncPackPricesFromBase(false, false);
    this.cdr.detectChanges();
  }

  toggleDropdown() {
    this.isDropdownOpen = !this.isDropdownOpen;
    if (this.isDropdownOpen) {
      this.searchQuery = '';
    }
  }

  selectTemplateFromDropdown(template: PackagingTemplate | null) {
    if (template === null) {
      this.selectedPackagingTemplate = null;
      this.selectedPackagingTemplateId = null;
      this.uomRows = [];
      this.clearUomErrors();
    } else {
      this.selectedPackagingTemplate = template;
      this.applyPackagingTemplate(template);
    }
    this.isDropdownOpen = false;
  }

  private parseTemplateCode(code: string): number[] {
    const parts = String(code)
      .split(/[-\s]+/)
      .map((part) => Number(part))
      .filter((num) => Number.isFinite(num) && num > 0);

    if (parts.length <= 1) return [];
    if (parts[0] === 1) return parts.slice(1);
    return parts;
  }

  private syncNextConvUnit(index: number): void {
    const current = this.uomRows[index];
    const next = this.uomRows[index + 1];
    if (!next) return;

    const base = this.baseUnit || "-";
    if (!next.convUnit || next.convUnit === base) {
      next.convUnit = current?.uomName || base;
    }
  }

  getPriceListName(id: number | string | null): string | null {
    if (id === null || id === undefined || id === "") return null;
    return this.priceList.find((pl) => pl.id === Number(id))?.name ?? null;
  }

  getVariantName(id: number | string | null): string | null {
    if (id === null || id === undefined || id === "") return null;
    return this.productVariants.find((v) => v.id === Number(id))?.name ?? null;
  }

  hasAnySummary(): boolean {
    const hasPricing = this.pricingRows.some((r) => r.price);
    const hasUom = this.uomRows.some((r) => r.uomId && r.convFactor && r.price);
    return hasPricing || hasUom;
  }

  get hasAnyError(): boolean {
    return (
      this.pricingRows.some((r) => r.duplicateError) ||
      this.uomRows.some((r) => r.duplicateError)
    );
  }

  get isCustomTemplateNameMissing(): boolean {
    if (this.selectedPackagingTemplate || !this.saveAsTemplate) {
      return false;
    }
    const hasValidPackRows = this.uomRows.some((row) => row.uomId && Number(row.convFactor) > 0);
    return hasValidPackRows && !this.customTemplateName.trim();
  }

  onSubmit(): void {
    if (this.hasAnyError) return;

    if (this.isCustomTemplateNameMissing) {
      this.templateNameError = true;
      this.toasty.error("Please enter a template name.");
      return;
    }
    this.templateNameError = false;

    const filledRows = this.pricingRows.filter((row) =>
      row.priceListId && row.price != null
    );

    if (this.hasVariants) {
      const hasCompletedCell = filledRows.some((row) =>
        row.productVariantId && row.barcode?.trim() && row.price != null
      );
      if (!hasCompletedCell) {
        this.toasty.error("Enter at least one barcode and price for a variant.");
        return;
      }
    } else if (filledRows.length === 0) {
      this.toasty.error("Enter at least one price.");
      return;
    }

    const existing = this.addProductService.getCreatedProduct();
    if (existing?.id) {
      this.saveCreatedProduct(Number(existing.id));
      return;
    }

    this.addProductService.submitProduct().subscribe({
      next: (res: any) => {
        const productId = Number(res?.data?.id || res?.data?.product_id || res?.id || 0);
        if (!productId) {
          this.toasty.error("The product was saved but returned no id. Please retry.");
          return;
        }
        this.addProductService.setCreatedProduct(res?.data || res);
        this.saveCreatedProduct(productId);
      },
      error: () => this.toasty.error("Failed to create product"),
    });
  }

  updatePricesOnly(): void {
    const productId = Number(this.addProductService.getCreatedProduct()?.id || 0);
    if (!productId) return;
    const changedRows = this.pricingRows.filter(row => this.hasPriceChanged(row));
    if (!changedRows.length) {
      this.toasty.success("No price changes");
      return;
    }
    const requests = changedRows.map(row => {
      const payload = {
        is_active: true,
        price_list_id: Number(row.priceListId),
        product_id: productId,
        product_variant_id: this.hasVariants ? Number(row.productVariantId) : null,
        uom_id: Number(row.uomId || this.baseUomId),
        min_quantity: Number(row.minQty ?? 1),
        max_quantity: this.optionalQuantity(row.maxQty),
        price: Number(row.price),
      };
      const request = row.id
        ? this.addProductService.updateProductPrice(row.id, {
            price: String(payload.price),
            min_quantity: String(payload.min_quantity),
            max_quantity: payload.max_quantity === null ? null : String(payload.max_quantity),
            is_active: true,
          })
        : this.addProductService.postProductPrice(payload);
      return request.pipe(tap((response: any) => {
        row.originalPrice = row.price;
        row.originalMinQty = row.minQty;
        row.originalMaxQty = this.optionalQuantity(row.maxQty);
        if (!row.id) {
          row.id = Number(response?.data?.id ?? response?.id) || undefined;
        }
      }));
    });
    forkJoin(requests).subscribe({
      next: () => this.toasty.success("Price changes saved successfully."),
      error: () => this.toasty.error("Failed to save price changes."),
    });
  }

  get hasPriceChanges(): boolean {
    return this.pricingRows.some(row => this.hasPriceChanged(row));
  }

  get hasUomConversionChanges(): boolean {
    return this.uomRows.some((row, index) => this.canSaveUomConversion(row, index));
  }

  get hasBarcodeChanges(): boolean {
    return this.pricingRows.some(row => this.hasBarcodeChanged(row));
  }

  updateBarcodesOnly(): void {
    const productId = Number(this.addProductService.getCreatedProduct()?.id || 0);
    if (!productId) return;
    const changedRows = this.pricingRows.filter(row => this.hasBarcodeChanged(row));
    if (!changedRows.length) {
      this.toasty.success("No barcode changes");
      return;
    }
    forkJoin(changedRows.map(row => {
      const barcode = (row.barcode || "").trim();
      const payload = {
        barcode,
        barcode_type: "EAN13",
        is_primary: true,
        product_id: productId,
        product_variant_id: this.hasVariants ? Number(row.productVariantId) : null,
        uom_id: Number(row.uomId || this.baseUomId),
      };
      const request = row.barcodeId
        ? this.http.put(`${this.apiUrl}/api/product-barcodes/${row.barcodeId}`, payload)
        : this.http.post<any>(`${this.apiUrl}/api/product-barcodes`, payload);
      return request.pipe(
        tap((response: any) => {
          row.originalBarcode = barcode;
          if (!row.barcodeId) {
            row.barcodeId = Number(response?.data?.id ?? response?.id) || undefined;
          }
        })
      );
    })).subscribe({
      next: () => this.toasty.success("Barcode changes saved successfully."),
      error: () => this.toasty.error("Failed to save barcode changes."),
    });
  }

  private hasBarcodeChanged(row: PricingRow): boolean {
    return (row.barcode || "").trim() !== (row.originalBarcode || "").trim();
  }

  private hasPriceChanged(row: PricingRow): boolean {
    if (!row.priceListId || row.price == null) return false;
    return row.price !== row.originalPrice ||
      row.minQty !== row.originalMinQty ||
      this.optionalQuantity(row.maxQty) !== this.optionalQuantity(row.originalMaxQty);
  }

  private optionalQuantity(value: number | string | null | undefined): number | null {
    if (value == null || (typeof value === "string" && value.trim() === "")) {
      return null;
    }
    return Number(value);
  }

  updateUomConversionsOnly(): void {
    const productId = Number(this.addProductService.getCreatedProduct()?.id || 0);
    if (!productId) return;
    const changedRows = this.uomRows
      .map((row, index) => ({ row, index }))
      .filter(({ row, index }) => this.canSaveUomConversion(row, index));
    if (!changedRows.length) {
      this.toasty.success("No UOM conversion changes");
      return;
    }

    this.isUpdatingUomConversions = true;
    const requests = changedRows.map(({ row, index }) => {
      const conversionFactor = Number(row.convFactor);
      const parentUomId = row.conversionId
        ? null
        : this.getConversionParentUomId(row, index);
      const payload = {
        conversion_factor: String(conversionFactor),
        is_default: false,
        metadata: {},
      };
      const request = row.conversionId
        ? this.addProductService.updateUomConversion(row.conversionId, payload)
        : this.http.post<any>(`${this.apiUrl}/api/products/${productId}/uom-conversions`, {
            from_uom_id: Number(row.uomId),
            to_uom_id: parentUomId,
            ...payload,
          });
      return request.pipe(
        tap((response: any) => {
          if (!row.conversionId) {
            row.conversionId = Number(response?.data?.id ?? response?.id) || undefined;
            row.parentUomId = parentUomId ?? undefined;
          }
          row.originalConversionFactor = conversionFactor;
        })
      );
    });

    forkJoin(requests).subscribe({
      next: () => {
        this.isUpdatingUomConversions = false;
        this.toasty.success("UOM conversion changes saved successfully.");
      },
      error: () => {
        this.isUpdatingUomConversions = false;
        this.toasty.error("Failed to save UOM conversion changes.");
      },
    });
  }

  private canSaveUomConversion(row: UomRow, rowIndex: number): boolean {
    const factor = Number(row.convFactor);
    if (
      !row.uomId ||
      !Number.isFinite(factor) ||
      factor <= 0
    ) {
      return false;
    }

    if (row.conversionId) {
      return row.originalConversionFactor == null ||
        factor !== Number(row.originalConversionFactor);
    }

    return this.getConversionParentUomId(row, rowIndex) !== null;
  }

  private saveCreatedProduct(productId: number): void {
    if (this.hasVariants) {
      this.saveVariantsChunk(productId, 0);
      return;
    }
    this.savePricesAndConversions(productId);
  }

  private saveVariantsChunk(productId: number, offset: number): void {
    const variants = this.addProductService.getProductVariants() || [];
    const unsaved = variants.filter((variant: any) => !variant.id);
    const chunk = unsaved.slice(offset, offset + 25);

    if (chunk.length === 0) {
      this.savePricesAndConversions(productId);
      return;
    }

    const requests = chunk.map((variant: any) => this.addProductService.postProductVariant({
      is_active: variant.is_active ?? true,
      metadata: variant.metadata || {},
      product_id: productId,
      variant_attributes: variant.variant_attributes || {},
      variant_name: variant.variant_name || "",
      variant_sku: variant.variant_sku || "",
    }));

    forkJoin(requests).subscribe({
      next: (responses: any[]) => {
        const created = responses.map((response: any) => response?.data ?? response);
        created.forEach((variant: any, index: number) => {
          if (chunk[index]) {
            chunk[index].id = variant?.id;
          }
        });
        this.addProductService.setCreatedProductVariants(created);
        this.saveVariantsChunk(productId, offset + chunk.length);
      },
      error: () => this.toasty.error("Variant save failed. Retry to continue with unsaved variants."),
    });
  }

  private savePricesAndConversions(productId: number): void {
    const conversionRows = this.uomRows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => row.uomId && Number(row.convFactor) > 0);

    if (conversionRows.some(({ row, index }) => this.getConversionParentUomId(row, index) === null)) {
      this.toasty.error("Each packaging unit must reference the base unit or an earlier packaging unit.");
      return;
    }

    const conversionRequests = conversionRows
      .map(({ row, index }) => this.http.post(`${this.apiUrl}/api/products/${productId}/uom-conversions`, {
        from_uom_id: Number(row.uomId),
        to_uom_id: this.getConversionParentUomId(row, index),
        conversion_factor: String(row.convFactor),
        is_default: false,
      }));

    const filledPricingRows = this.pricingRows.filter((row) => row.priceListId && row.price != null);
    const priceEntries = filledPricingRows.map((row) => ({
        is_active: true,
        price_list_id: Number(row.priceListId),
        product_id: productId,
        product_variant_id: this.hasVariants ? Number(row.productVariantId) : null,
        uom_id: Number(row.uomId || this.baseUomId),
        min_quantity: Number(row.minQty ?? 1),
        max_quantity: this.optionalQuantity(row.maxQty),
        price: Number(row.price),
      }));

    const barcodeEntries = this.hasVariants
      ? this.buildVariantBarcodeRequests(productId).map((request: any) => request)
      : this.pricingRows
          .filter((row) => row.barcode?.trim())
          .map((row) => this.http.post(`${this.apiUrl}/api/product-barcodes`, {
            barcode: row.barcode.trim(),
            barcode_type: "EAN13",
            is_primary: true,
            product_id: productId,
            product_variant_id: null,
            uom_id: Number(row.uomId || this.baseUomId),
          }));

    const saveTemplateRequest = this.buildSaveCustomTemplateRequest();
    const requests = [
      ...conversionRequests,
      ...priceEntries.map((payload, index) => {
        const existingId = filledPricingRows[index].id;
        return existingId
          ? this.addProductService.updateProductPrice(existingId, {
              price: String(payload.price),
              min_quantity: String(payload.min_quantity),
              max_quantity: payload.max_quantity === null ? null : String(payload.max_quantity),
              is_active: true,
            })
          : this.addProductService.postProductPrice(payload);
      }),
      ...barcodeEntries,
      ...(saveTemplateRequest ? [saveTemplateRequest] : []),
    ];

    if (requests.length === 0) {
      this.toasty.success("Product saved successfully.");
      this.stepComplete.emit();
      return;
    }

    forkJoin(requests).subscribe({
      next: () => {
        this.toasty.success("Product saved successfully.");
        this.stepComplete.emit();
      },
      error: () => this.toasty.error("Product saved, but prices, barcodes, or packs could not finish. Retry to complete them."),
    });
  }

  /**
   * Packaging factors are relative to the selected parent unit. For example,
   * a CTN row with factor 6 and parent BOX must save CTN -> BOX = 6, rather
   * than incorrectly saving CTN -> PCS = 6.
   */
  private getConversionParentUomId(row: UomRow, rowIndex: number): number | null {
    const parentName = (row.convUnit || "").trim().toLowerCase();
    const baseName = (this.baseUnit || "").trim().toLowerCase();

    if (!parentName || parentName === baseName || parentName === "-") {
      return this.baseUomId;
    }

    const parentRow = this.uomRows
      .slice(0, rowIndex)
      .reverse()
      .find(candidate =>
        !!candidate.uomId && candidate.uomName.trim().toLowerCase() === parentName
      );

    if (parentRow?.uomId) {
      return Number(parentRow.uomId);
    }

    if (this.isEditMode) {
      const parentOption = this.uomOptions.find(option =>
        option.label.trim().toLowerCase() === parentName ||
        option.code?.trim().toLowerCase() === parentName
      );
      if (parentOption) {
        const parentUomId = Number(parentOption.value);
        return parentUomId !== Number(row.uomId) ? parentUomId : null;
      }
    }

    return null;
  }

  private buildSaveCustomTemplateRequest() {
    if (this.selectedPackagingTemplate || !this.saveAsTemplate || !this.baseUomId || !this.baseUomData) {
      return null;
    }

    const validRows = this.uomRows.filter((row) => row.uomId && Number(row.convFactor) > 0);
    if (validRows.length === 0) {
      return null;
    }

    const baseCode = String(this.baseUomData.code || this.baseUnit || "").trim().toUpperCase();
    const baseName = String(this.baseUomData.name || this.baseUnit || "").trim();

    const hierarchy = [
      {
        level_order: 1,
        uom_name: baseName,
        uom_code: baseCode,
        multiplier: 1,
      },
      ...validRows.map((row, index) => {
        const matched = this.uomOptions.find((opt) => opt.value === String(row.uomId));
        const uomCode = String(matched?.code || row.uomName || "").trim().toUpperCase();
        const uomName = String(matched?.label || row.uomName || uomCode).trim();
        return {
          level_order: index + 2,
          uom_name: uomName,
          uom_code: uomCode,
          multiplier: Number(row.convFactor) || 1,
        };
      }),
    ];

    const existingTemplates: any[] = Array.isArray(this.baseUomData?.metadata?.packaging_templates)
      ? this.baseUomData.metadata.packaging_templates
      : [];

    const signature = hierarchy.map((h) => `${h.uom_code}:${h.multiplier}`).join("|");
    const alreadyExists = existingTemplates.some((tpl: any) => {
      const levels = Array.isArray(tpl?.hierarchy) ? tpl.hierarchy : [];
      const tplSig = [...levels]
        .sort((a: any, b: any) => Number(a?.level_order ?? 0) - Number(b?.level_order ?? 0))
        .map((h: any) => `${String(h?.uom_code || "").trim().toUpperCase()}:${Number(h?.multiplier) || 1}`)
        .join("|");
      return tplSig === signature;
    });

    if (alreadyExists) {
      return null;
    }

    const templateName = this.customTemplateName.trim();
    if (!templateName) {
      return null;
    }

    const payload = {
      name: this.baseUomData.name,
      uom_type: this.baseUomData.uom_type,
      decimal_places: Number(this.baseUomData.decimal_places ?? 0),
      is_active: this.baseUomData.is_active !== false,
      metadata: {
        ...(this.baseUomData.metadata || {}),
        packaging_templates: [
          ...existingTemplates,
          {
            name: templateName,
            hierarchy,
          },
        ],
      },
    };

    return this.http.put(`${this.apiUrl}/api/uoms/${this.baseUomId}`, payload).pipe(
      catchError((err) => {
        console.error("Failed to save custom packaging template:", err);
        return of(null);
      })
    );
  }

  private loadCreatedVariants(): void {
    const variants = this.addProductService.getCreatedProductVariants() || [];
    this.productVariants = variants
      .map((variant: any) => ({
        id: Number(variant?.id || 0),
        name: variant?.variant_name || "",
      }))
      .filter((variant) => variant.id > 0 && !!variant.name);
    this.ensureSelectedEditVariant();
  }

  private ensureSelectedEditVariant(): void {
    if (!this.isEditMode || !this.hasVariants) return;

    const selectedExists = this.productVariants.some(
      variant => variant.id === this.selectedEditVariantId
    );
    if (!selectedExists) {
      const firstPricedVariant = this.pricingRows.find(
        row => row.productVariantId !== null &&
          this.productVariants.some(variant => variant.id === row.productVariantId)
      )?.productVariantId;
      this.selectedEditVariantId = firstPricedVariant ??
        this.productVariants[0]?.id ??
        null;
    }

    if (this.selectedEditVariantId !== null) {
      this.pricingRows
        .filter(row => !row.id && row.productVariantId === null)
        .forEach(row => row.productVariantId = this.selectedEditVariantId);
    }
  }

  private loadExistingPrices(): void {
    const product = this.addProductService.getCreatedProduct();
    const prices = product?.prices;
    if (!Array.isArray(prices) || prices.length === 0) {
      return;
    }

    const barcodes = Array.isArray(product?.barcodes) ? product.barcodes : [];
    this.pricingRows = prices.map((price: any) => {
      const savedBarcode = this.findSavedBarcode(barcodes, price);
      return {
        id: Number(price.id) || undefined,
        uomId: Number(price.uom_id ?? price.unit_of_measure_id ?? this.baseUomId) || this.baseUomId,
        uomName: price.uom_name || price.uom_code || "",
        priceListId: Number(price.price_list_id) || null,
        productVariantId: Number(price.product_variant_id) || null,
        barcode: savedBarcode.barcode,
        barcodeId: savedBarcode.id,
        originalBarcode: savedBarcode.barcode,
        price: price.price == null ? null : Number(price.price),
        originalPrice: price.price == null ? null : Number(price.price),
        minQty: price.min_quantity == null ? null : Number(price.min_quantity),
        originalMinQty: price.min_quantity == null ? null : Number(price.min_quantity),
        maxQty: price.max_quantity == null ? null : Number(price.max_quantity),
        originalMaxQty: price.max_quantity == null ? null : Number(price.max_quantity),
        duplicateError: false,
        isManualPrice: true,
      };
    });
    if (!this.hasChosenEditVariant) {
      const firstPricedVariant = this.pricingRows.find(
        row => row.productVariantId !== null &&
          this.productVariants.some(variant => variant.id === row.productVariantId)
      )?.productVariantId;
      if (firstPricedVariant !== undefined) {
        this.selectedEditVariantId = firstPricedVariant;
      }
    }
    this.ensureSelectedEditVariant();
    this.clearPricingErrors();
  }

  private findSavedBarcode(barcodes: any[], price: any): { id?: number; barcode: string } {
    const priceUomId = Number(price?.uom_id || 0);
    const priceVariantId = Number(price?.product_variant_id || 0);
    const match = barcodes.find(barcode =>
      Number(barcode?.uom_id || 0) === priceUomId &&
      Number(barcode?.product_variant_id || 0) === priceVariantId
    );
    return { id: Number(match?.id) || undefined, barcode: match?.barcode || "" };
  }

  private loadExistingUomConversions(): void {
    const product = this.addProductService.getCreatedProduct();
    const conversions = product?.uom_conversions;
    if (!Array.isArray(conversions) || conversions.length === 0) {
      return;
    }

    this.uomRows = conversions
      .map((conversion: any) => {
        const parentUomId = Number(conversion.to_uom_id) || undefined;
        const isBaseParent = parentUomId === this.baseUomId;
        return {
          conversionId: Number(conversion.id) || undefined,
          parentUomId,
          originalConversionFactor: Number(conversion.conversion_factor) || null,
          uomId: String(conversion.from_uom_id ?? ""),
          uomName: conversion.from_uom_name || conversion.from_uom_code || "",
          convFactor: Number(conversion.conversion_factor) || null,
          convUnit: isBaseParent
            ? this.baseUnit || "-"
            : conversion.to_uom_name || conversion.to_uom_code || this.baseUnit || "-",
          priceListId: null,
          productVariantId: null,
          barcode: "",
          price: null,
          minQty: null,
          maxQty: null,
          duplicateError: false,
        };
      })
      .filter((row: UomRow) => !!row.uomId && !!row.uomName && !!row.convFactor);
    this.clearUomErrors();
  }

  private buildVariantBarcodeRequests(productId: number) {
    const rows = [...this.pricingRows, ...this.uomRows] as Array<{
      productVariantId: number | null;
      uomId: number | string | null;
      barcode: string;
    }>;
    const seen = new Set<string>();

    return rows
      .map((row) => ({
        variantId: Number(row.productVariantId || 0),
        uomId: Number(row.uomId || this.baseUomId),
        barcode: (row.barcode || "").trim(),
      }))
      .filter((row) => row.variantId > 0 && !!row.barcode)
      .filter((row) => {
        const key = `${row.variantId}|${row.barcode}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((row) => {
        const payload = {
          barcode: row.barcode,
          barcode_type: "EAN13",
          is_primary: true,
          metadata: {},
          product_id: productId,
          product_variant_id: row.variantId,
          uom_id: row.uomId,
        };
        return this.http.post(`${this.addProductService.apiUrl}/api/product-barcodes`, payload);
      });
  }
}
