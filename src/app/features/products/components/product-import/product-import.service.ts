import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import * as XLSX from 'xlsx';
import {
  LINKED_PRODUCT_SHEETS,
  linkedProductNameFormula,
} from './product-import-linked-names';
import { environment } from '../../../../../environments/environment';
import {
  REFERENCE_COLUMNS,
  resolveReference,
} from './product-import-references';

type Data = Record<string, any>;
export interface ImportRow {
  sheet: string;
  row: number;
  values: Record<string, string>;
}
export interface ImportIssue {
  sheet: string;
  row: number;
  column: string;
  message: string;
}
export interface ImportReferences {
  categories: Data[];
  brands: Data[];
  uoms: Data[];
  taxes: Data[];
  priceLists: Data[];
  stores: Data[];
  locations: Data[];
  catalog: Data[];
}
export interface ImportProduct {
  source: ImportRow;
  payload: Data;
  variants: Data[];
  prices: Data[];
  stock: Data[];
  status: 'ready' | 'importing' | 'complete' | 'partial' | 'failed';
  productId?: number;
  stage: string;
  message: string;
}
export const IMPORT_COLUMNS: Record<string, string[]> = {
  Products: [
    'sku',
    'name',
    'product_type',
    'category_id',
    'brand_id',
    'base_uom_id',
    'tax_category_id',
    'barcode',
    'barcode_type',
    'description',
    'has_variants',
    'track_inventory',
    'is_sellable',
    'is_purchasable',
    'allow_decimal_quantity',
    'is_active',
  ],
  Variants: [
    'product_sku',
    'variant_sku',
    'variant_name',
    'attributes_json',
    'barcode',
    'barcode_type',
  ],
  Prices: [
    'product_sku',
    'variant_sku',
    'price_list_id',
    'price',
    'min_quantity',
    'max_quantity',
  ],
  Stock: [
    'product_sku',
    'variant_sku',
    'store_id',
    'storage_location_id',
    'quantity_on_hand',
    'reorder_level',
    'reorder_quantity',
    'max_stock_level',
  ],
};

export function extractImportList(
  response: any,
  request = 'API response',
  collectionKeys: string[] = [],
): Data[] {
  const shape = (value: unknown): string => {
    if (value === null) return 'null';
    if (Array.isArray(value)) return `array(${value.length})`;
    if (typeof value === 'object')
      return `object with keys [${Object.keys(value!).slice(0, 20).join(', ')}]`;
    return typeof value;
  };
  const reject = (reason: string): never => {
    const summary = `body: ${shape(response)}; data: ${shape(response?.data)}; data.data: ${shape(response?.data?.data)}`;
    console.error('[Product Import] API response could not be read', {
      request,
      reason,
      shape: summary,
    });
    throw new Error(`${request}: ${reason} Received ${summary}.`);
  };
  if (response?.success === false) reject('The API reported success=false.');
  if (Array.isArray(response)) return response;
  for (const value of [
    response?.data,
    response?.data?.data,
    response?.data?.products,
    response?.data?.items,
    response?.products,
    response?.items,
    ...collectionKeys.flatMap((key) => [
      response?.[key],
      response?.data?.[key],
      response?.data?.data?.[key],
    ]),
  ]) {
    if (Array.isArray(value)) return value;
  }
  return reject(
    'Expected a list of records but no supported array field was found.',
  );
}

