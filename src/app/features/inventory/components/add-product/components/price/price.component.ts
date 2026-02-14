import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../../../../environments/environment';
import { AddProductService } from '../../../../../../core/services/add-product.service';

// ─── Interfaces ───────────────────────────────────────────────────────────────

export interface PricingRow {
  priceListId: number | null;
  price: number | null;
  minQty: number | null;
  maxQty: number | null;
  duplicateError?: boolean;
}

export interface UomRow {
  uomId: string | null;   // numeric id as string e.g. "7", "12"
  uomName: string;        // resolved display name e.g. "Box", "Carton"
  convFactor: number | null;
  convUnit: string;       // e.g. "Bottle", "Box"
  priceListId: number | null;
  price: number | null;
  minQty: number | null;
  maxQty: number | null;
  duplicateError?: boolean;
}

// ─── Component ────────────────────────────────────────────────────────────────

@Component({
  selector: 'add-price',
  imports: [TranslateModule, FormsModule, CommonModule],
  templateUrl: './price.component.html',
})
export class PriceComponent implements OnInit {
  apiUrl = environment.baseUrl;

  baseUnit: string = '';
  /** Numeric UOM id of the base unit — read from createdProduct.base_uom_id on init */
  baseUomId: number | null = null;
  currencySymbol = 'SAR ';

  getConvSuffixPadding(unit: string): string {
    return `${(unit ?? '').length * 8 + 16}px`;
  }

  // ── Data ──────────────────────────────────────────────────────────────────

  priceList: { id: number; name: string }[] = [];
  uomOptions: { value: string; label: string }[] = [];

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 1 — Base Unit Pricing
  // ══════════════════════════════════════════════════════════════════════════

  pricingRows: PricingRow[] = [this.emptyPricingRow()];

  /**
   * Filters out price-list IDs already used by other pricing rows so the
   * same list can't be selected twice for the base unit.
   */
  availablePriceLists(currentIndex: number): { id: number; name: string }[] {
    const usedIds = this.pricingRows
      .filter((_, i) => i !== currentIndex)
      .map((r) => r.priceListId)
      .filter((id): id is number => id !== null);
    return this.priceList.filter((pl) => !usedIds.includes(pl.id));
  }

