import { ChangeDetectorRef, Component, EventEmitter, OnDestroy, OnInit, Output } from "@angular/core";
import { TranslateModule } from "@ngx-translate/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { HttpClient } from "@angular/common/http";
import { forkJoin, Subscription } from "rxjs";
import { environment } from "../../../../../../../environments/environment";
import { AddProductService } from "../../../../../../core/services/add-product.service";
import { ToastyService } from "../../../../../../core/services/toasty.service";

export interface PricingRow {
  uomId: number | null;
  priceListId: number | null;
  productVariantId: number | null;
  barcode: string;
  price: number | null;
  minQty: number | null;
  maxQty: number | null;
  duplicateError?: boolean;
}

export interface UnitOption {
  uomId: number;
  label: string;
  multiplierToBase: number;
  isBase: boolean;
}

export interface UomRow {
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
  apiUrl = environment.baseUrl;
  baseUnit: string = "";
  baseUomId: number | null = null;
  currencySymbol = "SAR ";
  hasVariants = false;
  productVariants: { id: number; name: string }[] = [];

  priceList: { id: number; name: string }[] = [];
  uomOptions: { value: string; label: string }[] = [];
  pricingRows: PricingRow[] = [this.emptyPricingRow()];
  uomRows: UomRow[] = [this.emptyUomRow()];
  packagingTemplates: PackagingTemplate[] = [];
  selectedPackagingTemplateId: number | null = null;
  selectedPackagingTemplate: PackagingTemplate | null = null;
  isDropdownOpen = false;
  searchQuery = '';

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
            this.baseUnit = res.data.code || res.data.name || "";
            this.addProductService.setBaseUnit(this.baseUnit);
          }
          this.syncBaseUomOnRows();
          this.fetchPackagingTemplates();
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
    this.variantsSub = this.addProductService
      .getCreatedProductVariants$()
      .subscribe(() => this.loadCreatedVariants());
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
      this.uomOptions = res.data.map((u: any) => ({
        value: String(u.id),
        label: u.name,
      }));
    });
  }

  fetchPackagingTemplates(): void {
    const baseUomId = Number(this.addProductService.getPayload()?.base_uom_id || this.baseUomId);
    if (!baseUomId) {
      this.packagingTemplates = [];
      return;
    }
    this.http
      .get<any>(`${this.apiUrl}/api/uom-packaging-templates/by-uom/${baseUomId}`)
      .subscribe((res) => {
        const incoming = Array.isArray(res?.data) ? res.data : [];
        this.packagingTemplates = incoming
          .map((t: any) => ({
            id: Number(t.template_id ?? t.id),
            organization_id: Number(t.organization_id),
            name: String(t.template_name ?? t.name ?? ""),
            code: String(t.template_pattern_code ?? t.code ?? ""),
            is_active: Boolean(t.template_is_active ?? t.is_active ?? true),
            created_at: t.created_at,
            updated_at: t.updated_at,
            levels: t.levels
          }))
          .filter((t: PackagingTemplate) => t.is_active !== false && t.id > 0 && !!t.name && !!t.code);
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

    let runningMultiplier = 1;
    const baseLabel = this.baseUnit || "-";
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
        units.push({
          uomId: id,
          label: row.uomName ? `${row.uomName} (${runningMultiplier} ${baseLabel})` : `UOM #${id}`,
          multiplierToBase: runningMultiplier,
          isBase: false,
        });
      }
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
  }

  autoFillPackPrices(): void {
    const packUnits = this.availableUnits.filter((u) => !u.isBase);
    if (packUnits.length === 0) return;

    const baseRows = this.pricingRows.filter(
      (r) => Number(r.uomId) === Number(this.baseUomId) && r.priceListId && r.price != null
    );
    if (baseRows.length === 0) {
      this.toasty.warning("Enter a base unit price first to calculate pack prices.");
      return;
    }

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
          if (nextRows[existingIdx].price == null) {
            nextRows[existingIdx] = { ...nextRows[existingIdx], price: calculatedPrice };
            addedOrUpdated++;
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
          });
          addedOrUpdated++;
        }
      }
    }

    this.pricingRows = nextRows;
    this.clearPricingErrors();
    if (addedOrUpdated > 0) {
      this.toasty.success("Pack prices calculated from base price.");
    }
  }

  addPricingRow(): void {
    this.pricingRows.push(this.emptyPricingRow());
  }

  removePricingRow(index: number): void {
    if (this.pricingRows.length > 1) {
      this.pricingRows.splice(index, 1);
      this.clearPricingErrors();
    }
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
    for (let i = 0; i < rowIndex; i++) {
      const prev = this.uomRows[i];
      if (prev?.uomName) options.add(prev.uomName);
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
    this.cdr.detectChanges();
  }

  onUomPriceListChange(index: number): void {
    this.checkUomDuplicate(this.uomRows[index], index);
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
    if (this.uomRows.length > 1) {
      this.uomRows.splice(index, 1);
      this.clearUomErrors();
    }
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
      row.uomId = String(lvl.uom_id);
      const match = this.uomOptions.find(opt => opt.value === String(lvl.uom_id));
      row.uomName = match?.label || lvl.uom_name || lvl.uom_code || "";
      row.convFactor = Number(lvl.multiplier) || 1;
      row.convUnit = prevUomName;
      rows.push(row);
      prevUomName = row.uomName;
    }

    this.uomRows = rows;
    this.clearUomErrors();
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
      this.uomRows = [this.emptyUomRow()];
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

  onSubmit(): void {
    if (this.hasAnyError) return;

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
    const conversionRequests = this.uomRows
      .filter((row) => row.uomId)
      .map((row) => this.http.post(`${this.apiUrl}/api/products/${productId}/uom-conversions`, {
        from_uom_id: Number(row.uomId),
        to_uom_id: this.baseUomId,
        conversion_factor: String(row.convFactor ?? 1),
        is_default: false,
      }));

    const priceEntries = this.pricingRows
      .filter((row) => row.priceListId && row.price != null)
      .map((row) => ({
        is_active: true,
        price_list_id: Number(row.priceListId),
        product_id: productId,
        product_variant_id: this.hasVariants ? Number(row.productVariantId) : null,
        uom_id: Number(row.uomId || this.baseUomId),
        min_quantity: Number(row.minQty ?? 1),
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

    const requests = [
      ...conversionRequests,
      ...priceEntries.map((payload) => this.addProductService.postProductPrice(payload)),
      ...barcodeEntries,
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

  private loadCreatedVariants(): void {
    const variants = this.addProductService.getCreatedProductVariants() || [];
    this.productVariants = variants
      .map((variant: any) => ({
        id: Number(variant?.id || 0),
        name: variant?.variant_name || "",
      }))
      .filter((variant) => variant.id > 0 && !!variant.name);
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
