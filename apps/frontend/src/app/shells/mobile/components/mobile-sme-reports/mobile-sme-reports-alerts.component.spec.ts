import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { of, throwError } from 'rxjs';
import { signal } from '@angular/core';
import { MobileSmeReportsComponent } from './mobile-sme-reports.component';
import { MobileSmeAlertsComponent } from '../mobile-sme-alerts/mobile-sme-alerts.component';
import { BusinessReportsService } from '../../../../core/services/business-reports.service';
import { StockAlertsService } from '../../../../core/services/stock-alerts.service';
import { MobileSyncService } from '../../../../core/services/mobile-sync.service';
import { UiProfileService } from '../../../../core/services/ui-profile.service';

class SyncStub {
  pendingCount = signal(1);
  syncNow = jasmine.createSpy('syncNow').and.returnValue(Promise.resolve());
  refreshStatus = jasmine.createSpy('refreshStatus').and.returnValue(Promise.resolve());
}

class UiProfileStub {
  defaultCurrency = jasmine.createSpy('defaultCurrency').and.returnValue('SAR');
}

describe('MobileSmeReportsComponent', () => {
  let fixture: ComponentFixture<MobileSmeReportsComponent>;
  let component: MobileSmeReportsComponent;
  let reports: jasmine.SpyObj<BusinessReportsService>;

  const pl = (period: string) => ({
    data: {
      period,
      date_from: '2026-12-01',
      date_to: '2026-12-31',
      currency_code: 'SAR',
      layman_summary: {
        money_in_net_sales: 1200,
        product_cost_cogs: 700,
        operating_expenses: 100,
        net_profit: 400,
        net_margin_pct: 33.3,
        delta_pct: 12.5,
      },
    },
  });

  const margins = {
    data: {
      period: 'monthly',
      currency_code: 'SAR',
      items: [
        { product_id: 1, product_name: 'Milk', sku: 'MILK', barcode: '111', category_name: 'Dairy', units_sold: 30, net_revenue: 300, cogs_total: 180, gross_profit: 120, gross_margin_pct: 40, margin_tier: 'healthy' },
        { product_id: 2, product_name: 'Bread', sku: 'BRD', barcode: '222', category_name: 'Bakery', units_sold: 50, net_revenue: 250, cogs_total: 225, gross_profit: 25, gross_margin_pct: 10, margin_tier: 'low' },
      ],
      top_profit_products: [
        { product_id: 1, product_name: 'Milk', sku: 'MILK', barcode: '111', category_name: 'Dairy', units_sold: 30, net_revenue: 300, cogs_total: 180, gross_profit: 120, gross_margin_pct: 40, margin_tier: 'healthy' },
      ],
      low_margin_alerts: [
        { product_id: 2, product_name: 'Bread', sku: 'BRD', barcode: '222', category_name: 'Bakery', units_sold: 50, net_revenue: 250, cogs_total: 225, gross_profit: 25, gross_margin_pct: 10, margin_tier: 'low' },
      ],
    },
  };

  beforeEach(async () => {
    TestBed.resetTestingModule();
    reports = jasmine.createSpyObj<BusinessReportsService>('BusinessReportsService', ['getProfitLossSummary', 'getProductMargins']);
    reports.getProfitLossSummary.and.callFake((opts: any) => of(pl(opts?.period || 'weekly')) as any);
    reports.getProductMargins.and.returnValue(of(margins as any));

    await TestBed.configureTestingModule({
      imports: [MobileSmeReportsComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: BusinessReportsService, useValue: reports },
        { provide: MobileSyncService, useValue: new SyncStub() },
        { provide: UiProfileService, useValue: new UiProfileStub() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MobileSmeReportsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('renders Weekly/Monthly/Yearly P&L and product margin data from Cloud API', async () => {
    const text = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(text).toContain('This Week');
    expect(text).toContain('This Month');
    expect(text).toContain('This Year');
    expect(text).toContain('Money In (Sales)');
    expect(text).toContain('Your Net Profit');
    expect(text).toContain('Profit Margin');
    expect(text).toContain('Milk');

    // switch to monthly
    component.selectPeriod('monthly');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(reports.getProfitLossSummary).toHaveBeenCalledWith({ period: 'monthly' });
    expect(reports.getProductMargins).toHaveBeenCalledWith({ period: 'monthly' });

    // switch to yearly
    component.selectPeriod('yearly');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(reports.getProfitLossSummary).toHaveBeenCalledWith({ period: 'yearly' });
    const text2 = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(text2).toContain('vs last year');
  });

  it('shows offline/connect banner fallback and Retry/Sync First action when cloud unreachable', async () => {
    reports.getProfitLossSummary.and.returnValue(throwError(() => new Error('Network down')) as any);
    reports.getProductMargins.and.returnValue(throwError(() => new Error('Network down')) as any);

    component.isOnline = true;
    await component.load();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(text).toContain('Connect to the internet to load live Weekly, Monthly & Yearly Profit Reports');
    expect(text).toContain('Retry / Sync First');
    expect(component.profitLoss).toBeNull();
  });
});

describe('MobileSmeAlertsComponent (reports-alerts spec)', () => {
  let fixture: ComponentFixture<MobileSmeAlertsComponent>;
  let component: MobileSmeAlertsComponent;
  let alertsApi: jasmine.SpyObj<StockAlertsService>;
  let router: Router;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    alertsApi = jasmine.createSpyObj<StockAlertsService>('StockAlertsService', ['getStockAlerts', 'getInbox', 'markInboxRead']);
    alertsApi.getStockAlerts.and.returnValue(of({
      data: {
        out_of_stock_count: 1,
        low_stock_count: 1,
        items: [
          { product_id: 1, name: 'Milk', sku: 'MILK', barcode: '111', on_hand_qty: 0, reorder_level: 5, severity: 'out_of_stock', deficit_qty: 5 },
          { product_id: 2, name: 'Bread', sku: 'BRD', barcode: '222', on_hand_qty: 2, reorder_level: 6, severity: 'low_stock', deficit_qty: 4 },
        ],
      },
    } as any));
    alertsApi.getInbox.and.returnValue(of({
      data: { unread_count: 1, items: [{ id: 'n1', type: 'weekly_digest', title: 'Weekly sales digest', message: 'Profit up', is_read: false, created_at: '2026-12-01T00:00:00Z' }] },
    } as any));
    alertsApi.markInboxRead.and.returnValue(of({} as any));

    await TestBed.configureTestingModule({
      imports: [MobileSmeAlertsComponent, RouterTestingModule.withRoutes([])],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: StockAlertsService, useValue: alertsApi },
        { provide: MobileSyncService, useValue: new SyncStub() },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.returnValue(Promise.resolve(true));

    fixture = TestBed.createComponent(MobileSmeAlertsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('renders stock alert cards and navigates Restock via queryParams (no state redirect)', () => {
    const text = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(text).toContain('Out of Stock');
    expect(text).toContain('Running Low');
    expect(text).toContain('Milk');

    const milk = component.alertItems.find(i => i.name === 'Milk')!;
    component.restock(milk);

    expect(router.navigate).toHaveBeenCalledWith(['/mobile/sme/stock'], { queryParams: { barcode: '111' } });
    // ensure no NavigationExtras.state was used
    const args = (router.navigate as jasmine.Spy).calls.mostRecent().args;
    expect(args[1].state).toBeUndefined();
  });
});
