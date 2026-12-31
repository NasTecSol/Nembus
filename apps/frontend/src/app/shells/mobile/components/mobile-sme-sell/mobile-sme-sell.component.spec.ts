import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { MobileSmeSellComponent } from './mobile-sme-sell.component';
import { ProductService } from '../../../../core/services/product.service';
import { MobileSyncService } from '../../../../core/services/mobile-sync.service';
import { UiProfileService } from '../../../../core/services/ui-profile.service';
import { ReceiptPrinterService } from '../../../../core/services/receipt-printer.service';

class ProductServiceStub {
  getProducts = jasmine.createSpy('getProducts').and.returnValue(Promise.resolve([
    { id: 1, name: 'Milk 1L', barcode: '111', sku: 'MILK1', price: 10, retail_price: 10, taxRate: 15, category: 'Dairy' },
    { id: 2, name: 'Bread', barcode: '222', sku: 'BRD', price: 5, retail_price: 5, taxRate: 15, category: 'Bakery' },
  ]));
  getFullProductByBarcode = jasmine.createSpy('getFullProductByBarcode').and.returnValue(Promise.resolve(null));
  getStoreId = jasmine.createSpy('getStoreId').and.returnValue(1);
}

class SyncStub {
  pendingCount = signal(2);
  syncNow = jasmine.createSpy('syncNow').and.returnValue(Promise.resolve());
  refreshStatus = jasmine.createSpy('refreshStatus').and.returnValue(Promise.resolve());
}

class UiProfileStub {
  defaultCurrency = signal('SAR');
  defaultLocale = signal('ar-SA');
  uiConfig = signal({ feature_flags: { zatca: false, fbr: false } } as any);
  profileCode = signal('sme_grocery');
}

class ReceiptPrinterStub {
  printReceipt = jasmine.createSpy('printReceipt').and.returnValue(Promise.resolve({ printed: false, method: 'fallback' as const }));
}

describe('MobileSmeSellComponent', () => {
  let fixture: ComponentFixture<MobileSmeSellComponent>;
  let component: MobileSmeSellComponent;
  let products: ProductServiceStub;
  let httpMock: HttpTestingController;
  let ui: UiProfileStub;

  async function setup() {
    TestBed.resetTestingModule();
    products = new ProductServiceStub();
    ui = new UiProfileStub();
    await TestBed.configureTestingModule({
      imports: [MobileSmeSellComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ProductService, useValue: products },
        { provide: MobileSyncService, useValue: new SyncStub() },
        { provide: UiProfileService, useValue: ui },
        { provide: ReceiptPrinterService, useValue: new ReceiptPrinterStub() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MobileSmeSellComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => {
    httpMock.verify();
  });

  it('barcode scan/find adds matched product to cart', async () => {
    await setup();
    products.getFullProductByBarcode.and.returnValue(Promise.resolve({ id: 1, name: 'Milk 1L', barcode: '111', price: 10, retail_price: 10, taxRate: 15 } as any));

    component.scanValue = '111';
    await component.lookupScan();
    fixture.detectChanges();

    expect(component.cart().length).toBe(1);
    expect(component.cart()[0].name).toBe('Milk 1L');
    expect(component.total()).toBe(10);
    const text = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(text).toContain('Milk 1L');
  });

  it('unknown barcode opens quick-add sheet and saving adds item to basket', async () => {
    await setup();
    products.getFullProductByBarcode.and.returnValue(Promise.resolve(null));
    // no local match either
    component.scanValue = '99999';
    await component.lookupScan();
    fixture.detectChanges();

    expect(component.showQuickAdd()).toBeTrue();
    expect(component.quickBarcode).toBe('99999');

    component.quickName = 'New Item';
    component.quickSell = 12.5;
    component.quickCost = 7;

    const savePromise = component.saveQuickAdd();
    // component posts to /api/v1/products best-effort
    const req = httpMock.expectOne(r => r.url.includes('/api/v1/products'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body.name).toBe('New Item');
    expect(req.request.body.barcode).toBe('99999');
    req.flush({ data: { id: 99, name: 'New Item', barcode: '99999', price: 12.5, retail_price: 12.5 } });
    await savePromise;
    fixture.detectChanges();

    expect(component.showQuickAdd()).toBeFalse();
    expect(component.cart().some(l => l.name === 'New Item')).toBeTrue();
    expect(component.cart().find(l => l.name === 'New Item')?.unitPrice).toBe(12.5);
  });

  it('renders SA (SAR) locale with 15% tax label and hides ZATCA/FBR badges when integrations are disabled', async () => {
    await setup();
    // SA defaults from stub: SAR, ar-SA, no zatca/fbr flags
    component.addProduct({ id: 1, name: 'Milk 1L', barcode: '111', price: 115, retail_price: 115, taxRate: 15 } as any);
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(text).toContain('SAR');
    expect(text).toContain('Includes Tax (15%)');
    expect(text).not.toContain('ZATCA');
    expect(text).not.toContain('FBR');
    // RTL is applied by shell; sell shows currency/locale-driven values (SA path)
    expect(component.currency()).toBe('SAR');
    expect(component.defaultTaxRate()).toBe(15);
  });

  it('renders PK (PKR) locale/payment labels and no ZATCA/FBR leak when disabled', async () => {
    await setup();
    ui.defaultCurrency.set('PKR');
    ui.defaultLocale.set('en-PK');
    ui.uiConfig.set({ feature_flags: { zatca: false, fbr: false } } as any);
    fixture.detectChanges();

    const pms = component.paymentMethods().map(p => p.label);
    expect(pms).toContain('Cash');
    expect(pms).toContain('JazzCash / Easypaisa');
    expect(component.currency()).toBe('PKR');
    // no Saudi-only fiscal badge
    component.lastReceipt.set('dummy');
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(text).toContain('PKR');
    expect(text).not.toContain('ZATCA');
    expect(text).not.toContain('FBR');
  });
});