export function readImportWorkbook(
  workbook: XLSX.WorkBook,
  organizationId?: number,
): ImportRow[] {
  if (!workbook.Sheets['Products'])
    throw new Error(
      'The workbook must contain a Products sheet. Download the template first.',
    );
  const templateOrg = workbook.Sheets['Instructions']?.['B2']?.v;
  if (organizationId && templateOrg && Number(templateOrg) !== organizationId)
    throw new Error(
      'This template belongs to another organization. Download a new template for the current organization.',
    );
  const allowedSheets = [
    ...Object.keys(IMPORT_COLUMNS),
    'Instructions',
    'References',
    'Examples',
    '_ImportLists',
  ];
  if (workbook.SheetNames.some((name) => !allowedSheets.includes(name)))
    throw new Error(
      'Unrecognized sheet name. Keep the exact sheet names from the template.',
    );
  const rows: ImportRow[] = [];
  const productHeaders = (
    XLSX.utils.sheet_to_json<string[]>(workbook.Sheets['Products'], {
      header: 1,
      range: 0,
    })[0] || []
  ).map((value) => String(value).trim().toLowerCase());
  for (const [sheet, columns] of Object.entries(IMPORT_COLUMNS)) {
    const worksheet = workbook.Sheets[sheet];
    if (!worksheet) continue;
    const range = XLSX.utils.decode_range(worksheet['!ref'] || 'A1');
    if (range.e.r > 10000 || range.e.c > 50)
      throw new Error(
        `${sheet}: maximum 10,000 rows and 50 columns per sheet.`,
      );
    const cells = XLSX.utils.sheet_to_json<string[]>(worksheet, {
      header: 1,
      defval: '',
      raw: false,
      blankrows: true,
      range: 0,
    });
    const headers = (cells[0] || []).map((value) =>
      String(value).trim().toLowerCase(),
    );
    if (
      columns.some(
        (column) =>
          !headers.includes(column) &&
          !headers.includes(REFERENCE_COLUMNS[column]),
      ) ||
      columns.some(
        (column) =>
          headers.includes(column) &&
          REFERENCE_COLUMNS[column] &&
          headers.includes(REFERENCE_COLUMNS[column]),
      ) ||
      new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length
    ) {
      throw new Error(
        `${sheet}: missing or duplicate column headers. Use the downloaded template without removing columns.`,
      );
    }
    if (
      headers.some(
        (header) =>
          header &&
          !(
            header === 'product_name' && LINKED_PRODUCT_SHEETS.includes(sheet)
          ) &&
          !columns.includes(header) &&
          !columns.some((column) => REFERENCE_COLUMNS[column] === header),
      )
    )
      throw new Error(
        `${sheet}: unrecognized column. Use the template headers.`,
      );
    for (let index = 1; index < cells.length; index++) {
      if (
        !cells[index].some(
          (value, col) =>
            headers[col] !== 'product_name' && String(value).trim(),
        )
      )
        continue;
      const values: Record<string, string> = {};
      headers.forEach((header, col) => {
        if (header && header !== 'product_name')
          values[header] = String(cells[index][col] ?? '').trim();
      });
      for (let col = 0; col <= range.e.c; col++) {
        const formula =
          worksheet[XLSX.utils.encode_cell({ r: index, c: col })]?.f;
        if (
          formula &&
          headers[col] === 'product_name' &&
          LINKED_PRODUCT_SHEETS.includes(sheet) &&
          formula ===
            linkedProductNameFormula(
              index + 1,
              headers.indexOf('product_sku'),
              productHeaders.indexOf('sku'),
              productHeaders.indexOf('name'),
            )
        )
          continue;
        if (formula)
          throw new Error(
            `${sheet}, row ${index + 1}: replace formulas with their values before uploading.`,
          );
      }
      rows.push({ sheet, row: index + 1, values });
    }
  }
  if (!rows.some((row) => row.sheet === 'Products'))
    throw new Error('Products sheet has no data rows.');
  if (rows.filter((row) => row.sheet === 'Products').length > 1000)
    throw new Error('Import up to 1,000 products per workbook.');
  return rows;
}

