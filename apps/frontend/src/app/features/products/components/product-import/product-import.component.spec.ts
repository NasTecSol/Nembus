import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import * as XLSX from 'xlsx';
import { writeDropdownTemplate } from './product-import-template';
import { ProductImportComponent } from './product-import.component';
import {
  ImportReferences,
  ImportRow,
  ProductImportService,
  readImportWorkbook,
} from './product-import.service';
import { AuthService } from '../../../../core/services/auth.service';

describe('Product import screen', () => {
  let component: ProductImportComponent;
  let service: jasmine.SpyObj<ProductImportService>;
  const refs: ImportReferences = {
    categories: [{ category_id: 2, category_name: 'Coffee' }],
    brands: [],
    uoms: [{ id: 4, name: 'Piece', code: 'PCS' }],
    taxes: [{ id: 5, name: 'VAT 15%' }],
    priceLists: [{ id: 6, name: 'Retail' }],
    stores: [],
    locations: [],
    catalog: [],
  };
  const rows = (): ImportRow[] => [
    {
      sheet: 'Products',
      row: 2,
      values: {
        sku: 'ONE',
        name: 'One',
        category_id: '2',
        base_uom_id: '4',
        tax_category_id: '5',
        product_type: 'FINISHED_GOODS',
        is_sellable: 'FALSE',
      },
    },
    {
      sheet: 'Products',
      row: 3,
      values: {
        sku: 'TWO',
        name: 'Two',
        category_id: '2',
        base_uom_id: '4',
        tax_category_id: '5',
        product_type: 'FINISHED_GOODS',
        is_sellable: 'FALSE',
      },
    },
  ];
  beforeEach(() => {
    service = jasmine.createSpyObj('ProductImportService', [
      'loadReferences',
      'loadCatalog',
      'importProduct',
    ]);
    service.loadReferences.and.resolveTo({ ...refs });
    service.loadCatalog.and.resolveTo([]);
    TestBed.configureTestingModule({
      imports: [ProductImportComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: ProductImportService, useValue: service },
        { provide: AuthService, useValue: { getOrganizationId: () => 9 } },
      ],
    });
    component = new ProductImportComponent(
      service,
      TestBed.inject(AuthService),
      TestBed.inject(TranslateService),
    );
    component.organizationId = 9;
    component.references = { ...refs };
  });

  it('renders the upload and template controls', async () => {
    const fixture = TestBed.createComponent(ProductImportComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('input[type=file]').disabled,
    ).toBeFalse();
    expect(
      fixture.nativeElement.querySelectorAll('.setup-grid article').length,
    ).toBe(2);
  });

  it('generates a readable Excel template with all data sheets empty and organization metadata', () => {
    const workbook = component.createTemplate()!;
    const reloaded = XLSX.read(writeDropdownTemplate(workbook), {
      type: 'array',
    });
    expect(reloaded.SheetNames).toEqual([
      'Instructions',
      'Products',
      'Variants',
      'Prices',
      'Stock',
      'References',
      'Examples',
      '_ImportLists',
    ]);
    expect(reloaded.Sheets['Instructions']['B2'].v).toBe('9');
    expect(reloaded.Sheets['Products']['D1'].v).toBe('category');
    expect(reloaded.Sheets['Products']['F1'].v).toBe('base_unit');
    expect(
      reloaded.Workbook?.Sheets?.find((sheet) => sheet.name === '_ImportLists')
        ?.Hidden,
    ).toBe(1);
    expect(component.referenceName('base_uom_id', 4)).toBe('Piece (PCS)');
    expect(XLSX.utils.sheet_to_json(reloaded.Sheets['Products'])).toEqual([]);
    expect(reloaded.SheetNames).not.toContain('Source Products');
    expect(
      reloaded.Workbook?.Names?.some((name) =>
        name.Name.startsWith('_Import_source_'),
      ),
    ).toBeFalse();
    expect(() => readImportWorkbook(reloaded, 9)).toThrowError(/no data rows/);
    expect(() => readImportWorkbook(reloaded, 10)).toThrowError(
      /another organization/,
    );
  });

  it('rechecks existing SKUs before writing and rejects new conflicts', async () => {
    component.rows = rows();
    component.products = [{} as any];
    component.confirmed = true;
    service.loadCatalog.and.resolveTo([{ sku: 'ONE' }]);
    await component.startImport();
    expect(
      component.issues.some((issue) =>
        issue.message.includes('already exists'),
      ),
    ).toBeTrue();
    expect(service.importProduct).not.toHaveBeenCalled();
    expect(component.started).toBeFalse();
  });

  it('stops the queue after a partial product and blocks a second import click', async () => {
    component.rows = rows();
    component.products = [{} as any];
    component.confirmed = true;
    service.importProduct.and.callFake(async (product) => {
      product.status = 'partial';
      return false;
    });
    await component.startImport();
    expect(service.importProduct).toHaveBeenCalledTimes(1);
    expect(component.products[1].status).toBe('ready');
    await component.startImport();
    expect(service.importProduct).toHaveBeenCalledTimes(1);
  });

  it('finishes the current product before honoring Stop', async () => {
    component.rows = rows();
    component.products = [{} as any];
    component.confirmed = true;
    service.importProduct.and.callFake(async (product) => {
      component.stopRequested = true;
      product.status = 'complete';
      return true;
    });
    await component.startImport();
    expect(service.importProduct).toHaveBeenCalledTimes(1);
    expect(component.products[0].status).toBe('complete');
    expect(component.products[1].status).toBe('ready');
    expect(component.importing).toBeFalse();
  });

  it('blocks navigation while writes are running', () => {
    component.importing = true;
    expect(component.canLeave()).toBeFalse();
    component.importing = false;
    expect(component.canLeave()).toBeTrue();
  });
});
