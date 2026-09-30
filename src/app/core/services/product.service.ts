import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, of, delay, map, catchError } from 'rxjs';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface ProductPackage {
  uom: string;
  uom_code: string;
  uom_name: string;
  uom_id: number;
  price: number;
  min_quantity: number;
  max_quantity: number | null;
  barcodes: string[];
  decimal_places: number;
  currency_code: string;
  price_list: string;
  price_list_id?: number;
  price_list_code?: string;
  price_list_name?: string;
  price_list_type?: string;
  metadata?: any;
}

export interface Product {
  id: number;
  barcode: string;
  itemNo: string;
  size: string;
  name: string;
  category: string;
  categoryId: number;
  price: number;
  retail_price?: number;
  discount_percent?: number | string;
  image: string;
  stockQuantity: number;     // quantity_available
  stockOnHand?: number;      // quantity_on_hand
  stockAllocated?: number;   // quantity_allocated
  sku?: string;
  brandName?: string;
  description?: string;
  packages?: ProductPackage[];
  variants?: any[];          // product_variants from backend
  allowDecimalQuantity?: boolean;
  decimalPlaces?: number;
  taxRate?: number;
  taxIsInclusive?: boolean;
}

export interface BackendProduct {
  product_id: number;
  sku: string;
  product_name: string;
  description: string;
  category_id: number;
  category_name: string;
  brand_name: string;
  barcode: string;
  uom_code: string;
  decimal_places: number;
  retail_price: number;
  promo_price: number | null;
  effective_price: number;
  has_promotion: boolean;
  promotion_name: string | null;
  discount_percent: number | null;
  promo_min_quantity: number | null;
  tax_rate: number;
  tax_is_inclusive: boolean;
  quantity_available: number;
  quantity_on_hand: number;
  quantity_allocated: number;
  is_in_stock: boolean;
  is_low_stock: boolean;
  reorder_level: number;
  allow_decimal_quantity: boolean;
  is_serialized: boolean;
  is_batch_managed: boolean;
  product_metadata: any;
  package_n_price?: ProductPackage[];
  product_uom_conversions?: any[];
}

@Injectable({
  providedIn: 'root'
})
export class ProductService {

  private apiUrl = environment.baseUrl;

  private draftOrders: any[] = [
    {
      orderNumber: '23566',
      itemCount: 25,
      price: 'Sr 103.23',
      customerName: 'John Doe',
      billDateTime: '29/12/2024  2:20',
    },
  ];

  private defaultImages: { [key: number]: string } = {
    2: './assets/images/products/image-5.png',
    3: './assets/images/products/image-11.png',
    4: './assets/images/products/image-3.png',
    5: './assets/images/products/image-2.png',
    6: './assets/images/products/image-8.png',
    7: './assets/images/products/image-13.png',
    8: './assets/images/products/image-4.png',
    9: './assets/images/products/image-7.png',
    10: './assets/images/products/image-9.png',
    11: './assets/images/products/image-12.png',
    12: './assets/images/products/image-6.png',
  };

  constructor(private http: HttpClient) {}

  /**
   * Get current store ID from localStorage.
   * Throws an error if not set — callers must handle this.
   */
  getStoreId(): number {
    const storedStoreId = localStorage.getItem('store_id');

    if (!storedStoreId) {
      console.error('❌ No store_id found in localStorage. Was a store selected at login?');
      throw new Error('No store selected. Please log in and select a store.');
    }

    const parsed = parseInt(storedStoreId, 10);

    if (isNaN(parsed)) {
      console.error('❌ store_id in localStorage is not a valid number:', storedStoreId);
      throw new Error('Invalid store ID. Please log in again.');
    }

    return parsed;
  }

