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
    barcode: '',
    base_uom_id: 0,
    brand_id: 0,
    category_id: 0,
    description: '',
    is_active: true,
    is_batch_managed: false,
    is_purchasable: false,
    is_sellable: true,
    is_serialized: false,
    name: '',
    organization_id: 0,
    product_type: '',
    retail_price: '1',
    sku: '',
    tax_category_id: 0,
    track_inventory: true
  };

  // ✅ BehaviorSubject so components can REACT to changes
  private createdProduct$ = new BehaviorSubject<any>(null);

  constructor(private http: HttpClient) {}

  setField(key: string, value: any) {
    this.productPayload[key] = value;
  }

  getPayload() {
    return this.productPayload;
  }

  submitProduct() {
    return this.http.post(`${this.apiUrl}/api/pos/products`, this.productPayload);
  }

  /** Save the API response — emits to all subscribers */
  setCreatedProduct(product: any) {
    this.createdProduct$.next(product);
    console.log('CREATED PRODUCT SAVED:', product);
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
  }

  postProductPrice(payload: any) {
    return this.http.post(`${this.apiUrl}/api/product-prices`, payload);
  }

  postInventory(payload: {
    max_stock_level: string;
    metadata: { [key: string]: any };
    product_id: number;
    product_variant_id: null;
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