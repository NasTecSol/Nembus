import { CartItem } from '../store/cart/cart.model';
import { Product, ProductPackage } from '../services/product.service';

/** Returns how many inventory base units one sold UOM represents. */
export function getStockUnitsPerPackage(product: Product, pkg: ProductPackage): number | null {
  return getStockUnitsPerUom(product, pkg.uom_code);
}

export function getStockUnitsPerUom(product: Product, uomCode: string | undefined): number | null {
  const baseCode = normalizeUom(product.size);
  const selectedCode = normalizeUom(uomCode);
  if (!baseCode || !selectedCode) return null;
  if (baseCode === selectedCode) return 1;

  const backend = (product as any).__backend_data;
  const conversions = backend?.product_uom_conversions || (product as any).product_uom_conversions || [];
  const graph = new Map<string, Array<{ code: string; factor: number }>>();
  for (const conversion of conversions) {
    const from = normalizeUom(conversion.from_uom_code);
    const to = normalizeUom(conversion.to_uom_code);
    const factor = Number(conversion.conversion_factor);
    if (!from || !to || !Number.isFinite(factor) || factor <= 0) continue;
    graph.set(from, [...(graph.get(from) || []), { code: to, factor }]);
    graph.set(to, [...(graph.get(to) || []), { code: from, factor: 1 / factor }]);
  }

  const queue: Array<{ code: string; factor: number }> = [{ code: selectedCode, factor: 1 }];
  const visited = new Set<string>();
  while (queue.length) {
    const current = queue.shift()!;
    if (current.code === baseCode) return current.factor;
    if (visited.has(current.code)) continue;
    visited.add(current.code);
    for (const edge of graph.get(current.code) || []) {
      if (!visited.has(edge.code)) queue.push({ code: edge.code, factor: current.factor * edge.factor });
    }
  }
  return null;
}

export function getCartLineProductId(item: CartItem): number | undefined {
  if (item.menuItemId != null || item.isReturn) return undefined;
  if (item.productId != null) return Number(item.productId);
  const id = String(item.id ?? '').split('_')[0];
  const productId = Number(id);
  return Number.isFinite(productId) ? productId : undefined;
}

export function getCartLineStockFactor(item: CartItem, product?: Product | null): number | null {
  if (item.stockUnitsPerQuantity !== undefined && Number.isFinite(item.stockUnitsPerQuantity) && item.stockUnitsPerQuantity > 0) {
    return item.stockUnitsPerQuantity;
  }
  if (!product) return null;

  const pkg = getCartLinePackage(item, product);
  const sizeMatch = String(item.size || '').match(/\(([^()]*)\)\s*$/);
  return getStockUnitsPerUom(product, sizeMatch?.[1]?.trim() || pkg?.uom_code);
}

export function getCartLinePackage(item: CartItem, product: Product): ProductPackage | undefined {
  const sizeMatch = String(item.size || '').match(/\(([^()]*)\)\s*$/);
  const uomCode = sizeMatch?.[1]?.trim();
  const uomId = Number(String(item.id ?? '').split('_')[2]);
  return product.packages?.find(p => (uomCode && normalizeUom(p.uom_code) === normalizeUom(uomCode)) || (Number.isFinite(uomId) && p.uom_id === uomId));
}

export function getProductStockUsage(items: CartItem[], productId: number, product?: Product | null, excludeItemId?: any): number | null {
  let used = 0;
  for (const item of items) {
    if (item.isReturn || item.menuItemId != null || item.id === excludeItemId || getCartLineProductId(item) !== productId) continue;
    const factor = getCartLineStockFactor(item, product);
    if (factor === null) return null;
    used += item.quantity * factor;
  }
  return used;
}

function normalizeUom(code: unknown): string {
  return String(code ?? '').trim().toUpperCase();
}