  /**
   * Transform backend product to frontend model
   */
  private transformProduct(backendProduct: BackendProduct, index: number): Product {
    // Parse packages
    const pckgs = (() => {
      let raw = backendProduct.package_n_price;
      if (!raw) return [];
      if (Array.isArray(raw)) return [...raw];
      if (typeof raw === 'string') {
        try {
          const decoded = atob(raw);
          const parsed = JSON.parse(decoded);
          if (Array.isArray(parsed)) return [...parsed];
        } catch (e) {
          console.error('Failed to decode base64 packages:', e);
        }
      }
      return [];
    })();

    // Check if the backend returns promotion info at the root level of the product
    const hasPromo = !!(backendProduct.promo_price && backendProduct.promo_price > 0 && backendProduct.promotion_name);

    if (hasPromo && pckgs.length > 0) {
      // Check if a promotional package already exists
      const alreadyHasPromoPkg = pckgs.some(p => (p.price_list_type ?? '') === 'promotional');
      if (!alreadyHasPromoPkg) {
        // Find base package (prefer retail, fallback to first one)
        const basePkg = pckgs.find(p => (p.price_list_type ?? '') === 'retail') || pckgs[0];
        if (basePkg) {
          const promoPkg: ProductPackage = {
            ...basePkg,
            price: backendProduct.promo_price!,
            min_quantity: backendProduct.promo_min_quantity || 1.0,
            price_list: backendProduct.promotion_name || 'Special Offer',
            price_list_name: backendProduct.promotion_name || 'Special Offer',
            price_list_code: 'PROMOTIONAL',
            price_list_type: 'promotional',
            metadata: {
              ...(basePkg.metadata || {}),
              promotion_name: backendProduct.promotion_name
            }
          };
          pckgs.unshift(promoPkg);
        }
      }
    }
    // Sort packages: Carton -> Box -> Pieces
    const getUomWeight = (uom: string): number => {
      const code = (uom || '').toLowerCase();
      if (code.includes('ctn') || code.includes('carton') || code.includes('crt')) return 0;
      if (code.includes('box') || code.includes('bx')) return 1;
      if (code.includes('pcs') || code.includes('pc') || code.includes('piece') || code.includes('single') || code.includes('unit')) return 2;
      return 3;
    };

    pckgs.sort((a, b) => {
      const wA = getUomWeight(a.uom_code);
      const wB = getUomWeight(b.uom_code);
      if (wA !== wB) return wA - wB;
      const promoA = (a.price_list_type ?? '') === 'promotional' ? 0 : 1;
      const promoB = (b.price_list_type ?? '') === 'promotional' ? 0 : 1;
      return promoA - promoB;
    });

    const transformed: Product = {
      id: backendProduct.product_id,
      barcode: backendProduct.barcode,
      itemNo: backendProduct.sku,
      size: backendProduct.uom_code,
      name: backendProduct.product_name,
      category: backendProduct.category_name || 'Other',
      categoryId: backendProduct.category_id,
      price: hasPromo ? backendProduct.promo_price! : backendProduct.effective_price,
      retail_price: backendProduct.retail_price,
      discount_percent: hasPromo ? backendProduct.discount_percent || undefined : undefined,
      image: this.defaultImages[backendProduct.category_id] || './assets/images/products/image-1.png',
      stockQuantity: backendProduct.quantity_available,
      stockOnHand: backendProduct.quantity_on_hand,
      stockAllocated: backendProduct.quantity_allocated,
      sku: backendProduct.sku,
      brandName: backendProduct.brand_name || undefined,
      description: backendProduct.description,
      packages: pckgs,
      variants: (backendProduct as any).product_variants || [],
      allowDecimalQuantity: backendProduct.allow_decimal_quantity,
      decimalPlaces: backendProduct.decimal_places,
      taxRate: backendProduct.tax_rate,
      taxIsInclusive: backendProduct.tax_is_inclusive,
    };

    (transformed as any).__backend_data = {
      product_uom_conversions: backendProduct.product_uom_conversions || [],
      brand_name: backendProduct.brand_name,
      has_promotion: backendProduct.has_promotion || hasPromo,
      promotion_name: backendProduct.promotion_name,
    };

    return transformed;
  }

  /**
   * Extract products from various response formats
   */
  private extractProductsFromResponse(response: any): BackendProduct[] {
    if (!response) return [];
    if (response.data && Array.isArray(response.data)) {
      return response.data;
    }
    if (response.data?.data && Array.isArray(response.data.data)) {
      return response.data.data;
    }
    if (response.data?.products && Array.isArray(response.data.products)) {
      return response.data.products;
    }
    if (response.data?.items && Array.isArray(response.data.items)) {
      return response.data.items;
    }
    if (Array.isArray(response)) {
      return response;
    }
    if (response.products && Array.isArray(response.products)) {
      return response.products;
    }
    if (response.items && Array.isArray(response.items)) {
      return response.items;
    }
    console.error('❌ Unexpected response format:', response);
    return [];
  }