/** Pure validation: no writes are allowed until the entire workbook passes. */
export function validateImport(
  rows: ImportRow[],
  refs: ImportReferences,
  organizationId: number,
): { products: ImportProduct[]; issues: ImportIssue[] } {
  const issues: ImportIssue[] = [];
  const products: ImportProduct[] = [];
  const key = (value: unknown) =>
    String(value ?? '')
      .trim()
      .toLowerCase();
  const issue = (row: ImportRow, column: string, message: string) =>
    issues.push({
      sheet: row.sheet,
      row: row.row,
      column:
        REFERENCE_COLUMNS[column] &&
        Object.prototype.hasOwnProperty.call(
          row.values,
          REFERENCE_COLUMNS[column],
        )
          ? REFERENCE_COLUMNS[column]
          : column,
      message,
    });
  const required = (row: ImportRow, column: string) => {
    const value = row.values[column] || '';
    if (!value) issue(row, column, 'Required value.');
    return value;
  };
  const numeric = (
    row: ImportRow,
    column: string,
    fallback = 0,
    requiredValue = false,
  ) => {
    const raw = requiredValue ? required(row, column) : row.values[column];
    const value = raw ? Number(raw) : fallback;
    if (!Number.isFinite(value) || value < 0)
      issue(
        row,
        column,
        'Enter a finite number of zero or greater (without currency symbols or separators).',
      );
    return value;
  };
  const bool = (row: ImportRow, column: string, fallback: boolean) => {
    const raw = key(row.values[column]);
    if (!raw) return fallback;
    if (['true', 'yes', '1'].includes(raw)) return true;
    if (['false', 'no', '0'].includes(raw)) return false;
    issue(row, column, 'Use TRUE or FALSE.');
    return fallback;
  };
  const lookup = (
    row: ImportRow,
    column: string,
    list: Data[],
    optional = false,
  ) => {
    const namedColumn = REFERENCE_COLUMNS[column];
    if (
      namedColumn &&
      Object.prototype.hasOwnProperty.call(row.values, namedColumn)
    ) {
      const value = row.values[namedColumn];
      if (optional && !value) return null;
      if (!required(row, namedColumn)) return null;
      const resolved = resolveReference(refs, column, value, list);
      if (resolved.id === null)
        issue(
          row,
          namedColumn,
          resolved.ambiguous
            ? 'This name matches more than one record. Choose the full name/path and code from the template dropdown.'
            : 'Unknown name or a location belonging to another store. Choose a value from the template dropdown or References sheet.',
        );
      return resolved.id;
    }
    if (optional && !row.values[column]) return null;
    const id = Number(required(row, column));
    if (
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      !list.some((item) => Number(item['id'] ?? item['category_id']) === id)
    )
      issue(row, column, 'Use a valid ID from the References sheet.');
    return id;
  };
  const seenSkus = new Set<string>();
  const existingSkus = new Set<string>();
  const seenBarcodes = new Set<string>();
  refs.catalog.forEach((product) => {
    existingSkus.add(key(product['sku']));
    const variants = product['product_variants'] ?? product['variants'];
    if (Array.isArray(variants))
      variants.forEach((variant: Data) =>
        existingSkus.add(key(variant['variant_sku'] ?? variant['sku'])),
      );
  });
  const uniqueSku = (row: ImportRow, column: string) => {
    const sku = required(row, column);
    if (seenSkus.has(key(sku)))
      issue(row, column, 'Duplicate SKU in this workbook (case insensitive).');
    if (existingSkus.has(key(sku)))
      issue(
        row,
        column,
        'SKU already exists. This import creates new products only.',
      );
    seenSkus.add(key(sku));
    return sku;
  };
  const barcode = (row: ImportRow) => {
    const code = row.values['barcode'];
    const type = row.values['barcode_type'] || 'CODE128';
    if (!['CODE128', 'EAN13', 'EAN8', 'UPC'].includes(type))
      issue(row, 'barcode_type', 'Use CODE128, EAN13, EAN8, or UPC.');
    if (!code) return;
    if (seenBarcodes.has(code))
      issue(row, 'barcode', 'Duplicate barcode in this workbook.');
    seenBarcodes.add(code);
    const length = ({ EAN13: 13, EAN8: 8, UPC: 12 } as Record<string, number>)[
      type
    ];
    if (length) {
      if (!new RegExp(`^\\d{${length}}$`).test(code))
        issue(
          row,
          'barcode',
          `${type} requires ${length} digits. Format Excel barcode cells as Text to preserve leading zeros.`,
        );
      else {
        const digits = code.split('').map(Number);
        const check = digits.pop()!;
        const sum = digits
          .reverse()
          .reduce(
            (total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1),
            0,
          );
        if ((10 - (sum % 10)) % 10 !== check)
          issue(row, 'barcode', 'Invalid barcode check digit.');
      }
    }
  };
  const bySku = new Map<string, ImportProduct>();
  for (const row of rows.filter((item) => item.sheet === 'Products')) {
    const sku = uniqueSku(row, 'sku');
    const payload: Data = {
      organization_id: organizationId,
      sku,
      name: required(row, 'name'),
      product_type: required(row, 'product_type').toUpperCase(),
      category_id: lookup(row, 'category_id', refs.categories),
      brand_id: lookup(row, 'brand_id', refs.brands, true),
      base_uom_id: lookup(row, 'base_uom_id', refs.uoms),
      tax_category_id: lookup(row, 'tax_category_id', refs.taxes),
      description: row.values['description'] || '',
      barcode: row.values['barcode'] || null,
      has_variants: bool(row, 'has_variants', false),
      track_inventory: bool(row, 'track_inventory', true),
      is_sellable: bool(row, 'is_sellable', true),
      is_purchasable: bool(row, 'is_purchasable', false),
      allow_decimal_quantity: bool(row, 'allow_decimal_quantity', false),
      is_active: bool(row, 'is_active', true),
      is_batch_managed: false,
      is_serialized: false,
      retail_price: '0',
    };
    if (
      ![
        'RAW_MATERIAL',
        'FINISHED_GOODS',
        'CONSUMABLE',
        'SERVICE',
        'NON_STOCK',
      ].includes(payload['product_type'])
    )
      issue(
        row,
        'product_type',
        'Use RAW_MATERIAL, FINISHED_GOODS, CONSUMABLE, SERVICE, or NON_STOCK.',
      );
    if (payload['has_variants'] && payload['barcode'])
      issue(
        row,
        'barcode',
        'For products with variants, put barcodes in the Variants sheet.',
      );
    barcode(row);
    const product: ImportProduct = {
      source: row,
      payload,
      variants: [],
      prices: [],
      stock: [],
      status: 'ready',
      stage: '',
      message: '',
    };
    products.push(product);
    bySku.set(key(sku), product);
  }
  const variants = new Map<string, { product: ImportProduct; payload: Data }>();
  for (const row of rows.filter((item) => item.sheet === 'Variants')) {
    const product = bySku.get(key(required(row, 'product_sku')));
    const sku = uniqueSku(row, 'variant_sku');
    if (!product) {
      issue(
        row,
        'product_sku',
        'Product SKU must exist in the Products sheet.',
      );
      continue;
    }
    if (!product.payload['has_variants'])
      issue(row, 'product_sku', 'Set has_variants to TRUE for this product.');
    let attributes: unknown = {};
    try {
      attributes = JSON.parse(required(row, 'attributes_json'));
    } catch {
      issue(
        row,
        'attributes_json',
        'Use a JSON object, for example {"Color":"Red","Size":"M"}.',
      );
    }
    if (
      !attributes ||
      typeof attributes !== 'object' ||
      Array.isArray(attributes) ||
      !Object.keys(attributes).length ||
      Object.entries(attributes).some(
        ([name, value]) =>
          !name.trim() || typeof value !== 'string' || !value.trim(),
      )
    )
      issue(
        row,
        'attributes_json',
        'Provide at least one attribute with a nonempty text value.',
      );
    const signature = JSON.stringify(
      Object.entries(attributes || {}).sort(([a], [b]) => a.localeCompare(b)),
    );
    if (product.variants.some((variant) => variant['_signature'] === signature))
      issue(
        row,
        'attributes_json',
        'Duplicate attribute combination for this product.',
      );
    barcode(row);
    const payload: Data = {
      variant_sku: sku,
      variant_name: required(row, 'variant_name'),
      variant_attributes: attributes,
      is_active: true,
      metadata: {},
      _source: row,
      _signature: signature,
    };
    product.variants.push(payload);
    variants.set(key(sku), { product, payload });
  }
  const seenPrices = new Set<string>();
  const seenStock = new Set<string>();
  for (const row of rows.filter((item) =>
    ['Prices', 'Stock'].includes(item.sheet),
  )) {
    const product = bySku.get(key(required(row, 'product_sku')));
    if (!product) {
      issue(
        row,
        'product_sku',
        'Product SKU must exist in the Products sheet.',
      );
      continue;
    }
    const variantSku = row.values['variant_sku'] || '';
    const variant = variants.get(key(variantSku));
    if (
      product.payload['has_variants']
        ? !variant || variant.product !== product
        : !!variantSku
    )
      issue(
        row,
        'variant_sku',
        'Use a variant belonging to this product, or leave blank for a product without variants.',
      );
    if (row.sheet === 'Prices') {
      const listId = lookup(row, 'price_list_id', refs.priceLists);
      const price = numeric(row, 'price', 0, true);
      const min = numeric(row, 'min_quantity', 0);
      const max = row.values['max_quantity']
        ? numeric(row, 'max_quantity')
        : null;
      if (max !== null && max < min)
        issue(
          row,
          'max_quantity',
          'Maximum quantity must be at least the minimum.',
        );
      const identity = `${key(product.payload['sku'])}|${key(variantSku)}|${listId}`;
      if (seenPrices.has(identity))
        issue(
          row,
          'price_list_id',
          'Only one base-unit price per product/variant and price list is supported.',
        );
      seenPrices.add(identity);
      product.prices.push({
        price_list_id: listId,
        price,
        min_quantity: min,
        max_quantity: max,
        _variantSku: variantSku,
        _source: row,
      });
    } else {
      if (!product.payload['track_inventory'])
        issue(
          row,
          'product_sku',
          'Stock cannot be imported when track_inventory is FALSE.',
        );
      const storeId = lookup(row, 'store_id', refs.stores);
      const locationId = lookup(
        row,
        'storage_location_id',
        refs.locations.filter(
          (location) => Number(location['store_id']) === storeId,
        ),
      );
      const quantity = numeric(row, 'quantity_on_hand', 0, true);
      if (
        !product.payload['allow_decimal_quantity'] &&
        !Number.isInteger(quantity)
      )
        issue(
          row,
          'quantity_on_hand',
          'Fractional stock requires allow_decimal_quantity = TRUE.',
        );
      const identity = `${key(product.payload['sku'])}|${key(variantSku)}|${storeId}|${locationId}`;
      if (seenStock.has(identity))
        issue(
          row,
          'storage_location_id',
          'Duplicate stock row for this product/variant and location.',
        );
      seenStock.add(identity);
      product.stock.push({
        store_id: storeId,
        storage_location_id: locationId,
        quantity_on_hand: String(quantity),
        quantity_available: String(quantity),
        quantity_allocated: '0',
        quantity_in_transit: '0',
        quantity_on_order: '0',
        reorder_level: String(numeric(row, 'reorder_level')),
        reorder_quantity: String(numeric(row, 'reorder_quantity')),
        max_stock_level: String(numeric(row, 'max_stock_level')),
        metadata: {},
        _variantSku: variantSku,
        _source: row,
      });
    }
  }
  for (const product of products) {
    if (product.payload['has_variants'] && !product.variants.length)
      issue(
        product.source,
        'has_variants',
        'Add at least one row to the Variants sheet.',
      );
    if (product.payload['is_sellable']) {
      const targets = product.payload['has_variants']
        ? product.variants.map((variant) => variant['variant_sku'])
        : [''];
      for (const target of targets) {
        if (
          !product.prices.some(
            (price) => key(price['_variantSku']) === key(target),
          )
        )
          issue(
            product.source,
            'sku',
            `Add a Prices row for ${target || product.payload['sku']} (sellable product).`,
          );
      }
    }
  }
  return { products, issues };
}

