import { TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import * as XLSX from 'xlsx';
import {
  IMPORT_COLUMNS,
  ImportReferences,
  ImportRow,
  ProductImportService,
  extractImportList,
  readImportWorkbook,
  validateImport,
} from './product-import.service';

const references = (): ImportReferences => ({
  categories: [{ category_id: 2 }],
  brands: [{ id: 3 }],
  uoms: [{ id: 4 }],
  taxes: [{ id: 5 }],
  priceLists: [{ id: 6 }],
  stores: [{ id: 7 }],
  locations: [{ id: 8, store_id: 7 }],
  catalog: [],
});
const row = (
  sheet: string,
  values: Record<string, string>,
  number = 2,
): ImportRow => ({ sheet, values, row: number });
const product = (extra: Record<string, string> = {}) =>
  row('Products', {
    sku: 'COFFEE',
    name: 'Coffee',
    product_type: 'FINISHED_GOODS',
    category_id: '2',
    base_uom_id: '4',
    tax_category_id: '5',
    ...extra,
  });
const price = (extra: Record<string, string> = {}) =>
  row('Prices', {
    product_sku: 'COFFEE',
    price_list_id: '6',
    price: '0',
    ...extra,
  });
const stock = (extra: Record<string, string> = {}) =>
  row('Stock', {
    product_sku: 'COFFEE',
    store_id: '7',
    storage_location_id: '8',
    quantity_on_hand: '10',
    ...extra,
  });

describe('Product import response parsing', () => {
  it('accepts resource-specific arrays inside response envelopes', () => {
    expect(
      extractImportList(
        { data: { storage_locations: [] } },
        'GET /api/stores/7/storage-locations',
        ['storage_locations'],
      ),
    ).toEqual([]);
    expect(
      extractImportList({ brands: [{ id: 3 }] }, 'GET /api/brands/active', [
        'brands',
      ]),
    ).toEqual([{ id: 3 }]);
    expect(
      extractImportList(
        { data: { data: { tax_categories: [{ id: 5 }] } } },
        'GET /api/tax-categories/active',
        ['tax_categories'],
      ),
    ).toEqual([{ id: 5 }]);
  });

  it('names the exact request and response fields without logging record values', () => {
    const log = spyOn(console, 'error');
    expect(() =>
      extractImportList(
        { data: null, message: 'private response text' },
        'GET /api/stores/7/storage-locations',
      ),
    ).toThrowError(/GET \/api\/stores\/7\/storage-locations:.*data: null/);
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.calls.mostRecent().args)).not.toContain(
      'private response text',
    );
  });

  it('does not assume a null or missing list means an empty catalog', () => {
    spyOn(console, 'error');
    expect(() =>
      extractImportList({ data: null }, 'GET /api/products/master-catalog'),
    ).toThrowError(/Expected a list/);
    expect(() => extractImportList({ success: false, data: [] })).toThrowError(
      /success=false/,
    );
  });
});