  /**
   * Fetch categories
   */
  async getCategories(): Promise<any[]> {
    const categoriesUrl = `${this.apiUrl}/api/pos/categories`;

    try {
      console.log('🔵 Fetching categories from:', categoriesUrl);

      const response = await firstValueFrom(
        this.http.get<any>(categoriesUrl).pipe(
          map((apiResponse) => {
            let categories = [];
            if (apiResponse.data && Array.isArray(apiResponse.data)) {
              categories = apiResponse.data;
            } else if (Array.isArray(apiResponse)) {
              categories = apiResponse;
            } else if (apiResponse.categories && Array.isArray(apiResponse.categories)) {
              categories = apiResponse.categories;
            }
            console.log(`✅ Loaded ${categories.length} categories`);
            return categories;
          }),
          catchError((error) => {
            console.error('❌ Error fetching categories from API:', error);
            return of([]);
          })
        )
      );

      return response;
    } catch (error) {
      console.error('❌ Error in getCategories:', error);
      return [];
    }
  }

  /**
   * Fetch products by category with pagination (default max 100 products).
   * Returns empty array (never mock/fallback) if API fails.
   */
  async getProductsByCategory(categoryId: number, storeId?: number, page: number = 1, limit: number = 100): Promise<Product[]> {
    // Resolve store ID — throws if missing
    let targetStoreId: number;
    try {
      targetStoreId = storeId ?? this.getStoreId();
    } catch (err: any) {
      console.error('❌ Cannot fetch products:', err.message);
      return [];
    }

    const params = new HttpParams()
      .set('page', page.toString())
      .set('limit', limit.toString())
      .set('offset', ((page - 1) * limit).toString());

    const productsUrl = `${this.apiUrl}/api/pos/stores/${targetStoreId}/products/category/${categoryId}`;

    try {
      console.log(`🔵 Fetching products for category ${categoryId} from store ${targetStoreId} (page: ${page}, limit: ${limit})`);

      const response = await firstValueFrom(
        this.http.get<any>(productsUrl, { params }).pipe(
          map((apiResponse) => {
            let backendProducts = this.extractProductsFromResponse(apiResponse);

            if (backendProducts.length === 0) {
              console.warn(`⚠️ No products found for category ${categoryId} in store ${targetStoreId}`);
              return [];
            }

            // Safety limit to guarantee maximum products fetched/processed
            if (backendProducts.length > limit) {
              const start = Math.max(0, (page - 1) * limit);
              backendProducts = backendProducts.slice(start, start + limit);
            }

            console.log(`✅ Found ${backendProducts.length} products for category ${categoryId}`);

            const transformed = backendProducts
              .filter(p => p.is_in_stock)
              .map((product, index) => this.transformProduct(product, index));

            const uniqueMap = new Map<number, Product>();
            for (const prod of transformed) {
              const existing = uniqueMap.get(prod.id);
              if (!existing) {
                uniqueMap.set(prod.id, prod);
              } else if (prod.price < existing.price) {
                uniqueMap.set(prod.id, prod);
              }
            }
            const deduplicated = Array.from(uniqueMap.values());
            console.log(`✅ Transformed and deduplicated: ${deduplicated.length} products`);
            return deduplicated;
          }),
          catchError((error) => {
            console.error(`❌ API error fetching products for category ${categoryId} in store ${targetStoreId}:`, error);
            return of([]); // Return empty — no fallback to mock or store 1
          })
        )
      );

      return response;
    } catch (error) {
      console.error('❌ Unexpected error in getProductsByCategory:', error);
      return [];
    }
  }

