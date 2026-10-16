import * as XLSX from 'xlsx';

export const LINKED_PRODUCT_SHEETS = ['Variants', 'Prices', 'Stock'];

export function linkedProductNameFormula(
  row: number,
  skuColumn = 0,
  productSkuColumn = 0,
  productNameColumn = 1,
): string {
  const sku = `$${XLSX.utils.encode_col(skuColumn)}${row}`;
  const lookup = `SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(${sku},"~","~~"),"*","~*"),"?","~?")`;
  const skuRange = `'Products'!$${XLSX.utils.encode_col(productSkuColumn)}$2:$${XLSX.utils.encode_col(productSkuColumn)}$10001`;
  const nameRange = `'Products'!$${XLSX.utils.encode_col(productNameColumn)}$2:$${XLSX.utils.encode_col(productNameColumn)}$10001`;
  return `IF(${sku}="","",IFERROR(IF(COUNTIF(${skuRange},${lookup})=1,INDEX(${nameRange},MATCH(${lookup},${skuRange},0)),""),""))`;
}

export function addLinkedProductNames(workbook: XLSX.WorkBook): XLSX.WorkBook {
  workbook.Sheets['Instructions']['B6'] = {
    t: 's',
    v: 'Format SKU and barcode cells as Text before entering values. Keep the built-in product_name formulas in Variants, Prices and Stock; enter other fields as values.',
  };
  for (const name of LINKED_PRODUCT_SHEETS) {
    const headers = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets[name], {
      header: 1,
    })[0];
    const skuColumn = headers.indexOf('product_sku');
    const nameColumn = skuColumn + 1;
    headers.splice(nameColumn, 0, 'product_name');
    const sheet = XLSX.utils.aoa_to_sheet([headers]);
    sheet['!cols'] = headers.map((header) => ({
      wch: header === 'product_name' ? 38 : 26,
    }));
    sheet[XLSX.utils.encode_cell({ r: 0, c: nameColumn })].c = [
      {
        a: 'Import guide',
        t: 'Automatically displays the product name from Products using product_sku. Display only; fill the remaining columns yourself. Unknown or duplicate SKUs must be corrected before import.',
      },
    ];
    for (let row = 2; row <= 10001; row++)
      sheet[XLSX.utils.encode_cell({ r: row - 1, c: nameColumn })] = {
        t: 's',
        v: '',
        f: linkedProductNameFormula(row, skuColumn),
      };
    sheet['!ref'] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: 10000, c: headers.length - 1 },
    });
    workbook.Sheets[name] = sheet;
  }
  workbook.Workbook!.Names!.push({
    Name: '_Import_product_sku',
    Ref: "'Products'!$A$2:$A$10001",
  });
  XLSX.utils.sheet_add_aoa(
    workbook.Sheets['Instructions'],
    [
      [
        'PRODUCT NAMES',
        'In Variants, Prices and Stock, enter/select product_sku in column A. Column B (product_name) fills from Products automatically. It is display-only; complete the remaining fields yourself. Use the final SKU from Products, including any override.',
      ],
    ],
    { origin: -1 },
  );
  const examples = XLSX.utils.sheet_to_json<string[]>(
    workbook.Sheets['Examples'],
    { header: 1, defval: '' },
  );
  const names = new Map(
    examples
      .filter((row) => row[0] === 'Products')
      .map((row) => {
        const values = String(row[1]).split(' | ');
        return [values[0], values[1]];
      }),
  );
  for (const row of examples)
    if (LINKED_PRODUCT_SHEETS.includes(row[0])) {
      const values = String(row[1]).split(' | ');
      values.splice(1, 0, names.get(values[0]) || '');
      row[1] = values.join(' | ');
    }
  workbook.Sheets['Examples'] = XLSX.utils.aoa_to_sheet(examples);
  return workbook;
}
