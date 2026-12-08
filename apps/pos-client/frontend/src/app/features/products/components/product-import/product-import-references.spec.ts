import * as XLSX from 'xlsx';
import {
  IMPORT_COLUMNS,
  ImportReferences,
  ImportRow,
  readImportWorkbook,
  validateImport,
} from './product-import.service';
import {
  prepareNamedTemplate,
  writeDropdownTemplate,
} from './product-import-template';
import { referenceLabel } from './product-import-references';

describe('Named product import references and dropdowns', () => {
  const refs = (): ImportReferences => ({
    categories: [
      {
        category_id: 2,
        category_name: 'Coffee',
        parent_category_name: 'Food',
        category_code: 'COF',
      },
    ],
    brands: [{ id: 3, name: 'Acme', code: 'ACME' }],
    uoms: [{ id: 4, name: 'Piece', code: 'PCS' }],
    taxes: [{ id: 5, name: 'VAT 15%' }],
    priceLists: [{ id: 6, name: 'Retail' }],
    stores: [
      { id: 7, name: 'Main Branch' },
      { id: 9, name: 'Other Branch' },
    ],
    locations: [
      { id: 8, name: 'Shelf A', store_id: 7 },
      { id: 10, name: 'Shelf A', store_id: 9 },
    ],
    catalog: [],
  });
  const rows = (): ImportRow[] => [
    {
      sheet: 'Products',
      row: 2,
      values: {
        sku: 'COFFEE',
        name: 'Coffee',
        product_type: 'FINISHED_GOODS',
        category: 'Food → Coffee (COF)',
        brand: 'Acme (ACME)',
        base_unit: 'Piece (PCS)',
        tax_category: 'VAT 15%',
      },
    },
    {
      sheet: 'Prices',
      row: 2,
      values: {
        product_sku: 'COFFEE',
        variant_sku: '',
        price_list: 'Retail',
        price: '25',
        min_quantity: '',
        max_quantity: '',
      },
    },
    {
      sheet: 'Stock',
      row: 2,
      values: {
        product_sku: 'COFFEE',
        variant_sku: '',
        store: 'Main Branch',
        storage_location: 'Main Branch → Shelf A',
        quantity_on_hand: '10',
      },
    },
  ];
  const workbook = () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.aoa_to_sheet([['Template'], ['Organization ID', '1']]),
      'Instructions',
    );
    for (const [name, headers] of Object.entries(IMPORT_COLUMNS))
      XLSX.utils.book_append_sheet(
        book,
        XLSX.utils.aoa_to_sheet([headers]),
        name,
      );
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.aoa_to_sheet([['type']]),
      'References',
    );
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.aoa_to_sheet([
        ['Sheet', 'Example'],
        [
          'Products',
          'COFFEE | Coffee | FINISHED_GOODS | 2 | 3 | 4 | 5 |  |  |  | FALSE | TRUE | TRUE | TRUE | FALSE | TRUE',
        ],
      ]),
      'Examples',
    );
    return prepareNamedTemplate(book, refs(), IMPORT_COLUMNS);
  };

  it('resolves full display names to the existing numeric API payloads', () => {
    const result = validateImport(rows(), refs(), 1);
    expect(result.issues).toEqual([]);
    expect(result.products[0].payload['category_id']).toBe(2);
    expect(result.products[0].payload['brand_id']).toBe(3);
    expect(result.products[0].payload['base_uom_id']).toBe(4);
    expect(result.products[0].payload['tax_category_id']).toBe(5);
    expect(result.products[0].prices[0]['price_list_id']).toBe(6);
    expect(result.products[0].stock[0]['store_id']).toBe(7);
    expect(result.products[0].stock[0]['storage_location_id']).toBe(8);
    expect(result.products[0].payload['category']).toBeUndefined();
  });

  it('accepts pasted names and codes case insensitively and an empty optional brand', () => {
    const input = rows();
    input[0].values['category'] = ' cof ';
    input[0].values['base_unit'] = 'pcs';
    input[0].values['brand'] = '';
    input[2].values['storage_location'] = 'Shelf A';
    const result = validateImport(input, refs(), 1);
    expect(result.issues).toEqual([]);
    expect(result.products[0].payload['brand_id']).toBeNull();
    expect(result.products[0].stock[0]['storage_location_id']).toBe(8);
  });

  it('flags duplicate names and allows a distinguishing path/code', () => {
    const references = refs();
    references.categories.push({
      category_id: 11,
      category_name: 'Coffee',
      parent_category_name: 'Drinks',
      category_code: 'DRINK',
    });
    const input = rows();
    input[0].values['category'] = 'Coffee';
    expect(
      validateImport(input, references, 1).issues.some(
        (issue) =>
          issue.column === 'category' &&
          issue.message.includes('more than one'),
      ),
    ).toBeTrue();
    input[0].values['category'] = 'Drinks → Coffee (DRINK)';
    expect(
      validateImport(input, references, 1).products[0].payload['category_id'],
    ).toBe(11);
  });

  it('rejects unknown names and storage locations from another store', () => {
    const input = rows();
    input[0].values['brand'] = 'Unknown brand';
    input[2].values['storage_location'] = 'Other Branch → Shelf A';
    const issues = validateImport(input, refs(), 1).issues;
    expect(issues.map((issue) => issue.column)).toContain('brand');
    expect(issues.map((issue) => issue.column)).toContain('storage_location');
  });

  it('exports real list validation and hidden named ranges, and reads named headers back', () => {
    const book = workbook();
    const input = rows();
    for (const row of input) {
      const headers = XLSX.utils.sheet_to_json<string[]>(
        book.Sheets[row.sheet],
        { header: 1 },
      )[0];
      XLSX.utils.sheet_add_aoa(
        book.Sheets[row.sheet],
        [headers.map((header) => row.values[header] || '')],
        { origin: 'A2' },
      );
    }
    const bytes = writeDropdownTemplate(book);
    const archive = XLSX.CFB.read(bytes, { type: 'array' });
    const xml = new TextDecoder().decode(
      new Uint8Array(
        XLSX.CFB.find(archive, '/xl/worksheets/sheet2.xml').content,
      ),
    );
    const document = new DOMParser().parseFromString(xml, 'application/xml');
    expect(document.querySelector('parsererror')).toBeNull();
    expect(document.getElementsByTagName('dataValidation').length).toBe(5);
    expect(xml).toContain('sqref="C2:C10001"');
    expect(xml).toContain('<formula1>_Import_product_type</formula1>');
    expect(xml).toContain('sqref="D2:D10001"');
    expect(xml).toContain('<formula1>_Import_category</formula1>');
    expect(xml.indexOf('<dataValidations')).toBeLessThan(
      xml.indexOf('<ignoredErrors'),
    );
    const reloaded = XLSX.read(bytes, { type: 'array' });
    expect(
      reloaded.Workbook?.Names?.some(
        (name) => name.Name === '_Import_category',
      ),
    ).toBeTrue();
    const parsed = readImportWorkbook(reloaded, 1);
    expect(validateImport(parsed, refs(), 1).issues).toEqual([]);
    expect(
      referenceLabel(refs(), 'storage_location_id', refs().locations[0]),
    ).toBe('Main Branch → Shelf A');
  });

  it('rejects conflicting name and ID headers instead of silently choosing one', () => {
    const book = workbook();
    const headers = XLSX.utils
      .sheet_to_json<string[]>(book.Sheets['Products'], { header: 1 })[0]
      .slice(0, 16);
    book.Sheets['Products'] = XLSX.utils.aoa_to_sheet([headers]);
    XLSX.utils.sheet_add_aoa(book.Sheets['Products'], [['category_id']], {
      origin: 'Q1',
    });
    expect(() => readImportWorkbook(book)).toThrowError(/column headers/);
  });
});