  addPricingRow(): void {
    const last = this.pricingRows[this.pricingRows.length - 1];
    if (!last.priceListId || !last.price) return;
    if (this.checkPricingDuplicate(last, this.pricingRows.length - 1)) return;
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
        r.priceListId !== null &&
        Number(r.priceListId) === Number(row.priceListId)
    );
    row.duplicateError = isDuplicate;
    return isDuplicate;
  }

  private clearPricingErrors(): void {
    this.pricingRows.forEach((r) => (r.duplicateError = false));
    this.pricingRows.forEach((r, i) => this.checkPricingDuplicate(r, i));
  }

  private emptyPricingRow(): PricingRow {
    return { priceListId: null, price: null, minQty: null, maxQty: null, duplicateError: false };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // SECTION 2 — Packaging Prices
  // ══════════════════════════════════════════════════════════════════════════

  uomRows: UomRow[] = [this.emptyUomRow()];

  /**
   * Conv-unit dropdown options for a given row:
   * always starts with baseUnit, then adds the uomName of every previous row.
   */
  getConvUnitOptions(rowIndex: number): string[] {
    const options = new Set<string>([this.baseUnit || '—']);
    for (let i = 0; i < rowIndex; i++) {
      const prev = this.uomRows[i];
      if (prev?.uomName) {
        options.add(prev.uomName);
      }
    }
    return Array.from(options);
  }

  onUomChange(index: number): void {
    const row = this.uomRows[index];
    if (row.uomId) {
      const match = this.uomOptions.find((opt) => opt.value === row.uomId);
      // BUG FIX: always resolve display name from options list
      row.uomName = match?.label ?? '';
    } else {
      row.uomName = '';
    }
    // Reset conv unit to base unit whenever the UOM itself changes
    row.convUnit = this.baseUnit || '—';
    row.duplicateError = false;
    this.checkUomDuplicate(row, index);
    this.cdr.detectChanges();
  }

  onUomPriceListChange(index: number): void {
    this.checkUomDuplicate(this.uomRows[index], index);
  }

  addUomRow(): void {
    const last = this.uomRows[this.uomRows.length - 1];
    if (!last.uomId || !last.priceListId || !last.price) return;
    if (this.checkUomDuplicate(last, this.uomRows.length - 1)) return;
    this.uomRows.push(this.emptyUomRow());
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
        Number(r.priceListId) === Number(row.priceListId)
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
      uomName: '',
      convFactor: null,
      convUnit: this.baseUnit || '—',
      priceListId: null,
      price: null,
      minQty: null,
      maxQty: null,
      duplicateError: false,
    };
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /**
   * BUG FIX: ngModel binds select values as strings even when the option
   * value is a number. Always coerce both sides to Number before comparing.
   */
  getPriceListName(id: number | string | null): string | null {
    if (id === null || id === undefined || id === '') return null;
    return this.priceList.find((pl) => pl.id === Number(id))?.name ?? null;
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

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  constructor(
    private http: HttpClient,
    private addProductService: AddProductService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.fetchPriceLists();
    this.fetchUomOptions();
    const savedBaseUnit = this.addProductService.getBaseUnit();
    this.baseUnit = savedBaseUnit ?? '';
    // Read base_uom_id so it is attached to base-unit pricing payloads
    const product = this.addProductService.getCreatedProduct();
    this.baseUomId = product?.base_uom_id ?? null;
  }

  // ── API ───────────────────────────────────────────────────────────────────

  fetchPriceLists(): void {
    this.http
      .get<any>(`${this.apiUrl}/api/price-lists/active`)
      .subscribe((res) => {
        this.priceList = res.data.map((pl: any) => ({ id: pl.id, name: pl.name }));
      });
  }

  fetchUomOptions(): void {
    this.http.get<any>(`${this.apiUrl}/api/uoms/active`).subscribe((res) => {
      this.uomOptions = res.data.map((u: any) => ({ value: String(u.id), label: u.name }));
    });
  }

  // ── Submit ────────────────────────────────────────────────────────────────

  onSubmit(): void {
    if (this.hasAnyError) return;

    const product = this.addProductService.getCreatedProduct();
    if (!product?.id) {
      alert('Product not found. Complete previous steps first.');
      return;
    }

    const productId = product.id;
    const priceEntries: any[] = [];

    // Base Unit Prices — uom_id comes from product.base_uom_id
    this.pricingRows
      .filter((r) => r.priceListId && r.price != null)
      .forEach((row) => {
        priceEntries.push({
          is_active: true,
          price_list_id: Number(row.priceListId),
          product_id: productId,
          product_variant_id: null,
          uom_id: this.baseUomId,
          min_quantity: row.minQty ?? 0,
          max_quantity: row.maxQty ?? 0,
          price: row.price,
          valid_from: null,
          valid_to: null,
          metadata: { additionalProp1: {} },
        });
      });

    // Packaging Prices — uom_id is the selected packaging UOM
    this.uomRows
      .filter((r) => r.uomId && r.priceListId && r.price != null)
      .forEach((row) => {
        priceEntries.push({
          is_active: true,
          price_list_id: Number(row.priceListId),
          product_id: productId,
          product_variant_id: null,
          uom_id: Number(row.uomId),
          min_quantity: row.minQty ?? 0,
          max_quantity: row.maxQty ?? 0,
          price: row.price,
          valid_from: null,
          valid_to: null,
          metadata: { additionalProp1: {} },
        });
      });

    console.log('Final Payloads being sent:', priceEntries);

    const requests = priceEntries.map((p) =>
      this.addProductService.postProductPrice(p).toPromise(),
    );

    Promise.all(requests)
      .then(() => {
        console.log('✅ All prices created successfully');
        alert('Prices saved successfully!');
      })
      .catch((err) => console.error('❌ Price creation failed', err));
  }
}