/**
 * @nembus/storefront-sdk - Module: production
 * 
 * Production timeline and spec configuration for atelier/bespoke orders.
 */
export interface SpecTemplateLink {
  id: number;
  product_id: number;
  spec_template_id: number;
  spec_template_code: string;
  addon_service_product_id?: number;
}

export interface ProductSpecsResponse {
  product_id: number;
  sku: string;
  name: string;
  colors: Array<{ id: number; code: string; name: string }>;
  sizes: Array<{ id: number; code: string; name: string }>;
  variant_axes: Record<string, any>;
  linked_spec_template?: SpecTemplateLink;
}

export interface ProductionTimelineEntry {
  id: string;
  order_number: string;
  status: string;
  stage: string;
  karigar_id?: number;
  partner_id?: number;
  started_at?: string;
  completed_at?: string;
  estimated_completion?: string;
}

export interface WorkOrder {
  id: string;
  order_number: string;
  product_id: number;
  spec_template_id: number;
  status: string;
  karigar_id?: string;
  partner_id?: string;
  service_po_number?: string;
  sales_order_number?: string;
  created_at: string;
  updated_at: string;
}

/**
 * Get product specs (color/size configurator) for a product slug.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param slug - The product slug
 * @returns Product specifications and variant options
 */
export async function getSpecs(
  baseUrl: string,
  storefrontKey: string,
  slug: string
): Promise<ProductSpecsResponse> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/products/${slug}/specs`, {
    method: "GET",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Get specs failed: ${response.status}`);
  }

  return response.json();
}

/**
 * Get production timeline for an order.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param orderNumber - The order number
 * @returns Production timeline entries
 */
export async function getProductionTimeline(
  baseUrl: string,
  storefrontKey: string,
  orderNumber: string
): Promise<ProductionTimelineEntry[]> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/orders/${orderNumber}/production`, {
    method: "GET",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Get production timeline failed: ${response.status}`);
  }

  const data = await response.json();
  return data.timeline || data;
}

/**
 * Get work order details for production tracking.
 * 
 * @param baseUrl - The API base URL
 * @param storefrontKey - The storefront API key
 * @param workOrderId - The work order ID
 * @returns Work order details
 */
export async function getWorkOrder(
  baseUrl: string,
  storefrontKey: string,
  workOrderId: string
): Promise<WorkOrder> {
  const response = await fetch(`${baseUrl}/api/storefront/v1/orders/work-orders/${workOrderId}`, {
    method: "GET",
    headers: {
      "X-Storefront-Key": storefrontKey,
      "Content-Type": "application/json",
    },
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.message || `Get work order failed: ${response.status}`);
  }

  return response.json();
}