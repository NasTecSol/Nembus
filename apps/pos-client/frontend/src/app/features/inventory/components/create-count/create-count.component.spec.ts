import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CreateCountComponent } from './create-count.component';
import { StockCountService } from '../../../../core/services/stock-count.service';

describe('CreateCount catalog integration', () => {
  let component: CreateCountComponent;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    component = new CreateCountComponent(
      { navigate: () => {} } as any, TestBed.inject(HttpClient), {} as any,
      { success: () => {}, info: () => {}, error: () => {} } as any,
      new StockCountService(TestBed.inject(HttpClient))
    );
    component.selectedStoreId = 5;
    component.currentOrgId = 7;
    component.storageLocations = [{ id: 9, name: 'Shelf', store_id: 5 }];
    component.uomOptions = [{ id: 2, name: 'PCS' }];
  });

  afterEach(() => {
    component.ngOnDestroy();
    http.verify();
  });

  it('loads actual product IDs and names from the store response', () => {
    component.fetchStoreProducts(5);
    http.expectOne(req => req.url.endsWith('/api/pos/stores/5/products')).flush({ data: { data: [
      { product_id: 11, product_name: 'Rice', quantity_on_hand: 6, sku: 'RICE' },
      { product_id: 12, package_n_price: [{ product_name: 'Flour', uom_id: 2 }] }
    ] } });
    expect(component.lines.map(line => line.product_name)).toEqual(['Rice', 'Flour']);
    expect(component.lines[0].product_id).toBe(11);
    expect(component.lines[0].system_quantity).toBe(6);
  });

  it('debounces search and adds the selected product using only the selected store stock', fakeAsync(() => {
    component.searchLineQuery = 'rice';
    component.onCatalogSearchInput();
    tick(150);
    http.expectNone(req => req.url.endsWith('/master-catalog/search'));
    component.searchLineQuery = 'flour';
    component.onCatalogSearchInput();
    tick(300);
    http.expectOne(req => req.url.endsWith('/master-catalog/search') &&
      req.params.get('q') === 'flour' && req.params.get('organization_id') === '7').flush({ data: [
      { id: 12, name: 'Flour', sku: 'FLOUR', inventory: [
        { store_id: 5, quantity_on_hand: 4 }, { store_id: 8, quantity_on_hand: 99 }
      ] }
    ] });
    component.selectCatalogProduct(component.catalogSearchResults[0]);
    expect(component.lines[0].product_id).toBe(12);
    expect(component.lines[0].system_quantity).toBe(4);
    expect(component.selectedAuditLine).toBe(component.lines[0]);
    expect(component.selectedCountLines).toEqual([component.lines[0]]);
    expect(component.searchLineQuery).toBe('');
  }));

  it('selects an existing audit line without duplicating it or resetting the count', fakeAsync(() => {
    component.searchLineQuery = 'rice';
    component.onCatalogSearchInput();
    tick(300);
    http.expectOne(req => req.url.endsWith('/master-catalog/search')).flush([{ id: 11, name: 'Rice', sku: 'R' }]);
    const product = component.catalogSearchResults[0];
    component.selectCatalogProduct(product);
    component.lines[0].counted_quantity = 8;
    component.selectCatalogProduct(product);
    expect(component.lines.length).toBe(1);
    expect(component.lines[0].counted_quantity).toBe(8);
  }));

  it('cancels pending search when the query is cleared', fakeAsync(() => {
    component.searchLineQuery = 'rice';
    component.onCatalogSearchInput();
    tick(300);
    const request = http.expectOne(req => req.url.endsWith('/master-catalog/search'));
    component.searchLineQuery = '';
    component.onCatalogSearchInput();
    expect(request.cancelled).toBeTrue();
    expect(component.catalogSearchResults).toEqual([]);
    expect(component.isSearchingCatalog).toBeFalse();
  }));

  it('reports API errors without displaying stale results', fakeAsync(() => {
    component.searchLineQuery = 'rice';
    component.onCatalogSearchInput();
    tick(300);
    http.expectOne(req => req.url.endsWith('/master-catalog/search')).flush({}, { status: 500, statusText: 'Error' });
    expect(component.catalogSearchError).toContain('Could not search');
    expect(component.isSearchingCatalog).toBeFalse();
    expect(component.catalogSearchResults).toEqual([]);
  }));

  it('removes the correct line when the audit table is filtered', () => {
    component.storeProducts = [{ id: 11, name: 'Rice' }, { id: 12, name: 'Flour' }];
    component.populateFromStoreCatalog(false);
    component.searchLineQuery = 'flour';
    component.removeLine(component.filteredLines[0]);
    expect(component.lines.map(line => line.product_id)).toEqual([11]);
  });

  it('starts the default 20 loaded rows unchecked and supports individual and all-row selection', () => {
    component.storeProducts = Array.from({ length: 25 }, (_, i) => ({ id: i + 1, name: `Item ${i + 1}` }));
    component.populateFromStoreCatalog(false);
    expect(component.lines.length).toBe(20);
    expect(component.selectedCountLines.length).toBe(0);
    component.toggleLineSelection(component.lines[3]);
    expect(component.selectedCountLines).toEqual([component.lines[3]]);
    expect(component.someLinesSelected).toBeTrue();
    component.toggleAllLines();
    expect(component.selectedCountLines.length).toBe(20);
    expect(component.allLinesSelected).toBeTrue();
    component.toggleAllLines();
    expect(component.selectedCountLines.length).toBe(0);
  });

  for (const action of ['onInitiateCount', 'onSaveDraft'] as const) {
    it(`${action} sends only checked rows with null counted quantity`, () => {
      component.countNumber = 'SC-TEST';
      component.countedBy = 1;
      component.scheduledDate = '2026-10-10';
      component.storeProducts = [{ id: 11, name: 'Rice' }, { id: 12, name: 'Flour' }];
      component.populateFromStoreCatalog(false);
      component.lines[1].counted_quantity = 99;
      component.toggleLineSelection(component.lines[1]);
      component[action]();
      const request = http.expectOne(req => req.url.endsWith('/api/stock-counts'));
      expect(request.request.method).toBe('POST');
      expect(request.request.body.lines.length).toBe(1);
      expect(request.request.body.lines[0].product_id).toBe(12);
      expect(request.request.body.lines[0].counted_quantity).toBeNull();
      request.flush({ data: { id: '00000000-0000-4000-8000-000000000001' } });
    });
  }

  it('does not initiate a count with no selected rows', () => {
    component.storeProducts = [{ id: 11, name: 'Rice' }];
    component.populateFromStoreCatalog(false);
    component.onInitiateCount();
    http.expectNone(req => req.url.endsWith('/api/stock-counts'));
  });

  it('clears selection when selected rows are removed or the catalog is repopulated', () => {
    component.storeProducts = [{ id: 11, name: 'Rice' }, { id: 12, name: 'Flour' }];
    component.populateFromStoreCatalog(false);
    component.toggleAllLines();
    component.removeLine(component.lines[0]);
    expect(component.selectedCountLines.length).toBe(1);
    component.populateFromStoreCatalog(false);
    expect(component.selectedCountLines.length).toBe(0);
    component.toggleAllLines();
    component.clearAllLines();
    expect(component.selectedCountLines.length).toBe(0);
    expect(component.allLinesSelected).toBeFalse();
  });
});