describe('Product import workbook validation', () => {
  it('accepts zero prices, preserves barcode text and derives available opening stock', () => {
    const result = validateImport(
      [product({ barcode: '001234' }), price(), stock()],
      references(),
      9,
    );
    expect(result.issues).toEqual([]);
    expect(result.products[0].payload['barcode']).toBe('001234');
    expect(result.products[0].payload['organization_id']).toBe(9);
    expect(result.products[0].stock[0]['quantity_available']).toBe('10');
    expect(result.products[0].prices[0]['price']).toBe(0);
  });

  it('rejects existing and workbook duplicate SKUs case insensitively', () => {
    const refs = references();
    refs.catalog = [{ sku: 'coffee' }];
    const result = validateImport(
      [product(), product({ sku: 'coffee' }), price()],
      refs,
      9,
    );
    expect(
      result.issues.some((issue) => issue.message.includes('already exists')),
    ).toBeTrue();
    expect(
      result.issues.some((issue) => issue.message.includes('Duplicate SKU')),
    ).toBeTrue();
  });

  it('rejects orphan rows, invalid references and missing sellable prices', () => {
    const result = validateImport(
      [product({ base_uom_id: '999' }), price({ product_sku: 'MISSING' })],
      references(),
      9,
    );
    expect(result.issues.map((issue) => issue.column)).toContain('base_uom_id');
    expect(result.issues.map((issue) => issue.column)).toContain('product_sku');
    expect(
      result.issues.some((issue) => issue.message.includes('Add a Prices row')),
    ).toBeTrue();
  });

  it('checks variant ownership, attribute objects and per-variant prices', () => {
    const variant = row('Variants', {
      product_sku: 'COFFEE',
      variant_sku: 'COFFEE-RED',
      variant_name: 'Red',
      attributes_json: '{"Color":"Red"}',
    });
    const good = validateImport(
      [
        product({ has_variants: 'TRUE' }),
        variant,
        price({ variant_sku: 'COFFEE-RED' }),
      ],
      references(),
      9,
    );
    expect(good.issues).toEqual([]);
    variant.values['attributes_json'] = 'null';
    const bad = validateImport(
      [
        product({ has_variants: 'TRUE' }),
        variant,
        price({ variant_sku: 'OTHER' }),
      ],
      references(),
      9,
    );
    expect(bad.issues.map((issue) => issue.column)).toContain(
      'attributes_json',
    );
    expect(bad.issues.map((issue) => issue.column)).toContain('variant_sku');
  });

  it('rejects stock at another store location, fractional stock and disabled tracking', () => {
    const refs = references();
    refs.locations[0]['store_id'] = 99;
    const result = validateImport(
      [
        product({ track_inventory: 'FALSE' }),
        price(),
        stock({ quantity_on_hand: '1.5' }),
      ],
      refs,
      9,
    );
    expect(result.issues.map((issue) => issue.column)).toContain(
      'storage_location_id',
    );
    expect(result.issues.map((issue) => issue.column)).toContain(
      'quantity_on_hand',
    );
    expect(result.issues.map((issue) => issue.column)).toContain('product_sku');
  });

  it('rejects invalid booleans, negative prices, ranges and barcode check digits', () => {
    const result = validateImport(
      [
        product({
          is_active: 'maybe',
          barcode: '4006381333932',
          barcode_type: 'EAN13',
        }),
        price({ price: '-1', min_quantity: '5', max_quantity: '2' }),
      ],
      references(),
      9,
    );
    expect(result.issues.map((issue) => issue.column)).toEqual(
      jasmine.arrayContaining([
        'is_active',
        'barcode',
        'price',
        'max_quantity',
      ]),
    );
  });

  it('rejects duplicate price and stock rows', () => {
    const result = validateImport(
      [product(), price(), price(), stock(), stock()],
      references(),
      9,
    );
    expect(result.issues.map((issue) => issue.column)).toContain(
      'price_list_id',
    );
    expect(result.issues.map((issue) => issue.column)).toContain(
      'storage_location_id',
    );
  });

  it('reads real Excel data with original row numbers and leading zeros', () => {
    const workbook = XLSX.utils.book_new();
    const headers = IMPORT_COLUMNS['Products'];
    const values = product({ barcode: '001234' }).values;
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        headers,
        [],
        headers.map((header) => values[header] || ''),
      ]),
      'Products',
    );
    const reloaded = XLSX.read(
      XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }),
      { type: 'array' },
    );
    const rows = readImportWorkbook(reloaded);
    expect(rows[0].row).toBe(3);
    expect(rows[0].values['barcode']).toBe('001234');
  });

  it('rejects formulas and templates from another organization', () => {
    const workbook = XLSX.utils.book_new();
    const headers = IMPORT_COLUMNS['Products'];
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        headers,
        headers.map((header) => product().values[header] || ''),
      ]),
      'Products',
    );
    workbook.Sheets['Products']['B2'] = {
      t: 's',
      v: 'Coffee',
      f: 'UPPER("coffee")',
    };
    expect(() => readImportWorkbook(workbook)).toThrowError(/formulas/);
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([['Template'], ['Organization', 10]]),
      'Instructions',
    );
    expect(() => readImportWorkbook(workbook, 9)).toThrowError(
      /another organization/,
    );
  });
});