@Injectable({ providedIn: 'root' })
export class ProductImportService {
  private readonly url = environment.baseUrl;
  constructor(private readonly http: HttpClient) {}

  private async getList(
    path: string,
    collectionKeys: string[],
    params?: HttpParams,
    allowEmptyLocations = false,
  ): Promise<{ response: any; items: Data[] }> {
    const url = `${this.url}/api/${path}`;
    const request = `GET ${url}${params ? '?' + params.toString() : ''}`;
    let response: any;
    try {
      response = await firstValueFrom(this.http.get(url, { params }));
    } catch (error: any) {
      throw new Error(
        `${request}: HTTP ${error?.status ?? 'error'}. ${error?.error?.message || error?.message || 'Request failed.'}`,
      );
    }
    return {
      response,
      // This endpoint represents stores without storage locations as data: null.
      // Keep catalog/reference parsing strict unless the caller opts in explicitly.
      items:
        allowEmptyLocations &&
        response?.statusCode === 200 &&
        response?.success !== false &&
        response?.data === null
          ? []
          : extractImportList(response, request, collectionKeys),
    };
  }

  async loadReferences(organizationId: number): Promise<ImportReferences> {
    const sources = [
      { path: 'pos/categories', keys: ['categories'] },
      { path: 'brands/active', keys: ['brands'] },
      { path: 'uoms/active', keys: ['uoms'] },
      {
        path: 'tax-categories/active',
        keys: ['tax_categories', 'taxCategories'],
      },
      { path: 'price-lists/active', keys: ['price_lists', 'priceLists'] },
      { path: 'stores', keys: ['stores'] },
    ];
    const lists = await Promise.all(
      sources.map(
        async (source) => (await this.getList(source.path, source.keys)).items,
      ),
    );
    const scoped = (list: Data[]) =>
      list.filter(
        (item) =>
          !item['organization_id'] ||
          Number(item['organization_id']) === organizationId,
      );
    const stores = scoped(lists[5]);
    const locations = (
      await Promise.all(
        stores.map(async (store) => {
          const { items } = await this.getList(
            `stores/${store['id']}/storage-locations`,
            ['storage_locations', 'storageLocations'],
            undefined,
            true,
          );
          if (
            items.some(
              (location) =>
                location['store_id'] != null &&
                Number(location['store_id']) !== Number(store['id']),
            )
          ) {
            throw new Error(
              `GET ${this.url}/api/stores/${store['id']}/storage-locations: The API returned a location belonging to another store. Check the storage-location response.`,
            );
          }
          return items.map((location) => ({
            ...location,
            store_id: store['id'],
          }));
        }),
      )
    ).flat();
    return {
      categories: scoped(lists[0]),
      brands: scoped(lists[1]),
      uoms: scoped(lists[2]),
      taxes: scoped(lists[3]),
      priceLists: scoped(lists[4]),
      stores,
      locations,
      catalog: await this.loadCatalog(organizationId),
    };
  }

