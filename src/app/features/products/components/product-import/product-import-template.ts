import * as XLSX from 'xlsx';
import { addLinkedProductNames } from './product-import-linked-names';
import type { ImportReferences } from './product-import.service';
import {
  REFERENCE_COLUMNS,
  referenceId,
  referenceItems,
  referenceLabel,
} from './product-import-references';

export function prepareNamedTemplate(
  workbook: XLSX.WorkBook,
  refs: ImportReferences,
  columns: Record<string, string[]>,
): XLSX.WorkBook {
  for (const [sheet, headers] of Object.entries(columns)) {
    const worksheet = XLSX.utils.aoa_to_sheet([
      headers.map((header) => REFERENCE_COLUMNS[header] || header),
    ]);
    worksheet['!cols'] = headers.map((header) => ({
      wch: REFERENCE_COLUMNS[header] ? 38 : 24,
    }));
    workbook.Sheets[sheet] = worksheet;
  }
  const listRows: string[][] = [Object.values(REFERENCE_COLUMNS)];
  const names: XLSX.DefinedName[] = [];
  const referenceRows: string[][] = [['reference_type', 'choose_this_value']];
  Object.entries(REFERENCE_COLUMNS).forEach(([column, name], index) => {
    const labels = [
      ...new Set(
        referenceItems(refs, column)
          .map((item) => referenceLabel(refs, column, item))
          .filter(Boolean),
      ),
    ].sort();
    labels.forEach((label, row) => {
      listRows[row + 1] ||= [];
      listRows[row + 1][index] = label;
      referenceRows.push([name, label]);
    });
    if (labels.length)
      names.push({
        Name: `_Import_${name}`,
        Ref: `'_ImportLists'!$${XLSX.utils.encode_col(index)}$2:$${XLSX.utils.encode_col(index)}$${labels.length + 1}`,
      });
  });
  const productTypes = [
    'RAW_MATERIAL',
    'FINISHED_GOODS',
    'CONSUMABLE',
    'SERVICE',
    'NON_STOCK',
  ];
  const typeColumn = listRows[0].length;
  listRows[0].push('product_type');
  productTypes.forEach((type, row) => {
    listRows[row + 1] ||= [];
    listRows[row + 1][typeColumn] = type;
    referenceRows.push(['product_type', type]);
  });
  const typeLetter = XLSX.utils.encode_col(typeColumn);
  names.push({
    Name: '_Import_product_type',
    Ref: `'_ImportLists'!$${typeLetter}$2:$${typeLetter}$${productTypes.length + 1}`,
  });
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet(listRows),
    '_ImportLists',
  );
  workbook.Workbook ||= {};
  workbook.Workbook.Names = names;
  workbook.Workbook.Sheets = workbook.SheetNames.map((name) => ({
    name,
    Hidden: name === '_ImportLists' ? 1 : 0,
  }));
  workbook.Sheets['References'] = XLSX.utils.aoa_to_sheet(referenceRows);
  workbook.Sheets['References']['!cols'] = [{ wch: 24 }, { wch: 70 }];
  const instructions = workbook.Sheets['Instructions'];
  instructions['A1'] = {
    t: 's',
    v: 'Product import template — version 2 (choose names from dropdowns)',
  };
  instructions['B5'] = {
    t: 's',
    v: 'Select product_type from its dropdown. Select category, brand, base_unit, tax_category, price_list, store and storage_location by name from Excel dropdowns. The frontend resolves IDs automatically. References lists all choices.',
  };
  instructions['B8'] = {
    t: 's',
    v: 'is_purchasable and allow_decimal_quantity default FALSE. brand, description and barcode are optional.',
  };
  instructions['B11'] = {
    t: 's',
    v: 'Stock is optional. Choose a store and a storage_location belonging to it. Location choices include their store name. Available stock equals opening stock; other quantities start at zero.',
  };
  XLSX.utils.sheet_add_aoa(
    instructions,
    [
      [
        '16',
        'Select a data cell in a named reference column to see its dropdown (rows 2–10001). You may also paste exact names/codes. Ambiguous or unknown values are reported before saving.',
      ],
      [
        '17',
        'Existing templates with ID columns are still accepted. Do not combine a name column and its ID column.',
      ],
    ],
    { origin: -1 },
  );
  const examples = XLSX.utils.sheet_to_json<string[]>(
    workbook.Sheets['Examples'],
    { header: 1, defval: '' },
  );
  for (const row of examples.slice(1)) {
    const headers = columns[row[0]];
    if (!headers) continue;
    const values = String(row[1]).split(' | ');
    headers.forEach((column, index) => {
      if (!REFERENCE_COLUMNS[column] || !values[index]) return;
      const item = referenceItems(refs, column).find(
        (item) => referenceId(item) === Number(values[index]),
      );
      values[index] = item ? referenceLabel(refs, column, item) : '';
    });
    row[1] = values.join(' | ');
  }
  workbook.Sheets['Examples'] = XLSX.utils.aoa_to_sheet(examples);
  return addLinkedProductNames(workbook);
}

