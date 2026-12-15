import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject } from 'rxjs';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class AddProductService {
  apiUrl = environment.baseUrl;

  private productPayload: any = {
    allow_decimal_quantity: true,
    barcode: null,
    barcode_type: 'EAN13',
    base_uom_id: null,
    brand_id: null,
    category_id: null,
    description: '',
    is_active: true,
    is_batch_managed: false,
    is_purchasable: false,
    is_sellable: true,
    is_serialized: false,
    name: '',
    organization_id: null,
    product_type: '',
    has_variants: true,
    retail_price: '1',
    sku: '',
    tax_category_id: null,
    track_inventory: true
  };

  // ✅ BehaviorSubject so components can REACT to changes
  private createdProduct$ = new BehaviorSubject<any>(null);
  private createdProductVariants$ = new BehaviorSubject<any[]>([]);
  private variantAttributes$ = new BehaviorSubject<string[]>([]);
  private productVariants$ = new BehaviorSubject<any[]>([]);
  private hasVariants$ = new BehaviorSubject<boolean>(true);
  private trackInventory$ = new BehaviorSubject<boolean>(true);
  private currencyCode$ = new BehaviorSubject<string>('SAR');

  constructor(private http: HttpClient) {}

  setField(key: string, value: any) {
    this.productPayload[key] = value;
    if (key === "has_variants") {
      this.hasVariants$.next(!!value);
    }
    if (key === "track_inventory") {
      this.trackInventory$.next(!!value);
    }
  }

  getPayload() {
    return this.productPayload;
  }

  getHasVariants$() {
    return this.hasVariants$.asObservable();
  }

  getHasVariants() {
    return this.hasVariants$.getValue();
  }

  getTrackInventory$() {
    return this.trackInventory$.asObservable();
  }

  getTrackInventory() {
    return this.trackInventory$.getValue();
  }
  setCurrencyCode(code: string) {
    if (code) this.currencyCode$.next(code);
  }
  getCurrencyCode() {
    return this.currencyCode$.getValue();
  }
  getCurrencyCode$() {
    return this.currencyCode$.asObservable();
  }

  submitProduct() {
    const payload = { ...this.productPayload };
    delete payload.has_variants;
    delete payload.barcode_type;
    return this.http.post(`${this.apiUrl}/api/pos/products`, payload);
  }

  /** Save the API response — emits to all subscribers */
  setCreatedProduct(product: any) {
    this.createdProduct$.next(product);
  }

  /** Observable — subscribe to react to changes */
  getCreatedProduct$() {
    return this.createdProduct$.asObservable();
  }

  /** Synchronous snapshot — for one-time reads */
  getCreatedProduct() {
    return this.createdProduct$.getValue();
  }

  clearCreatedProduct() {
    this.createdProduct$.next(null);
    this.createdProductVariants$.next([]);
  }

  setCreatedProductVariants(variants: any[]) {
    const incoming = Array.isArray(variants) ? variants : [];
    const current = this.createdProductVariants$.getValue() || [];
    const merged = [...current];

    incoming.forEach(item => {
      const id = item?.id;
      if (id) {
        const existingIndex = merged.findIndex(v => v?.id === id);
        if (existingIndex >= 0) {
          merged[existingIndex] = item;
          return;
        }
      }
      merged.push(item);
    });

    this.createdProductVariants$.next(merged);
  }

  getCreatedProductVariants$() {
    return this.createdProductVariants$.asObservable();
  }

  getCreatedProductVariants() {
    return this.createdProductVariants$.getValue();
  }

  clearCreatedProductVariants() {
    this.createdProductVariants$.next([]);
  }

  setVariantAttributes(attributes: string[]) {
    const normalized = Array.from(
      new Set(
        (attributes || [])
          .map(attr => (attr || "").toString().trim())
          .filter(Boolean)
      )
    );
    this.variantAttributes$.next(normalized);
  }

  getVariantAttributes$() {
    return this.variantAttributes$.asObservable();
  }

  getVariantAttributes() {
    return this.variantAttributes$.getValue();
  }

  setProductVariants(variants: any[]) {
    this.productVariants$.next(variants || []);
  }

  getProductVariants$() {
    return this.productVariants$.asObservable();
  }

  getProductVariants() {
    return this.productVariants$.getValue();
  }

  postProductPrice(payload: any) {
    return this.http.post(`${this.apiUrl}/api/product-prices`, payload);
  }

  postProductVariant(payload: {
    is_active: boolean;
    metadata: { [key: string]: any };
    product_id: number;
    variant_attributes: { [key: string]: any };
    variant_name: string;
    variant_sku: string;
  }) {
    return this.http.post(`${this.apiUrl}/api/product-variants`, payload);
  }

  postInventory(payload: {
    max_stock_level: string;
    metadata: { [key: string]: any };
    product_id: number;
    product_variant_id: number | null;
    quantity_allocated: string;
    quantity_available: string;
    quantity_in_transit: string;
    quantity_on_hand: string;
    quantity_on_order: string;
    reorder_level: string;
    reorder_quantity: string;
    storage_location_id: number | null;
    store_id: number | null;
  }) {
    return this.http.post(`${this.apiUrl}/api/inventory-stock`, payload);
  }

  private uomData: { baseUnit?: string } = {};

  setBaseUnit(name: string) {
    this.uomData.baseUnit = name;
  }

  getBaseUnit() {
    return this.uomData.baseUnit;
  }
}
