export type ApprovalDetailKind = 'catalog_prices' | 'sap_shortage' | 'generic';

export interface CatalogPriceLine {
  productName: string;
  productId?: number;
  sku?: string;
  uom: string;
  uomId?: number;
  oldPrice: number | null;
  newPrice: number | null;
}

export interface SapShortageLine {
  productName: string;
  productId?: number;
  sku?: string;
  quantity: number;
  uom: string;
  uomId?: number;
  sapOnHand: number;
}

export interface ApprovalStructuredDetail {
  kind: ApprovalDetailKind;
  contextFields: { label: string; value: string }[];
  catalogPrices: CatalogPriceLine[];
  sapShortage?: {
    transactionNumber?: string;
    warehouseCode?: string;
    storeId?: string;
    totalAmount?: number | null;
    items: SapShortageLine[];
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row) => asRecord(row)) as Record<string, unknown>[];
}

function readNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function readProductId(row: Record<string, unknown>): number | undefined {
  const id = readNumber(row['product_id'] ?? row['productId']);
  return id != null && id > 0 ? id : undefined;
}

function readUomId(row: Record<string, unknown>): number | undefined {
  const id = readNumber(row['uom_id'] ?? row['uomId']);
  return id != null && id > 0 ? id : undefined;
}

/** Prefer human UOM codes/names — never surface raw numeric uom_id alone. */
export function resolveUomLabel(row: Record<string, unknown>): string {
  const textFields = [
    'uom_code',
    'uom_name',
    'uom',
    'unit',
    'unit_of_measure',
    'uomCode',
    'uomName',
    'base_uom_code',
    'base_uom_name',
  ];
  for (const key of textFields) {
    const val = row[key];
    if (val != null && typeof val !== 'object' && String(val).trim()) {
      return String(val).trim();
    }
  }
  return '—';
}

function readProductName(row: Record<string, unknown>): string {
  const name =
    row['product_name'] ??
    row['productName'] ??
    row['name'] ??
    row['title'] ??
  row['description'];
  if (name != null && String(name).trim()) return String(name).trim();
  const sku = row['product_sku'] ?? row['sku'] ?? row['productSku'];
  return sku != null ? String(sku) : 'Product';
}

function extractPriceLines(payload: Record<string, unknown>): CatalogPriceLine[] {
  const listKeys = [
    'price_changes',
    'price_change_items',
    'items',
    'products',
    'changes',
    'lines',
  ];
  for (const key of listKeys) {
    const rows = asArray(payload[key]);
    if (!rows.length) continue;
    const parsed = rows.map((row) => toCatalogLine(row));
    if (parsed.some((l) => l.productName !== 'Product' || l.oldPrice != null || l.newPrice != null)) {
      return parsed;
    }
  }
  if (payload['product_name'] || payload['product_sku'] || payload['new_price']) {
    return [toCatalogLine(payload)];
  }
  return [];
}

function toCatalogLine(row: Record<string, unknown>): CatalogPriceLine {
  return {
    productName: readProductName(row),
    productId: readProductId(row),
    sku: optionalText(row['product_sku'] ?? row['sku'] ?? row['productSku']),
    uom: resolveUomLabel(row),
    uomId: readUomId(row),
    oldPrice: readNumber(
      row['old_price'] ??
        row['previous_price'] ??
        row['from_price'] ??
        row['current_price'] ??
        row['old_selling_price'],
    ),
    newPrice: readNumber(
      row['new_price'] ??
        row['proposed_price'] ??
        row['to_price'] ??
        row['selling_price'] ??
        row['new_selling_price'],
    ),
  };
}

function optionalText(value: unknown): string | undefined {
  if (value == null) return undefined;
  const s = String(value).trim();
  return s || undefined;
}

function extractSapShortage(
  payload: Record<string, unknown>,
): ApprovalStructuredDetail['sapShortage'] | undefined {
  const items = asArray(payload['shortage_items']);
  if (!items.length) return undefined;
  return {
    transactionNumber: optionalText(payload['transaction_number']),
    warehouseCode: optionalText(payload['warehouse_code']),
    storeId: optionalText(payload['store_id']),
    totalAmount: readNumber(payload['total_amount']),
    items: items.map((row) => ({
      productName: readProductName(row),
      productId: readProductId(row),
      sku: optionalText(row['product_sku'] ?? row['sku']),
      quantity: readNumber(row['quantity']) ?? 0,
      uom: resolveUomLabel(row),
      uomId: readUomId(row),
      sapOnHand: readNumber(row['sap_on_hand'] ?? row['on_hand']) ?? 0,
    })),
  };
}

export function parseApprovalPayload(
  domain: string,
  payload: Record<string, unknown> | null,
): ApprovalStructuredDetail {
  const empty: ApprovalStructuredDetail = {
    kind: 'generic',
    contextFields: [],
    catalogPrices: [],
  };
  if (!payload) return empty;

  const sap = extractSapShortage(payload);
  if (domain === 'sap_invoice' || sap) {
    const contextFields: { label: string; value: string }[] = [];
    if (sap?.transactionNumber) {
      contextFields.push({ label: 'Transaction', value: sap.transactionNumber });
    }
    if (sap?.warehouseCode) {
      contextFields.push({ label: 'Warehouse', value: sap.warehouseCode });
    }
    if (sap?.storeId) contextFields.push({ label: 'Store', value: sap.storeId });
    if (sap?.totalAmount != null) {
      contextFields.push({ label: 'Total amount', value: String(sap.totalAmount) });
    }
    return {
      kind: 'sap_shortage',
      contextFields,
      catalogPrices: [],
      sapShortage: sap,
    };
  }

  const catalogPrices = extractPriceLines(payload);
  if (domain === 'catalog' || domain === 'Price Changes' || catalogPrices.length) {
    const contextFields: { label: string; value: string }[] = [];
    if (payload['store_id'] != null) {
      contextFields.push({ label: 'Store', value: String(payload['store_id']) });
    }
    return {
      kind: 'catalog_prices',
      contextFields,
      catalogPrices,
    };
  }

  return {
    kind: 'generic',
    contextFields: buildGenericContext(payload),
    catalogPrices: [],
  };
}

const SKIP_GENERIC_KEYS = new Set([
  'shortage_items',
  'price_changes',
  'price_change_items',
  'items',
  'products',
  'changes',
  'lines',
  'reason',
]);

export function buildGenericContext(
  payload: Record<string, unknown>,
): { label: string; value: string }[] {
  return Object.entries(payload)
    .filter(([key, value]) => !SKIP_GENERIC_KEYS.has(key) && !Array.isArray(value))
    .filter(([key]) => key !== 'uom_id' && key !== 'product_id')
    .map(([key, value]) => ({
      label: humanizeKey(key),
      value:
        value == null
          ? '—'
          : typeof value === 'object'
            ? JSON.stringify(value)
            : String(value),
    }));
}

export function humanizeKey(key: string): string {
  return key
    .replace(/_/g, ' ')
    .replace(/\bid\b/gi, 'ID')
    .replace(/\buom\b/gi, 'UOM')
    .replace(/\bsku\b/gi, 'SKU')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function priceDeltaPercent(
  oldPrice: number | null,
  newPrice: number | null,
): number | null {
  if (oldPrice == null || newPrice == null || oldPrice === 0) return null;
  return ((newPrice - oldPrice) / oldPrice) * 100;
}