/** SheetJS CE preserves our sheet data but does not write Excel list validation.
 * Add the standard OOXML validation elements to the generated XLSX ZIP using
 * its bundled CFB ZIP utilities, avoiding another workbook dependency. */
export function writeDropdownTemplate(workbook: XLSX.WorkBook): Uint8Array {
  const bytes = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
  const archive = XLSX.CFB.read(new Uint8Array(bytes), { type: 'array' });
  const validNames = new Set(
    (workbook.Workbook?.Names || []).map((name) => name.Name),
  );
  for (const sheetName of ['Products', 'Variants', 'Prices', 'Stock']) {
    const index = workbook.SheetNames.indexOf(sheetName);
    const headers = XLSX.utils.sheet_to_json<string[]>(
      workbook.Sheets[sheetName],
      { header: 1 },
    )[0];
    const validations = headers.flatMap((header, col) => {
      const name = `_Import_${header}`;
      if (!validNames.has(name)) return [];
      const letter = XLSX.utils.encode_col(col);
      return [
        `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorStyle="stop" errorTitle="Choose an existing value" error="Choose a value from the dropdown or References sheet." sqref="${letter}2:${letter}10001"><formula1>${name}</formula1></dataValidation>`,
      ];
    });
    if (!validations.length) continue;
    const file = XLSX.CFB.find(archive, `/xl/worksheets/sheet${index + 1}.xml`);
    const xml = new TextDecoder().decode(new Uint8Array(file.content));
    const rules = `<dataValidations count="${validations.length}">${validations.join('')}</dataValidations>`;
    const updated = xml.replace(
      /(?=<(?:hyperlinks|printOptions|pageMargins|pageSetup|headerFooter|ignoredErrors|drawing|legacyDrawing|tableParts|extLst)\b|<\/worksheet>)/,
      rules,
    );
    file.content = new TextEncoder().encode(updated);
    file.size = file.content.length;
  }
  // Excel must calculate product-name lookups even when the user's
  // previous workbook used manual calculation.
  if (workbook.Sheets['Products']) {
    const file = XLSX.CFB.find(archive, '/xl/workbook.xml');
    const xml = new TextDecoder().decode(new Uint8Array(file.content));
    const calculation =
      '<calcPr calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1"/>';
    const updated = /<calcPr\b/.test(xml)
      ? xml.replace(/<calcPr\b[^>]*\/>/, calculation)
      : xml.replace('</workbook>', calculation + '</workbook>');
    file.content = new TextEncoder().encode(updated);
    file.size = file.content.length;
  }
  return new Uint8Array(
    XLSX.CFB.write(archive, {
      type: 'array',
      fileType: 'zip',
      compression: true,
    }),
  );
}