describe('Product import API orchestration', () => {
  let service: ProductImportService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ProductImportService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('loads references when store 5 has null locations and store 8 has a location', fakeAsync(() => {
    let result: ImportReferences | undefined;
    void service.loadReferences(9).then((value) => (result = value));
    http
      .match((req) => !req.url.includes('storage-locations'))
      .forEach((request) =>
        request.flush({
          statusCode: 200,
          data: request.request.url.endsWith('/stores')
            ? [{ id: 5 }, { id: 8 }]
            : [],
        }),
      );
    flushMicrotasks();
    http
      .expectOne((req) => req.url.endsWith('/stores/5/storage-locations'))
      .flush({
        statusCode: 200,
        message: 'storage locations fetched successfully',
        data: null,
      });
    http
      .expectOne((req) => req.url.endsWith('/stores/8/storage-locations'))
      .flush({
        statusCode: 200,
        data: [{ id: 14, store_id: 8, code: 'Shelf-001', name: 'Spices' }],
      });
    flushMicrotasks();
    http
      .expectOne((req) => req.url.endsWith('/master-catalog'))
      .flush({ data: [], total: 0 });
    flushMicrotasks();
    expect(result?.stores.length).toBe(2);
    expect(result?.locations).toEqual([
      { id: 14, store_id: 8, code: 'Shelf-001', name: 'Spices' },
    ]);
  }));

  it('does not relabel a location returned for the wrong store', fakeAsync(() => {
    let message = '';
    void service.loadReferences(9).catch((error) => (message = error.message));
    http
      .match((req) => !req.url.includes('storage-locations'))
      .forEach((request) =>
        request.flush({
          data: request.request.url.endsWith('/stores') ? [{ id: 5 }] : [],
        }),
      );
    flushMicrotasks();
    http
      .expectOne((req) => req.url.endsWith('/stores/5/storage-locations'))
      .flush({ statusCode: 200, data: [{ id: 14, store_id: 8 }] });
    flushMicrotasks();
    expect(message).toContain('/stores/5/storage-locations');
    expect(message).toContain('another store');
    http.expectNone((req) => req.url.endsWith('/master-catalog'));
  }));

  it('identifies the store and endpoint when a successful location response has the wrong shape', fakeAsync(() => {
    spyOn(console, 'error');
    let message = '';
    void service.loadReferences(9).catch((error) => (message = error.message));
    const requests = http.match(
      (req) => !req.url.includes('storage-locations'),
    );
    expect(requests.length).toBe(6);
    requests.forEach((request) =>
      request.flush({
        data: request.request.url.endsWith('/stores') ? [{ id: 7 }] : [],
      }),
    );
    flushMicrotasks();
    http
      .expectOne((req) => req.url.endsWith('/stores/7/storage-locations'))
      .flush({ data: null });
    flushMicrotasks();
    expect(message).toContain('/api/stores/7/storage-locations');
    expect(message).toContain('data: null');
    http.expectNone((req) => req.url.endsWith('/master-catalog'));
  }));

  it('sends a simple product barcode only in product creation and continues to prices and stock', fakeAsync(() => {
    const item = validateImport(
      [product({ barcode: '001234' }), price(), stock()],
      references(),
      9,
    ).products[0];
    void service.importProduct(item);
    const create = http.expectOne((req) => req.url.endsWith('/pos/products'));
    expect(create.request.body.barcode).toBe('001234');
    create.flush({ data: { id: 11 } });
    flushMicrotasks();
    http.expectNone((req) => req.url.endsWith('/product-barcodes'));
    http
      .expectOne((req) => req.url.endsWith('/product-prices'))
      .flush({ data: { id: 13 } });
    flushMicrotasks();
    http
      .expectOne((req) => req.url.endsWith('/inventory-stock'))
      .flush({ data: { id: 14 } });
    flushMicrotasks();
    expect(item.status).toBe('complete');
    http.expectNone((req) => req.url.endsWith('/product-barcodes'));
  }));

  it('creates product, variant, variant barcode, price and stock in dependency order', fakeAsync(() => {
    const variant = row('Variants', {
      product_sku: 'COFFEE',
      variant_sku: 'RED',
      variant_name: 'Red',
      attributes_json: '{"Color":"Red"}',
      barcode: '001234',
    });
    const item = validateImport(
      [
        product({ has_variants: 'TRUE' }),
        variant,
        price({ variant_sku: 'RED' }),
        stock({ variant_sku: 'RED' }),
      ],
      references(),
      9,
    ).products[0];
    let success: boolean | undefined;
    void service.importProduct(item).then((value) => (success = value));
    const create = http.expectOne((req) => req.url.endsWith('/pos/products'));
    expect(
      Object.prototype.hasOwnProperty.call(create.request.body, 'barcode'),
    ).toBeFalse();
    create.flush({ data: { id: 11 } });
    flushMicrotasks();
    const variantRequest = http.expectOne((req) =>
      req.url.endsWith('/product-variants'),
    );
    expect(variantRequest.request.body.product_id).toBe(11);
    expect(variantRequest.request.body._source).toBeUndefined();
    variantRequest.flush({ data: { id: 12 } });
    flushMicrotasks();
    const barcodeRequest = http.expectOne((req) =>
      req.url.endsWith('/product-barcodes'),
    );
    expect(barcodeRequest.request.body.barcode).toBe('001234');
    expect(barcodeRequest.request.body.product_id).toBe(11);
    expect(barcodeRequest.request.body.product_variant_id).toBe(12);
    barcodeRequest.flush({ data: { id: 15 } });
    flushMicrotasks();
    const priceRequest = http.expectOne((req) =>
      req.url.endsWith('/product-prices'),
    );
    expect(priceRequest.request.body.product_variant_id).toBe(12);
    expect(priceRequest.request.body.uom_id).toBe(4);
    priceRequest.flush({ data: { id: 13 } });
    flushMicrotasks();
    const stockRequest = http.expectOne((req) =>
      req.url.endsWith('/inventory-stock'),
    );
    expect(stockRequest.request.body.product_variant_id).toBe(12);
    expect(stockRequest.request.body.quantity_available).toBe('10');
    stockRequest.flush({ data: { id: 14 } });
    flushMicrotasks();
    expect(success).toBeTrue();
    expect(item.status).toBe('complete');
  }));

  it('preserves the product ID after a price failure and does not post stock or retry', fakeAsync(() => {
    const item = validateImport([product(), price(), stock()], references(), 9)
      .products[0];
    void service.importProduct(item);
    http
      .expectOne((req) => req.url.endsWith('/pos/products'))
      .flush({ data: { id: 11 } });
    flushMicrotasks();
    http
      .expectOne((req) => req.url.endsWith('/product-prices'))
      .flush(
        { message: 'Rejected price' },
        { status: 400, statusText: 'Bad Request' },
      );
    flushMicrotasks();
    expect(item.productId).toBe(11);
    expect(item.status).toBe('partial');
    expect(item.stage).toContain('Price');
    expect(item.message).toContain('Rejected price');
    http.expectNone((req) => req.url.endsWith('/inventory-stock'));
    http.expectNone((req) => req.url.endsWith('/pos/products'));
  }));

  it('treats a lost create response as uncertain instead of retrying', fakeAsync(() => {
    const item = validateImport([product(), price()], references(), 9)
      .products[0];
    void service.importProduct(item);
    http
      .expectOne((req) => req.url.endsWith('/pos/products'))
      .error(new ProgressEvent('error'));
    flushMicrotasks();
    expect(item.status).toBe('partial');
    expect(item.message).toContain('Check existing records');
    http.expectNone((req) => req.url.endsWith('/product-prices'));
  }));

  it('reads every catalog page even if the server caps the requested page size', fakeAsync(() => {
    let catalog: any[] = [];
    void service.loadCatalog(9).then((value) => (catalog = value));
    http
      .expectOne((req) => req.params.get('offset') === '0')
      .flush({ data: [{ id: 1, sku: 'ONE' }], total: 2 });
    flushMicrotasks();
    http
      .expectOne((req) => req.params.get('offset') === '1')
      .flush({ data: [{ id: 2, sku: 'TWO' }], total: 2 });
    flushMicrotasks();
    expect(catalog.map((item) => item.sku)).toEqual(['ONE', 'TWO']);
  }));
});
