import * as XLSX from 'xlsx';
import {
  IMPORT_COLUMNS,
  ImportReferences,
  readImportWorkbook,
  validateImport,
} from './product-import.service';
import {
  prepareNamedTemplate,
  writeDropdownTemplate,
} from './product-import-template';
import {
  LINKED_PRODUCT_SHEETS,
  linkedProductNameFormula,
} from './product-import-linked-names';

describe('Product name display columns', () => {
  const refs: ImportReferences = {
    categories: [{ id: 2, name: 'Coffee' }],
    brands: [],
    uoms: [{ id: 4, name: 'Piece', code: 'PCS' }],
    taxes: [{ id: 5, name: 'VAT' }],
    priceLists: [{ id: 6, name: 'Retail' }],
    stores: [{ id: 7, name: 'Main' }],
    locations: [{ id: 8, store_id: 7, name: 'Shelf A' }],
    catalog: [],
  };
  const fill = (
    book: XLSX.WorkBook,
    sheet: string,
    cell: string,
    value: string,
  ) =>
    XLSX.utils.sheet_add_aoa(book.Sheets[sheet], [[value]], { origin: cell });
  const create = () => {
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
    for (const name of ['References', 'Examples'])
      XLSX.utils.book_append_sheet(
        book,
        XLSX.utils.aoa_to_sheet([['Sheet', 'Example']]),
        name,
      );
    prepareNamedTemplate(book, refs, IMPORT_COLUMNS);
    XLSX.utils.sheet_add_aoa(
      book.Sheets['Products'],
      [
        [
          'COFFEE-001',
          'Coffee beans',
          'FINISHED_GOODS',
          'Coffee',
          '',
          'Piece (PCS)',
          'VAT',
          '',
          '',
          '',
          'FALSE',
          'FALSE',
          'FALSE',
        ],
      ],
      { origin: 'A2' },
    );
    return book;
  };

  it('keeps names beside SKU in related sheets and imports only editable fields', () => {
    const book = create();
    for (const cell of ['K2', 'L2', 'M2']) fill(book, 'Products', cell, 'TRUE');
    fill(book, 'Variants', 'A2', 'COFFEE-001');
    fill(book, 'Variants', 'C2', 'COFFEE-RED');
    fill(book, 'Variants', 'D2', 'Coffee red');
    fill(book, 'Variants', 'E2', '{"Color":"Red"}');
    fill(book, 'Prices', 'A2', 'COFFEE-001');
    fill(book, 'Prices', 'C2', 'COFFEE-RED');
    fill(book, 'Prices', 'D2', 'Retail');
    fill(book, 'Prices', 'E2', '25');
    fill(book, 'Stock', 'A2', 'COFFEE-001');
    fill(book, 'Stock', 'C2', 'COFFEE-RED');
    fill(book, 'Stock', 'D2', 'Main');
    fill(book, 'Stock', 'E2', 'Main → Shelf A');
    fill(book, 'Stock', 'F2', '10');
    for (const name of LINKED_PRODUCT_SHEETS) {
      expect(book.Sheets[name]['B1'].v).toBe('product_name');
      expect(book.Sheets[name]['B2'].f).toBe(linkedProductNameFormula(2));
      book.Sheets[name]['B2'].v = 'STALE NAME';
    }
    fill(book, 'Products', 'B2', 'Updated coffee name');
    const rows = readImportWorkbook(book);
    expect(rows.length).toBe(4);
    expect(
      rows.every(
        (row) =>
          !Object.prototype.hasOwnProperty.call(row.values, 'product_name'),
      ),
    ).toBeTrue();
    const result = validateImport(rows, refs, 1);
    expect(result.issues).toEqual([]);
    expect(result.products[0].payload['name']).toBe('Updated coffee name');
    expect(result.products[0].prices[0]['price']).toBe(25);
    expect(result.products[0].stock[0]['quantity_on_hand']).toBe('10');
  });

  it('ignores name-only rows and rejects unknown product SKUs', () => {
    const book = create();
    book.Sheets['Prices']['B2'].v = 'Cached display name';
    expect(readImportWorkbook(book).length).toBe(1);
    fill(book, 'Prices', 'A2', 'UNKNOWN');
    expect(
      validateImport(readImportWorkbook(book), refs, 1).issues.some(
        (issue) => issue.column === 'product_sku',
      ),
    ).toBeTrue();
  });

  it('ignores rewritten display formulas after saving an Excel workbook', () => {
    const book = create();
    for (const sheet of LINKED_PRODUCT_SHEETS) {
      fill(book, sheet, 'A2', 'COFFEE-001');
      book.Sheets[sheet]['B2'].f = linkedProductNameFormula(2).replace(
        /'Products'!/g,
        'Products!',
      );
      book.Sheets[sheet]['B2'].v = 'Cached display name';
    }
    const reloaded = XLSX.read(
      XLSX.write(book, { type: 'array', bookType: 'xlsx' }),
      { type: 'array', cellFormula: true },
    );
    const rows = readImportWorkbook(reloaded);
    expect(rows.length).toBe(4);
    expect(rows.every((row) => !('product_name' in row.values))).toBeTrue();
  });

  it('rejects formulas in imported price fields and identifies the column', () => {
    const book = create();
    fill(book, 'Prices', 'A2', 'COFFEE-001');
    book.Sheets['Prices']['E2'] = { t: 'n', v: 25, f: '5*5' };
    expect(() => readImportWorkbook(book)).toThrowError(
      'Prices, row 2, column price: replace formulas with their values before uploading.',
    );
  });

  it('exports a workbook with manual Products, linked name formulas and no source workflow', () => {
    const bytes = writeDropdownTemplate(create());
    expect(bytes.byteLength).toBeLessThan(5 * 1024 * 1024);
    const book = XLSX.read(bytes, { type: 'array', cellFormula: true });
    expect(book.SheetNames).not.toContain('Source Products');
    expect(book.Sheets['Products']['A2'].f).toBeUndefined();
    expect(
      book.Workbook?.Names?.some((name) =>
        name.Name.startsWith('_Import_source_'),
      ),
    ).toBeFalse();
    expect(book.Sheets['Prices']['B2'].f).toBe(linkedProductNameFormula(2));
    expect(readImportWorkbook(book).length).toBe(1);
    const archive = XLSX.CFB.read(bytes, { type: 'array' });
    const xml = new TextDecoder().decode(
      new Uint8Array(XLSX.CFB.find(archive, '/xl/workbook.xml').content),
    );
    expect(xml).toContain('calcMode="auto"');
  });
});
