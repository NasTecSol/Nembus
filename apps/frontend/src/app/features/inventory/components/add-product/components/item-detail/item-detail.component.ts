import { CommonModule } from "@angular/common";
import { Component, EventEmitter, OnInit, Output } from "@angular/core";
import { TranslateModule } from "@ngx-translate/core";
import { environment } from "../../../../../../../environments/environment";
import { HttpClient } from '@angular/common/http';
import { FormsModule } from "@angular/forms";
import { forkJoin } from "rxjs";
import { AddProductService } from "../../../../../../core/services/add-product.service";
import { AuthService } from "../../../../../../core/services/auth.service";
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
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: "./item-detail.component.html",
})
export class ItemDetailComponent implements OnInit {
  @Output() stepComplete = new EventEmitter<void>();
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
  stores: { id: number; name: string }[] = [];
  selectedStoreId: number | null = null;
  selectedChildCategoryId: number | null = null;
  uom: { id: number; name: string; code: string; type: string }[] = [];
  selectedUomId: number | null = null;
  barcodeValue: string = '';
  brands: { id: number; name: string }[] = [];
  selectedBrandId: number | null = null;
  constructor(
    private http: HttpClient,
    public addProductService: AddProductService,
    private authService: AuthService
  ) { }
  ngOnInit(): void {
    this.addProductService.setField("has_variants", this.hasVariants);
    
    const payload = this.addProductService.getPayload();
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
    this.fetchOragnization();
    this.fetchBrands();
    this.fetchParentCategories();
    this.fetchUOM();
  }
  fetchOragnization() {
    this.http.get<any>(`${this.apiUrl}/api/organizations`).subscribe(res => {
      this.stores = res.data.map((store: any) => ({
        id: store.id,
        name: store.name
      }));
    });
  }
  onStoreChange(value: number | string | null | undefined) {
    this.selectedStoreId = this.parseCategoryId(value);
    this.addProductService.setField('organization_id', this.selectedStoreId);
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
    this.addProductService.setVariantAttributes([]);
  }
  onChildCategoryChange(categoryId: number | string | null) {
    const id = this.parseCategoryId(categoryId);
    this.selectedChildCategoryId = id;
    this.addProductService.setField('category_id', id);
    const selectedCategory = this.childCategories.find(
      category => this.parseCategoryId(category.category_id) === id
    );
    this.addProductService.setVariantAttributes(
      this.extractVariantAttributes(selectedCategory)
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
      // Initialize matching UOM if UOM is already selected
      const baseUomId = this.addProductService.getPayload()?.base_uom_id;
      if (baseUomId) {
        this.selectedUomId = baseUomId;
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
  onNext(): void {
    this.stepComplete.emit();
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