  async loadCatalog(organizationId: number): Promise<Data[]> {
    const catalog: Data[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= 1000; page++) {
      const params = new HttpParams()
        .set('organization_id', organizationId)
        .set('limit', 100)
        .set('offset', catalog.length)
        .set('page', page);
      const { response, items } = await this.getList(
        'products/master-catalog',
        ['products'],
        params,
      );
      for (const item of items) {
        const identity = String(
          item['product_id'] ?? item['id'] ?? item['sku'],
        );
        if (seen.has(identity))
          throw new Error(
            'Catalog pagination repeated products. Existing SKUs could not be safely verified.',
          );
        seen.add(identity);
      }
      catalog.push(...items);
      const containers = [
        response,
        response?.data,
        response?.pagination,
        response?.meta,
        response?.data?.pagination,
        response?.data?.meta,
      ].filter(Boolean);
      const total = containers
        .flatMap((container) => [
          container.total,
          container.total_count,
          container.total_products,
          container.totalProducts,
        ])
        .find(
          (value) =>
            value !== undefined &&
            value !== null &&
            Number.isFinite(Number(value)),
        );
      const next = containers
        .flatMap((container) => [
          container.has_next,
          container.hasNext,
          container.has_next_page,
        ])
        .find((value) => typeof value === 'boolean');
      const pages = containers
        .flatMap((container) => [container.total_pages, container.totalPages])
        .find((value) => Number(value) > 0);
      if (
        next === false ||
        (total !== undefined && catalog.length >= Number(total)) ||
        (pages && page >= Number(pages))
      )
        return catalog;
      if (!items.length) {
        if (
          next === true ||
          (total !== undefined && catalog.length < Number(total))
        )
          throw new Error(
            'Catalog pagination ended before all existing SKUs were verified.',
          );
        return catalog;
      }
    }
    throw new Error(
      'Catalog is too large to verify safely. Contact your administrator for a server-side import.',
    );
  }

