import { CommonModule } from "@angular/common";
import { Component, EventEmitter, Input, OnInit, Output } from "@angular/core";
import { RouterLink } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { environment } from "../../../../../../../environments/environment";
import { HttpClient } from '@angular/common/http';
import { FormsModule } from "@angular/forms";
import { AddProductService } from "../../../../../../core/services/add-product.service";
import { AuthService } from "../../../../../../core/services/auth.service";
import { ToastyService } from "../../../../../../core/services/toasty.service";
export interface PackagingTemplate {
  id: number;
  organization_id: number;
  name: string;
  code: string;
  is_active?: boolean;
}
interface CategoryApiItem {
  category_id?: number | string | null;
  category_name?: string;
  parent_category_id?: number | string | null;
  parent_category_name?: string | null;
  category_metadata?: unknown;
  categoryMetadata?: unknown;
  variant_attributes?: unknown;
  variantAttributes?: unknown;
  attributes?: unknown;
  attribute_values?: unknown;
  attributeValues?: unknown;
  variant_options?: unknown;
  variantOptions?: unknown;
}
@Component({
  selector: "add-item-detail",
  imports: [CommonModule, TranslateModule, FormsModule, RouterLink],
  templateUrl: "./item-detail.component.html",
})
export class ItemDetailComponent implements OnInit {
  @Input() section: "basics" | "catalog" | "all" = "all";
  @Input() showActions = true;
  @Input() isEditMode = false;
  @Input() nextStepLabel = "Variants";
  @Output() stepComplete = new EventEmitter<void>();
  @Output() cancelStep = new EventEmitter<void>();
  public isTyping: boolean = false;
  public hasVariants: boolean = true;
  apiUrl = environment.baseUrl;
  productName: string = '';
  productDescription: string = '';
  productType: string = '';
  parentCategories: { id: number; name: string }[] = [];
  allCategories: CategoryApiItem[] = [];
  childCategories: CategoryApiItem[] = [];
  selectedParentId: number | null = null;
  stores: { id: number; name: string; currency_code?: string }[] = [];
  currencyCode: string = 'SAR';
  selectedStoreId: number | null = null;
  selectedChildCategoryId: number | null = null;
  uom: { id: number; name: string; code: string; type: string }[] = [];
  selectedUomId: number | null = null;
  barcodeValue: string = '';
  barcodeType: string = 'EAN13';
  barcodeTypes: string[] = ['EAN13', 'EAN8', 'UPC', 'CODE128', 'CODE39', 'ITF', 'QR'];
  brands: { id: number; name: string }[] = [];
  selectedBrandId: number | null = null;
  tax: any[] = [];
  selectedTaxId: number | null = null;
  private organizationDefaultTaxId: number | null = null;
  private taxCategoriesLoaded = false;
  private taxSelectedByUser = false;
  priceLists: { id: number; name: string }[] = [];
  selectedPriceListId: number | null = null;
  sellingPrice: number | null = null;
  constructor(
    private http: HttpClient,
    public addProductService: AddProductService,
    private authService: AuthService,
    private toasty: ToastyService
  ) { }
  ngOnInit(): void {
    const payload = this.addProductService.getPayload();
    this.productName = payload?.name || '';
    this.productDescription = payload?.description || '';
    this.productType = payload?.product_type || 'FINISHED_GOODS';
    if (!payload?.product_type) {
      this.addProductService.setField('product_type', this.productType);
    }
    this.barcodeValue = payload?.barcode || '';
    this.barcodeType = this.barcodeTypes.includes(payload?.barcode_type) ? payload.barcode_type : 'EAN13';
    this.addProductService.setField('barcode_type', this.barcodeType);
    this.hasVariants = payload?.has_variants ?? true;
    this.addProductService.setField("has_variants", this.hasVariants);
    if (payload?.organization_id) {
      this.selectedStoreId = payload.organization_id;
    } else {
      const defaultOrgId = this.authService.getOrganizationId();
      if (defaultOrgId) {
        this.selectedStoreId = defaultOrgId;
        this.addProductService.setField('organization_id', this.selectedStoreId);
      }
    }
    if (payload?.brand_id) {
      this.selectedBrandId = payload.brand_id;
    }
    if (payload?.tax_category_id) {
      this.selectedTaxId = payload.tax_category_id;
      this.taxSelectedByUser = true;
    }
    if (this.section === "basics" || this.section === "all") {
      this.fetchTax();
      this.fetchPriceLists();
    }
    if (this.section === "catalog" || this.section === "all") {
      this.fetchOragnization();
      this.fetchBrands();
      this.fetchParentCategories();
      this.fetchUOM();
    }
  }
  fetchOragnization() {
    this.http.get<any>(`${this.apiUrl}/api/organizations`).subscribe(res => {
      this.stores = res.data.map((store: any) => ({
        id: store.id,
        name: store.name,
        currency_code: store.currency_code
      }));
      if (!this.selectedStoreId && this.stores.length > 0) {
        this.onStoreChange(this.stores[0].id);
      } else if (this.selectedStoreId) {
        const selected = this.stores.find(s => s.id === this.selectedStoreId);
        if (selected?.currency_code) {
          this.currencyCode = selected.currency_code;
          this.addProductService.setCurrencyCode(selected.currency_code);
        }
        this.loadOrganizationDefaultTax(this.selectedStoreId);
      }
    });
  }
  onStoreChange(value: number | string | null | undefined) {
    this.selectedStoreId = this.parseCategoryId(value);
    this.addProductService.setField('organization_id', this.selectedStoreId);
    const selected = this.stores.find(s => s.id === this.selectedStoreId);
    if (selected?.currency_code) {
      this.currencyCode = selected.currency_code;
      this.addProductService.setCurrencyCode(selected.currency_code);
    }
    this.loadOrganizationDefaultTax(this.selectedStoreId);
  }
  fetchBrands() {
    this.http.get<any>(`${this.apiUrl}/api/brands/active`).subscribe(res => {
      this.brands = res.data.map((brand: any) => ({
        id: brand.id,
        name: brand.name
      }));
    });
  }
  onBrandChange(value: number | string | null | undefined) {
    this.selectedBrandId = this.parseCategoryId(value);
    this.addProductService.setField('brand_id', this.selectedBrandId);
  }
  fetchParentCategories() {
    this.http.get<{ data: CategoryApiItem[] }>(`${this.apiUrl}/api/pos/categories`).subscribe(res => {
      this.allCategories = res.data.map(category => ({
        ...category,
        category_id: this.parseCategoryId(category.category_id),
        parent_category_id: this.parseCategoryId(category.parent_category_id),
      }));
      const parents = new Map<number, string>();
      this.allCategories.forEach(category => {
        const categoryId = this.parseCategoryId(category.category_id);
        const parentId = this.parseCategoryId(category.parent_category_id);
        if (parentId === null && categoryId !== null) {
          parents.set(
            categoryId,
            category.category_name || `Category ${categoryId}`
          );
        } else if (parentId !== null && !parents.has(parentId)) {
          parents.set(
            parentId,
            category.parent_category_name || `Category ${parentId}`
          );
        }
      });
      this.parentCategories = Array.from(parents, ([id, name]) => ({ id, name }));
    });
  }
  onParentChange(parentId: number | string | null) {
    const id = this.parseCategoryId(parentId);
    this.selectedParentId = id;
    this.childCategories = id === null
      ? []
      : this.allCategories.filter(
        category => this.parseCategoryId(category.parent_category_id) === id
      );
    this.selectedChildCategoryId = null;
    this.addProductService.setField('category_id', null);
  }
  onChildCategoryChange(categoryId: number | string | null) {
    const id = this.parseCategoryId(categoryId);
    this.selectedChildCategoryId = id;
    this.addProductService.setField('category_id', id);
    const selectedCategory = this.childCategories.find(
      category => this.parseCategoryId(category.category_id) === id
    );
  }
  fetchUOM() {
    this.http.get<any>(`${this.apiUrl}/api/uoms/active`).subscribe(res => {
      this.uom = res.data.map((uom: any) => ({
        id: uom.id,
        name: uom.name,
        type: uom.uom_type,
        code: uom.code
      }));
      // Initialize matching UOM if UOM is already selected, otherwise pre-select common default (Pcs / Piece / Each / Unit)
      const baseUomId = this.addProductService.getPayload()?.base_uom_id;
      if (baseUomId) {
        this.selectedUomId = baseUomId;
      } else if (this.uom.length > 0) {
        const defaultUom = this.uom.find(u =>
          /^(pcs|pc|piece|pieces|ea|each|unit)$/i.test((u.code || '').trim()) ||
          /^(pcs|pc|piece|pieces|each|unit)$/i.test((u.name || '').trim())
        ) ?? this.uom[0];
        this.onUomChange(defaultUom.id);
      }
    });
  }
  onDescriptionChange(value: string) {
    this.addProductService.setField('description', value);
  }
  onNameChange(value: string) {
    this.productName = value;
    this.addProductService.setField('name', value);
    const sku = value
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '_');
    this.addProductService.setField('sku', sku);
    console.log('Generated SKU:', sku);
  }
  onItemTypeChange(value: string) {
    this.productType = value;
    this.addProductService.setField('product_type', value);
  }
  onSellableChange(event: Event) {
    const checked = (event.target as HTMLInputElement).checked;
    this.addProductService.setField('is_sellable', checked);
  }
  get isSellable(): boolean {
    return this.addProductService.getPayload().is_sellable;
  }
  onPurchasableChange(event: Event) {
    const checked = (event.target as HTMLInputElement).checked;
    this.addProductService.setField('is_purchasable', checked);
  }
  get isPurchasable(): boolean {
    return this.addProductService.getPayload().is_purchasable;
  }
  onTrackInventoryChange(event: Event) {
    const checked = (event.target as HTMLInputElement).checked;
    this.addProductService.setField('track_inventory', checked);
  }
  get trackInventory(): boolean {
    return this.addProductService.getPayload().track_inventory ?? true;
  }
  onUomChange(value: number | string | null | undefined) {
    const uomId = this.parseCategoryId(value);
    this.selectedUomId = uomId;
    this.addProductService.setField('base_uom_id', uomId);
    const selectedUom = uomId !== null ? this.uom.find(u => u.id === uomId) : undefined;
    this.addProductService.setBaseUnit(selectedUom?.code ?? '');
  }
  onBarcodeChange(value: string) {
    this.barcodeValue = value;
    // Save in main product payload
    this.addProductService.setField('barcode', value);
  }
  onBarcodeTypeChange(value: string) {
    this.barcodeType = value;
    this.addProductService.setField('barcode_type', value);
  }
  onHasVariantsChange(event: Event) {
    const checked = (event.target as HTMLInputElement).checked;
    this.hasVariants = checked;
    this.addProductService.setField("has_variants", checked);
    if (checked) {
      this.isTyping = false;
      this.barcodeValue = "";
      this.addProductService.setField("barcode", "");
    }
  }
  onClickPlusIcon() {
    this.isTyping = true;
  }
  onConfirm() {
    this.isTyping = false;
  }
  onCancel() {
    this.isTyping = false;
  }
  fetchTax() {
    this.http.get<any>(`${this.apiUrl}/api/tax-categories/active`).subscribe(res => {
      this.tax = res.data || [];
      this.taxCategoriesLoaded = true;
      this.applyOrganizationDefaultTax();
    });
  }
  fetchPriceLists() {
    this.http.get<any>(`${this.apiUrl}/api/price-lists/active`).subscribe(res => {
      this.priceLists = (res?.data || []).map((pl: any) => ({ id: pl.id, name: pl.name }));
      if (!this.selectedPriceListId && this.priceLists.length > 0) {
        this.selectedPriceListId = this.priceLists[0].id;
      }
    });
  }
  onTaxChange(taxId: number | string | null | undefined) {
    const id = this.parseCategoryId(taxId);
    this.selectedTaxId = id;
    this.taxSelectedByUser = true;
    this.addProductService.setField('tax_category_id', this.selectedTaxId);
  }

  private loadOrganizationDefaultTax(organizationId: number | null): void {
    this.organizationDefaultTaxId = null;
    if (!organizationId) {
      return;
    }

    this.http.get<any>(`${this.apiUrl}/api/organizations/${organizationId}`).subscribe({
      next: response => {
        const organization = response?.data ?? response;
        this.organizationDefaultTaxId = this.parseCategoryId(organization?.default_tax_category_id);
        this.applyOrganizationDefaultTax();
      },
      error: err => console.error('Failed to load organization tax default:', err),
    });
  }

  private applyOrganizationDefaultTax(): void {
    if (this.taxSelectedByUser || !this.taxCategoriesLoaded || !this.organizationDefaultTaxId) {
      return;
    }
    const activeDefault = this.tax.find(t => Number(t.id) === this.organizationDefaultTaxId);
    if (!activeDefault) {
      return;
    }
    this.selectedTaxId = activeDefault.id;
    this.addProductService.setField('tax_category_id', activeDefault.id);
  }
  get hasVariantsEnabled(): boolean {
    return this.addProductService.getHasVariants();
  }

  get skuValue(): string {
    return (this.addProductService.getPayload()?.sku || '').toString();
  }

  onSkuChange(value: string): void {
    this.addProductService.setField('sku', (value || '').trim().toUpperCase());
  }

  get isActiveInCatalog(): boolean {
    return this.addProductService.getPayload()?.is_active !== false;
  }

  onActiveChange(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.addProductService.setField('is_active', checked);
  }

  get selectedOrganizationName(): string {
    const found = this.stores.find(s => Number(s.id) === Number(this.selectedStoreId));
    return found?.name || 'Default organization';
  }

  onNext(): void {
    if (this.isEditMode) {
      this.stepComplete.emit();
      return;
    }

    const payload = this.addProductService.getPayload();
    if (!payload?.organization_id) {
      this.toasty.error('Please select an organization before submitting.');
      return;
    }
    if (!payload?.name?.trim() || !payload?.sku?.trim()) {
      this.toasty.error('Please enter a product name before submitting.');
      return;
    }

    const existing = this.addProductService.getCreatedProduct();
    if (existing?.id || this.addProductService.getHasVariants()) {
      this.stepComplete.emit();
      return;
    }

    this.addProductService.submitProduct().subscribe({
      next: (res: any) => {
        this.addProductService.setCreatedProduct(res?.data || res);
        this.addProductService.clearCreatedProductVariants();
        this.stepComplete.emit();

        const productId = Number(this.addProductService.getCreatedProduct()?.id || 0);
        const hasVariants = !!this.addProductService.getPayload()?.has_variants;
        if (!productId) {
          this.toasty.error('Invalid product id');
          return;
        }
        if (!hasVariants) {
          this.postBarcode(productId);
          this.postSellingPrice(productId, payload.base_uom_id ? Number(payload.base_uom_id) : null);
        }
        this.toasty.success('Product added successfully');
      },
      error: (err) => {
        console.error('Error while adding product:', err);
        this.toasty.error('Failed to add product');
      }
    });
  }
  postSellingPrice(productId: number, baseUomId: number | null) {
    if (this.sellingPrice === null || this.sellingPrice === undefined || Number.isNaN(Number(this.sellingPrice))) {
      return;
    }
    if (!this.selectedPriceListId) {
      return;
    }
    const pricePayload = {
      is_active: true,
      price_list_id: Number(this.selectedPriceListId),
      product_id: productId,
      product_variant_id: null,
      uom_id: baseUomId,
      min_quantity: 0,
      max_quantity: 0,
      price: Number(this.sellingPrice),
      valid_from: null,
      valid_to: null,
      metadata: { additionalProp1: {} },
    };
    this.addProductService.postProductPrice(pricePayload).subscribe({
      next: () => {
        console.log('Selling price saved successfully');
      },
      error: (err) => {
        console.error('Failed to save selling price:', err);
        this.toasty.error('Product created, but failed to save selling price');
      }
    });
  }
  postBarcode(productId: number) {
    const barcode = (this.addProductService.getPayload().barcode || '').trim();
    if (!barcode) {
      return;
    }
    const payload = {
      barcode,
      barcode_type: (this.addProductService.getPayload().barcode_type || this.barcodeType || 'EAN13'),
      is_primary: true,
      metadata: {},
      product_id: productId,
      product_variant_id: null
    };
    this.http.post(`${this.addProductService.apiUrl}/api/product-barcodes`, payload)
      .subscribe({
        next: (res) => {
          console.log('Barcode created successfully:', res);
        },
        error: (err) => {
          console.error('Failed to create barcode:', err);
        }
      });
  }
  private extractVariantAttributes(category: CategoryApiItem | undefined): string[] {
    if (!category) {
      return [];
    }
    const metadataAttributes = this.extractVariantAttributesFromMetadata(
      category.category_metadata ?? category.categoryMetadata
    );
    if (metadataAttributes.length > 0) {
      return metadataAttributes;
    }
    const candidates = [
      category.variant_attributes,
      category.variantAttributes,
      category.attributes,
      category.attribute_values,
      category.attributeValues,
      category.variant_options,
      category.variantOptions,
    ];
    const attributes: string[] = [];
    candidates.forEach(source => {
      if (!Array.isArray(source)) {
        return;
      }
      source.forEach((item: any) => {
        if (typeof item === "string") {
          attributes.push(item);
          return;
        }
        if (!item || typeof item !== "object") {
          return;
        }
        if (item.is_variant === false) {
          return;
        }
        const name =
          item.name ||
          item.attribute_name ||
          item.attributeName ||
          item.label ||
          item.title ||
          item.attribute?.name ||
          item.attribute?.attribute_name;
        if (name) {
          attributes.push(String(name));
        }
      });
    });
    return Array.from(
      new Set(attributes.map(attr => attr.trim()).filter(Boolean))
    );
  }
  private extractVariantAttributesFromMetadata(rawMetadata: unknown): string[] {
    if (!rawMetadata) {
      return [];
    }
    let metadataObj: any = rawMetadata;
    if (typeof rawMetadata === "string") {
      const trimmed = rawMetadata.trim();
      if (!trimmed) {
        return [];
      }
      metadataObj = this.tryParseJson(trimmed);
      if (!metadataObj) {
        const decoded = this.decodeBase64ToString(trimmed);
        metadataObj = decoded ? this.tryParseJson(decoded) : null;
      }
    }
    if (!metadataObj || typeof metadataObj !== "object") {
      return [];
    }
    const variantAttributes =
      metadataObj.variant_attributes ?? metadataObj.variantAttributes;
    if (!variantAttributes) {
      return [];
    }
    if (
      typeof variantAttributes === "object" &&
      !Array.isArray(variantAttributes)
    ) {
      return Object.keys(variantAttributes)
        .map(key => key.trim())
        .filter(Boolean);
    }
    if (Array.isArray(variantAttributes)) {
      return variantAttributes
        .map(item =>
          typeof item === "string"
            ? item
            : item?.name || item?.attribute_name || item?.attributeName
        )
        .map((name: any) => String(name || "").trim())
        .filter(Boolean);
    }
    return [];
  }
  private decodeBase64ToString(value: string): string | null {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padding = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + "=".repeat(padding);
    try {
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    } catch {
      return null;
    }
  }
  private tryParseJson(value: string): any | null {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  private parseCategoryId(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const id = Number(value);
    return Number.isFinite(id) && id > 0 ? id : null;
  }
}
