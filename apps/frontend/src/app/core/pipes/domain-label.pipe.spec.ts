import { TestBed } from '@angular/core/testing';
import { DomainLabelPipe } from './domain-label.pipe';

describe('DomainLabelPipe', () => {
  let pipe: DomainLabelPipe;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [DomainLabelPipe] });
    pipe = TestBed.inject(DomainLabelPipe);
  });

  afterEach(() => sessionStorage.clear());

  it('uses label overrides from ui_config', () => {
    sessionStorage.setItem(
      'UI-navigations',
      JSON.stringify({ metadata: { ui_config: { label_overrides: { inventory_products: 'Items' } } } }),
    );

    expect(pipe.transform('inventory_products')).toBe('Items');
  });

  it('falls back to the catalog name then humanizes the code', () => {
    expect(pipe.transform('purchase_orders', 'Purchase Orders')).toBe('Purchase Orders');
    expect(pipe.transform('purchase_orders')).toBe('Purchase Orders');
    expect(pipe.transform(null)).toBe('');
  });
});