  /** Sequential writes make the result report explicit about the last successful stage. No automatic retries. */
  async importProduct(product: ImportProduct): Promise<boolean> {
    product.status = 'importing';
    product.stage = 'Product';
    let writeAttempted = false;
    const post = async (path: string, payload: Data) => {
      writeAttempted = true;
      const response: any = await firstValueFrom(
        this.http.post(`${this.url}/api/${path}`, payload),
      );
      if (response?.success === false)
        throw new Error(response.message || 'API rejected the request.');
      return response?.data ?? response;
    };
    try {
      const productPayload = { ...product.payload };
      if (productPayload['has_variants']) delete productPayload['barcode'];
      const created = await post('pos/products', productPayload);
      product.productId = Number(created?.id ?? created?.product_id);
      if (!Number.isSafeInteger(product.productId) || product.productId <= 0)
        throw new Error(
          'API did not return a product ID. Check the catalog before attempting another import.',
        );
      const variantIds = new Map<string, number>();
      const saveBarcode = async (source: ImportRow, variantId: number) => {
        if (!source.values['barcode']) return;
        product.stage = `Barcode (${source.sheet} row ${source.row})`;
        await post('product-barcodes', {
          product_id: product.productId,
          product_variant_id: variantId,
          barcode: source.values['barcode'],
          barcode_type: source.values['barcode_type'] || 'CODE128',
          is_primary: true,
          metadata: {},
        });
      };
      for (const variant of product.variants) {
        product.stage = `Variant (${variant['variant_sku']})`;
        const { _source, _signature, ...payload } = variant;
        const result = await post('product-variants', {
          ...payload,
          product_id: product.productId,
        });
        const id = Number(result?.id ?? result?.product_variant_id);
        if (!Number.isSafeInteger(id) || id <= 0)
          throw new Error('API did not return a variant ID.');
        variantIds.set(String(variant['variant_sku']).toLowerCase(), id);
        await saveBarcode(_source, id);
      }
      for (const price of product.prices) {
        product.stage = `Price (row ${price['_source'].row})`;
        const { _source, _variantSku, ...payload } = price;
        await post('product-prices', {
          ...payload,
          max_quantity: payload['max_quantity'] ?? 0,
          product_id: product.productId,
          product_variant_id: _variantSku
            ? variantIds.get(String(_variantSku).toLowerCase())
            : null,
          uom_id: product.payload['base_uom_id'],
          is_active: true,
          valid_from: null,
          valid_to: null,
          metadata: {},
        });
      }
      for (const stock of product.stock) {
        product.stage = `Stock (row ${stock['_source'].row})`;
        const { _source, _variantSku, ...payload } = stock;
        await post('inventory-stock', {
          ...payload,
          product_id: product.productId,
          product_variant_id: _variantSku
            ? variantIds.get(String(_variantSku).toLowerCase())
            : null,
        });
      }
      product.status = 'complete';
      product.stage = 'Complete';
      product.message = 'All requested records saved.';
      return true;
    } catch (error: any) {
      // A lost response can mean the server committed a write. Never silently retry it.
      product.status =
        product.productId || writeAttempted ? 'partial' : 'failed';
      const detail =
        error?.error?.message || error?.message || 'Request failed.';
      product.message = `${detail} Check existing records before retrying; earlier stages may already be saved.`;
      return false;
    }
  }
}
