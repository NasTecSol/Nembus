import { HttpClient, provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AddProductService } from '../../../../../../core/services/add-product.service';
import { ToastyService } from '../../../../../../core/services/toasty.service';
import { environment } from '../../../../../../../environments/environment';
import { InventoryDetailComponent } from './inventory-detail.component';

describe('InventoryDetailComponent stock adjustment', () => {
  let component: InventoryDetailComponent;
  let http: HttpTestingController;
  let addProductService: AddProductService;
  let toasty: jasmine.SpyObj<ToastyService>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    addProductService = TestBed.inject(AddProductService);
    toasty = jasmine.createSpyObj<ToastyService>('ToastyService', [
      'success',
      'error',
    ]);

    addProductService.setField('has_variants', false);
    addProductService.setCreatedProduct({
      id: 5,
      inventory: [
        {
          id: 99,
          product_id: 5,
          product_variant_id: null,
          store_id: 7,
          storage_location_id: 8,
          quantity_on_hand: '10',
          quantity_available: '8',
          quantity_allocated: '2',
          quantity_on_order: '0',
          quantity_in_transit: '0',
          reorder_level: '3',
          reorder_quantity: '5',
          max_stock_level: '50',
        },
      ],
    });

    component = new InventoryDetailComponent(
      TestBed.inject(HttpClient),
      addProductService,
      toasty,
    );
    component.isEditMode = true;
    component.ngOnInit();

    http.expectOne(`${environment.baseUrl}/api/stores`).flush({
      data: [{ id: 7, name: 'Main store' }],
    });
    http
      .expectOne(`${environment.baseUrl}/api/stores/7/storage-locations`)
      .flush({ data: [{ id: 8, name: 'Shelf A' }] });
  });

  afterEach(() => {
    component.ngOnDestroy();
    http.verify();
  });

  it('sends on-hand and available deltas for the selected stock row', () => {
    const row = component.stockAdjustmentRows[0];
    row.countedOnHand = '13';

    component.applyStockAdjustment(row);

    const request = http.expectOne(
      `${environment.baseUrl}/api/inventory-stock/99/adjust`,
    );
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      quantity_on_hand_delta: '3',
      quantity_available_delta: '3',
    });
    request.flush({
      data: {
        id: 99,
        quantity_on_hand: '13.000',
        quantity_available: '11.000',
        quantity_allocated: '2.000',
      },
    });

    expect(row.quantityOnHand).toBe('13');
    expect(row.quantityAvailable).toBe('11');
    expect(row.countedOnHand).toBe('13');
    expect(row.isAdjusting).toBeFalse();
    expect(toasty.success).toHaveBeenCalled();
  });

  it('rejects a count below allocated stock without sending a request', () => {
    const row = component.stockAdjustmentRows[0];
    row.countedOnHand = '1';

    component.applyStockAdjustment(row);

    expect(row.errorMessage).toBe(
      'Counted on-hand cannot be less than allocated stock.',
    );
    http.expectNone(`${environment.baseUrl}/api/inventory-stock/99/adjust`);
  });

  it('filters edit stock rows by the selected variant', () => {
    component.hasVariants = true;
    component.productVariants = [
      {
        id: 12,
        variant_name: 'Large',
        variant_sku: 'L',
        is_active: true,
        variant_attributes: {},
        image_url: '',
      },
      {
        id: 13,
        variant_name: 'Small',
        variant_sku: 'S',
        is_active: true,
        variant_attributes: {},
        image_url: '',
      },
    ];
    const otherVariantRow = {
      ...component.stockAdjustmentRows[0],
      stockId: 100,
      variantId: 13,
      variantName: 'Small',
      sku: 'S',
    };
    component.stockAdjustmentRows.push(otherVariantRow);
    component.selectedEditVariantId = 13;

    expect(component.visibleStockAdjustmentRows).toEqual([otherVariantRow]);
  });

  it('shows every edit stock row when the product has no variants', () => {
    component.stockAdjustmentRows.push({
      ...component.stockAdjustmentRows[0],
      stockId: 100,
      storeId: 8,
    });

    expect(component.visibleStockAdjustmentRows).toEqual(
      component.stockAdjustmentRows,
    );
  });
});