  /**
   * Fetch all products for the selected store with pagination (default max 100 products).
   * Returns empty array (never mock/fallback) if API fails.
   */
  async getProducts(storeId?: number, page: number = 1, limit: number = 100): Promise<Product[]> {
    // Resolve store ID — throws if missing
    let targetStoreId: number;
    try {
      targetStoreId = storeId ?? this.getStoreId();
    } catch (err: any) {
      console.error('❌ Cannot fetch products:', err.message);
      return [];
    }

    const params = new HttpParams()
      .set('page', page.toString())
      .set('limit', limit.toString())
      .set('offset', ((page - 1) * limit).toString());

    const productsUrl = `${this.apiUrl}/api/pos/stores/${targetStoreId}/products`;

    try {
      console.log(`🔵 Fetching products from store ${targetStoreId} (page: ${page}, limit: ${limit})`);

      const response = await firstValueFrom(
        this.http.get<any>(productsUrl, { params }).pipe(
          map((apiResponse) => {
            let backendProducts = this.extractProductsFromResponse(apiResponse);

            if (backendProducts.length === 0) {
              console.warn(`⚠️ No products found for store ${targetStoreId}`);
              return [];
            }

            // Safety limit to guarantee maximum products fetched/processed
            if (backendProducts.length > limit) {
              const start = Math.max(0, (page - 1) * limit);
              backendProducts = backendProducts.slice(start, start + limit);
            }

            console.log(`✅ Found ${backendProducts.length} products from store ${targetStoreId}`);

            const transformed = backendProducts
              .filter(p => p.is_in_stock)
              .map((product, index) => this.transformProduct(product, index));

            const uniqueMap = new Map<number, Product>();
            for (const prod of transformed) {
              const existing = uniqueMap.get(prod.id);
              if (!existing) {
                uniqueMap.set(prod.id, prod);
              } else if (prod.price < existing.price) {
                uniqueMap.set(prod.id, prod);
              }
            }
            const deduplicated = Array.from(uniqueMap.values());
            console.log(`✅ Transformed and deduplicated: ${deduplicated.length} products`);
            return deduplicated;
          }),
          catchError((error) => {
            console.error(`❌ API error fetching products for store ${targetStoreId}:`, error);
            return of([]); // Return empty — no fallback to mock or store 1
          })
        )
      );

      return response;
    } catch (error) {
      console.error('❌ Unexpected error in getProducts:', error);
      return [];
    }
  }

  async getDraftProducts(): Promise<any[]> {
    return firstValueFrom(
      of(this.draftOrders).pipe(delay(200))
    );
  }

  /**
   * Lookup product barcode directly via GET /api/product-barcodes/lookup/{barcode}
   * Returns raw barcode metadata.
   */
  async lookupProductByBarcode(barcode: string): Promise<any> {
    const cleanBarcode = (barcode || '').trim();
    if (!cleanBarcode) return null;

    try {
      const url = `${this.apiUrl}/api/product-barcodes/lookup/${encodeURIComponent(cleanBarcode)}`;
      const res = await firstValueFrom(this.http.get<any>(url));
      return res?.data ?? res;
    } catch (e) {
      console.warn(`Barcode lookup for ${cleanBarcode} returned error:`, e);
      return null;
    }
  }

  /**
   * Search and return the full product with complete store pricing, packages,
   * stock, and taxes directly from the backend database across all products.
   * Single call: GET /api/pos/stores/{store_id}/products/search?q={barcode}&limit=1
   */
  async getFullProductByBarcode(barcode: string, storeId?: number): Promise<Product | null> {
    const cleanBarcode = (barcode || '').trim();
    if (!cleanBarcode) return null;

    try {
      let targetStoreId: number;
      try {
        targetStoreId = storeId ?? this.getStoreId();
      } catch {
        targetStoreId = 1;
      }

      const url = `${this.apiUrl}/api/pos/stores/${targetStoreId}/products/search?q=${encodeURIComponent(cleanBarcode)}&limit=1`;
      console.log('🔵 Searching complete product by barcode from backend:', cleanBarcode);
      const res = await firstValueFrom(this.http.get<any>(url));

      const rawProduct = res?.data?.[0] ?? (Array.isArray(res?.data) ? res.data[0] : res?.data);
      if (rawProduct && (rawProduct.product_id || rawProduct.id)) {
        return this.transformProduct(rawProduct, 0);
      }
    } catch (e) {
      console.error('Error searching product by barcode in backend:', e);
    }
    return null;
  }

  /**
   * Single-call backend search by barcode/SKU across the entire product catalog.
   */
  async searchProductByBarcode(barcode: string): Promise<any> {
    try {
      const cleanBarcode = (barcode || '').trim();
      if (!cleanBarcode) return null;

      let storeId: number;
      try {
        storeId = this.getStoreId();
      } catch {
        storeId = 1;
      }

      const url = `${this.apiUrl}/api/pos/stores/${storeId}/products/search?q=${encodeURIComponent(cleanBarcode)}&limit=1`;
      const res = await firstValueFrom(this.http.get<any>(url));
      if (res && res.data && res.data.length > 0) {
        return { data: res.data[0] };
      }
    } catch (e) {
      console.error('Error searching product by barcode:', e);
    }
    return null;
  }

  findProductByBarcode(barcode: string, products: Product[]): Product | undefined {
    return products.find(p => p.barcode === barcode);
  }
}