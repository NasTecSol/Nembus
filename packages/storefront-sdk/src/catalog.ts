/**
 * @nembus/storefront-sdk - Module: catalog
 * 
 * Catalog browsing functions for products and categories.
 */
export interface StorefrontProductDTO {
  product_id: number;
  sku: string;
  name: string;
  description?: string;
  category_name?: string;
  brand_name?: string;
  variant_id?: number;
  variant_sku?: string;
  variant_name?: string;
  price: number;
  compare_at_price?: number;
  currency_code: string;
  quantity_available: number;
  track_inventory: boolean;
  image_url?: string;
  images?: string[];
  attributes?: Record<string, any>;
  metadata?: Record<string, any>;
}

export interface StorefrontCategoryDTO {
  category_id: number;
  name: string;
  code?: string;
  parent_category_id?: number;
  product_count: number;
}

export interface ListProductsParams {
  limit?: number;
  offset?: number;
  price_list_id?: number;
}

export interface ListCategoriesResult {
  categories: StorefrontCategoryDTO[];
  total: number;
}

/**
 * List products with optional price list filter and pagination.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param params - Optional listing parameters
 * @returns Paginated product list
 */
export async function listProducts(
  baseUrl: string,
  storefrontKey: string,
  params: ListProductsParams = {}
): Promise<{ products: StorefrontProductDTO[]; total: number; limit: number; offset: number }> {
  const queryParams = new URLSearchParams();
  if (params.limit !== undefined) queryParams.append("limit", String(params.limit));
  if (params.offset !== undefined) queryParams.append("offset", String(params.offset));
  if (params.price_list_id !== undefined) queryParams.append("price_list_id", String(params.price_list_id));

  const response = await fetch(`${baseUrl}/api/storefront/v1/catalog/products?${queryParams.toString()}`, {
    method: "GET",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `List products failed: ${response.status}`);
  }

  return response.json();
}

/**
 * Get a specific product by ID with all active variants.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param productId - The product ID
 * @returns Product with variants
 */
export async function getProduct(
  baseUrl: string,
  storefrontKey: string,
  productId: number
): Promise<{ product: StorefrontProductDTO; variants: StorefrontProductDTO[] }> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/catalog/products/${productId}`, {
    method: "GET",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Get product failed: ${response.status}`);
  }

  return response.json();
}

/**
 * List categories.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @returns Category list
 */
export async function listCategories(
  baseUrl: string,
  storefrontKey: string
): Promise<ListCategoriesResult> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/catalog/categories`, {
    method: "GET",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `List categories failed: ${response.status}`);
  }

  return response.json();
}