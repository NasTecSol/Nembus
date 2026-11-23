import { Component, HostListener, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import * as XLSX from 'xlsx';
import {
  prepareNamedTemplate,
  writeDropdownTemplate,
} from './product-import-template';
import {
  referenceId,
  referenceItems,
  referenceLabel,
} from './product-import-references';
import { AuthService } from '../../../../core/services/auth.service';
import {
  IMPORT_COLUMNS,
  ImportIssue,
  ImportProduct,
  ImportReferences,
  ImportRow,
  ProductImportService,
  readImportWorkbook,
  validateImport,
} from './product-import.service';

@Component({
  selector: 'app-product-import',
  imports: [CommonModule, FormsModule, RouterLink, TranslateModule],
  templateUrl: './product-import.component.html',
  styleUrl: './product-import.component.scss',
})
export class ProductImportComponent implements OnInit {
  submenuId = 42;
  submenuName = 'Product Import';
  submenuCode = 'product_import';
  organizationId = 0;
  references?: ImportReferences;
  rows: ImportRow[] = [];
  products: ImportProduct[] = [];
  selectedProduct?: ImportProduct;
  issues: ImportIssue[] = [];
  fileName = '';
  error = '';
  loading = false;
  reading = false;
  importing = false;
  started = false;
  confirmed = false;
  stopRequested = false;
  previewPage = 1;
  issuePage = 1;
  readonly pageSize = 20;
  readonly sheets = ['Products', 'Variants', 'Prices', 'Stock'];

  constructor(
    private readonly service: ProductImportService,
    private readonly auth: AuthService,
    private readonly translate: TranslateService,
  ) {}

  ngOnInit(): void {
    this.organizationId = this.auth.getOrganizationId();
    void this.loadReferences();
  }

  get busy(): boolean {
    return this.loading || this.reading || this.importing;
  }
  get completed(): number {
    return this.products.filter((product) => product.status === 'complete')
      .length;
  }
  get partial(): number {
    return this.products.filter(
      (product) => product.status === 'partial' || product.status === 'failed',
    ).length;
  }
  get processed(): number {
    return this.completed + this.partial;
  }
  get progress(): number {
    return this.products.length
      ? Math.round((this.processed / this.products.length) * 100)
      : 0;
  }
  get preview(): ImportProduct[] {
    return this.products.slice(
      (this.previewPage - 1) * this.pageSize,
      this.previewPage * this.pageSize,
    );
  }
  get visibleIssues(): ImportIssue[] {
    return this.issues.slice(
      (this.issuePage - 1) * this.pageSize,
      this.issuePage * this.pageSize,
    );
  }
  get previewPages(): number {
    return Math.ceil(this.products.length / this.pageSize);
  }
  get issuePages(): number {
    return Math.ceil(this.issues.length / this.pageSize);
  }
  get nonStockCount(): number {
    return this.products.filter(
      (product) => !product.payload['track_inventory'],
    ).length;
  }
  count(sheet: string): number {
    return this.rows.filter((row) => row.sheet === sheet).length;
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.importing) {
      event.preventDefault();
      event.returnValue = '';
    }
  }
  canLeave(): boolean {
    return !this.importing;
  }

  async loadReferences(): Promise<void> {
    if (this.busy || this.started) return;
    this.loading = true;
    this.error = '';
    this.references = undefined;
    try {
      if (!this.organizationId)
        throw new Error(this.translate.instant('PRODUCT_IMPORT.NO_ORG'));
      this.references = await this.service.loadReferences(this.organizationId);
      if (this.rows.length) this.validate();
    } catch (error: any) {
      this.error =
        error?.error?.message ||
        error?.message ||
        this.translate.instant('PRODUCT_IMPORT.LOAD_FAILED');
    } finally {
      this.loading = false;
    }
  }

  async selectFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy || this.started) return;
    this.clearPreview();
    this.reading = true;
    try {
      if (!/\.xlsx$/i.test(file.name))
        throw new Error(this.translate.instant('PRODUCT_IMPORT.XLSX_ONLY'));
      if (file.size > 5 * 1024 * 1024)
        throw new Error(this.translate.instant('PRODUCT_IMPORT.SIZE_LIMIT'));
      const workbook = XLSX.read(await file.arrayBuffer(), {
        type: 'array',
        cellFormula: true,
        sheetRows: 10002,
      });
      this.rows = readImportWorkbook(workbook, this.organizationId);
      this.fileName = file.name;
      this.validate();
    } catch (error: any) {
      this.error =
        error?.message || this.translate.instant('PRODUCT_IMPORT.READ_FAILED');
    } finally {
      this.reading = false;
    }
  }

  private validate(): void {
    if (!this.references) return;
    const result = validateImport(
      this.rows,
      this.references,
      this.organizationId,
    );
    this.products = result.products;
    this.selectedProduct = undefined;
    this.issues = result.issues;
    this.confirmed = false;
  }

  reset(): void {
    if (this.busy) return;
    this.clearPreview();
    void this.loadReferences();
  }
  private clearPreview(): void {
    this.selectedProduct = undefined;
    this.rows = [];
    this.products = [];
    this.issues = [];
    this.fileName = '';
    this.error = '';
    this.started = false;
    this.confirmed = false;
    this.stopRequested = false;
    this.previewPage = 1;
    this.issuePage = 1;
  }

  async startImport(): Promise<void> {
    if (
      this.busy ||
      this.started ||
      !this.confirmed ||
      !this.references ||
      !this.products.length ||
      this.issues.length
    )
      return;
    this.importing = true;
    this.error = '';
    try {
      this.references.catalog = await this.service.loadCatalog(
        this.organizationId,
      );
      this.validate();
      if (this.issues.length) return;
      this.started = true;
      for (const product of this.products) {
        if (this.stopRequested) break;
        const success = await this.service.importProduct(product);
        if (!success) {
          this.stopRequested = true;
          break;
        }
      }
    } catch (error: any) {
      this.error =
        error?.error?.message ||
        error?.message ||
        this.translate.instant('PRODUCT_IMPORT.LOAD_FAILED');
    } finally {
      this.importing = false;
    }
  }

  downloadTemplate(): void {
    const workbook = this.createTemplate();
    if (!workbook) return;
    const bytes = writeDropdownTemplate(workbook);
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(bytes).buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `product-import-template-org-${this.organizationId}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  referenceName(column: string, id: unknown): string {
    if (!this.references || id == null) return '—';
    const item = referenceItems(this.references, column).find(
      (item) => referenceId(item) === Number(id),
    );
    return item ? referenceLabel(this.references, column, item) : '—';
  }

  createTemplate(): XLSX.WorkBook | undefined {
    if (!this.references || this.busy) return;
    const refs = this.references;
    const workbook = XLSX.utils.book_new();
    const instructions = [
      ['Product import template — version 1', ''],
      ['Organization ID', String(this.organizationId)],
      [
        '1',
        'Fill Products; add Prices for each sellable product or variant. Variants and Stock are optional.',
      ],
      [
        '2',
        'Keep exact sheet names and headers. Do not remove columns. Blank optional cells use defaults.',
      ],
      [
        '3',
        'Use IDs from References. They belong to the organization above. Existing SKUs are rejected; no updates.',
      ],
      [
        '4',
        'Format SKU and barcode cells as Text BEFORE entering values to preserve leading zeros. No formulas.',
      ],
      [
        '5',
        'Booleans: TRUE/FALSE, YES/NO, 1/0. has_variants defaults FALSE. track_inventory, is_sellable and is_active default TRUE.',
      ],
      [
        '6',
        'is_purchasable and allow_decimal_quantity default FALSE. brand_id, description and barcode are optional.',
      ],
      [
        '7',
        'product_type: RAW_MATERIAL, FINISHED_GOODS, CONSUMABLE, SERVICE, NON_STOCK.',
      ],
      [
        '8',
        'Prices use the product base unit only. Blank min_quantity = 0; blank max_quantity = no maximum. Zero prices allowed.',
      ],
      [
        '9',
        'Stock is optional. quantity_available = quantity_on_hand; other quantities start at zero. Reorder settings default zero.',
      ],
      [
        '10',
        'track_inventory=FALSE creates catalog entries only. Configure recipes manually. No conversions, images, batches or serials are imported.',
      ],
      [
        '11',
        'Variant attributes_json: {"Color":"Red","Size":"M"}. Use nonempty text values. Link sheets using product_sku and variant_sku.',
      ],
      [
        '12',
        'barcode_type defaults CODE128; supported: CODE128, EAN13, EAN8, UPC. Numeric formats need valid check digits.',
      ],
      [
        '13',
        'Maximum 1,000 products; 10,000 rows per sheet; .xlsx only; 5 MB maximum.',
      ],
      [
        '14',
        'Review and confirm before import. Keep this tab open. Import stops on the first API failure. Earlier records may already be saved.',
      ],
      [
        '15',
        'Download results. Check partial records before retrying. No automatic retries. Examples sheet is never imported. Data sheets start empty.',
      ],
    ];
    const instructionSheet = XLSX.utils.aoa_to_sheet(instructions);
    instructionSheet['!cols'] = [{ wch: 28 }, { wch: 120 }];
    XLSX.utils.book_append_sheet(workbook, instructionSheet, 'Instructions');
    for (const [name, headers] of Object.entries(IMPORT_COLUMNS)) {
      const worksheet = XLSX.utils.aoa_to_sheet([headers]);
      worksheet['!cols'] = headers.map(() => ({ wch: 24 }));
      XLSX.utils.book_append_sheet(workbook, worksheet, name);
    }
    const referenceRows: any[][] = [
      ['reference_type', 'id', 'name', 'code', 'store_id'],
    ];
    for (const [type, list] of Object.entries({
      Category: refs.categories,
      Brand: refs.brands,
      UOM: refs.uoms,
      Tax: refs.taxes,
      PriceList: refs.priceLists,
      Store: refs.stores,
      StorageLocation: refs.locations,
    })) {
      for (const item of list)
        referenceRows.push([
          type,
          item['id'] ?? item['category_id'],
          item['name'] ?? item['category_name'],
          item['code'] ?? item['category_code'] ?? '',
          item['store_id'] ?? '',
        ]);
    }
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(referenceRows),
      'References',
    );
    const category =
      refs.categories[0]?.['category_id'] ?? refs.categories[0]?.['id'] ?? '';
    const uom = refs.uoms[0]?.['id'] ?? '';
    const tax = refs.taxes[0]?.['id'] ?? '';
    const priceList = refs.priceLists[0]?.['id'] ?? '';
    const examples = [
      [
        'Sheet',
        'Example row — values follow the matching sheet headers, separated by |',
      ],
      [
        'Products',
        [
          'DEMO-COFFEE',
          'Coffee beans',
          'FINISHED_GOODS',
          category,
          '',
          uom,
          tax,
          '',
          '',
          'Example simple product',
          'FALSE',
          'TRUE',
          'TRUE',
          'TRUE',
          'FALSE',
          'TRUE',
        ].join(' | '),
      ],
      ['Prices', ['DEMO-COFFEE', '', priceList, '25', '1', ''].join(' | ')],
      [
        'Products',
        [
          'DEMO-TSHIRT',
          'T-shirt',
          'FINISHED_GOODS',
          category,
          '',
          uom,
          tax,
          '',
          '',
          'Example variant product',
          'TRUE',
          'TRUE',
          'TRUE',
          'TRUE',
          'FALSE',
          'TRUE',
        ].join(' | '),
      ],
      [
        'Variants',
        [
          'DEMO-TSHIRT',
          'DEMO-TSHIRT-RED-M',
          'T-shirt Red M',
          '{"Color":"Red","Size":"M"}',
          '',
          '',
        ].join(' | '),
      ],
      [
        'Prices',
        ['DEMO-TSHIRT', 'DEMO-TSHIRT-RED-M', priceList, '40', '1', ''].join(
          ' | ',
        ),
      ],
      [
        'Stock',
        [
          'DEMO-COFFEE',
          '',
          refs.locations[0]?.['store_id'] ?? '',
          refs.locations[0]?.['id'] ?? '',
          '10',
          '2',
          '5',
          '100',
        ].join(' | '),
      ],
    ];
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(examples),
      'Examples',
    );
    return prepareNamedTemplate(workbook, refs, IMPORT_COLUMNS);
  }

  downloadReport(): void {
    const workbook = XLSX.utils.book_new();
    const results = this.products.map((product) => ({
      sheet: 'Products',
      row: product.source.row,
      sku: product.payload['sku'],
      name: product.payload['name'],
      product_id: product.productId || '',
      status: product.status === 'ready' ? 'not_imported' : product.status,
      stage: product.stage,
      message: product.message,
    }));
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(results, {
        header: [
          'sheet',
          'row',
          'sku',
          'name',
          'product_id',
          'status',
          'stage',
          'message',
        ],
      }),
      'Results',
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(this.issues, {
        header: ['sheet', 'row', 'column', 'message'],
      }),
      'Validation errors',
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['Organization', this.organizationId],
        ['Source file', this.fileName],
        ['Exported at (UTC)', new Date().toISOString()],
        [
          'Important',
          'Partial means requests were attempted and records may exist. Check the catalog and reported stage before retrying. No automatic retries were made.',
        ],
      ]),
      'Import details',
    );
    XLSX.writeFile(workbook, 'product-import-results.xlsx');
  }
}
