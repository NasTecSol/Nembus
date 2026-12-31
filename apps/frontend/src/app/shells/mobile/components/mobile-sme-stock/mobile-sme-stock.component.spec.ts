import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { signal } from '@angular/core';
import { MobileSmeStockComponent } from './mobile-sme-stock.component';
import { ProductService } from '../../../../core/services/product.service';
import { StockAlertsService } from '../../../../core/services/stock-alerts.service';
import { MobileSyncService } from '../../../../core/services/mobile-sync.service';
import { UiProfileService } from '../../../../core/services/ui-profile.service';

class ProductServiceStub {
  getProducts = jasmine.createSpy('getProducts').and.returnValue(Promise.resolve([
    { id: 10, name: 'Rice Bag', barcode: 'ABC123', sku: 'RICE', price: 25, retail_price: 25, stockQuantity: 4 },
  ]));
  getFullProductByBarcode = jasmine.createSpy('getFullProductByBarcode').and.returnValue(Promise.resolve(
    { id: 10, name: 'Rice Bag', barcode: 'ABC123', sku: 'RICE', price: 25, retail_price: 25, stockQuantity: 4 }
  ));
  getStoreId = jasmine.createSpy('getStoreId').and.returnValue(7);
}

class StockAlertsStub {
  getStockAlerts = jasmine.createSpy('getStockAlerts').and.returnValue(of({ data: { items: [
    { product_id: 10, reorder_level: 5, cost_price: 15, selling_price: 25, on_hand_qty: 4 }
  ] } }));
  updateThresholds = jasmine.createSpy('updateThresholds').and.returnValue(of({ ok: true }));
}

class SyncStub {
  pendingCount = signal(0);
  refreshStatus = jasmine.createSpy('refreshStatus').and.returnValue(Promise.resolve());
  syncNow = jasmine.createSpy('syncNow').and.returnValue(Promise.resolve());
}

class UiProfileStub {
  defaultCurrency = jasmine.createSpy('defaultCurrency').and.returnValue('SAR');
}

describe('MobileSmeStockComponent', () => {
  let fixture: ComponentFixture<MobileSmeStockComponent>;
  let component: MobileSmeStockComponent;
  let httpMock: HttpTestingController;
  let products: ProductServiceStub;
  let stockAlerts: StockAlertsStub;
  let sync: SyncStub;
  let queryParamMap$: BehaviorSubject<any>;

  async function setup(initialBarcode: string | null = null) {
    TestBed.resetTestingModule();
    products = new ProductServiceStub();
    stockAlerts = new StockAlertsStub();
    sync = new SyncStub();
    queryParamMap$ = new BehaviorSubject(convertToParamMap(initialBarcode ? { barcode: initialBarcode } : {}));

    await TestBed.configureTestingModule({
      imports: [MobileSmeStockComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$.asObservable() } },
        { provide: ProductService, useValue: products },
        { provide: StockAlertsService, useValue: stockAlerts },
        { provide: MobileSyncService, useValue: sync },
        { provide: UiProfileService, useValue: new UiProfileStub() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MobileSmeStockComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => {
    httpMock.verify();
  });

  it('barcode lookup loads product and shows stock/margin card with reorder level', async () => {
    await setup();
    component.scanInput = 'ABC123';
    await component.lookup();
    fixture.detectChanges();

    expect(products.getFullProductByBarcode).toHaveBeenCalledWith('ABC123');
    expect(component.selected?.name).toBe('Rice Bag');
    expect(component.onHand(component.selected!)).toBe(4);
    expect(component.reorderLevel).toBe(5);
    expect(stockAlerts.getStockAlerts).toHaveBeenCalled();

    const text = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(text).toContain('Rice Bag');
    expect(text).toContain('Profit margin');
    expect(text).toContain('Running low');
  });

  it('quick restock posts stock movement and closes sheet on success', async () => {
    await setup();
    component.scanInput = 'ABC123';
    await component.lookup();
    fixture.detectChanges();

    component.openSheet('receive');
    component.receiveQty = 3;
    component.receiveCost = 18;
    const p = component.submitReceive();

    const req = httpMock.expectOne(r => r.url.includes('/api/stock-movements'));
    expect(req.request.method).toBe('POST');
    expect(Number(req.request.body.quantity)).toBe(3);
    expect(req.request.body.movement_type).toBe('Receipt');
    expect(req.request.body.product_id).toBe(10);
    // store is carried in to_store_id/from_store_id in movement payload
    expect(Number(req.request.body.to_store_id || req.request.body.store_id || 0)).toBe(7);
    req.flush({ ok: true });
    await p;

    expect(component.sheet).toBe('none');
    expect(component.statusMessage).toContain('Added 3');
  });

  it('threshold update calls StockAlertsService.updateThresholds with product/store/reorder level', async () => {
    await setup();
    component.scanInput = 'ABC123';
    await component.lookup();
    fixture.detectChanges();

    component.openSheet('threshold');
    component.thresholdValue = 8;
    const p = component.submitThreshold();
    await p;

    expect(stockAlerts.updateThresholds).toHaveBeenCalled();
    const payload = stockAlerts.updateThresholds.calls.mostRecent().args[0] as any;
    expect(payload.product_id).toBe(10);
    expect(payload.store_id).toBe(7);
    expect(payload.reorder_level).toBe(8);
    expect(payload.min_stock_level).toBe(8);
    expect(component.reorderLevel).toBe(8);
  });
});
