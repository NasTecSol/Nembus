import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AppCapabilitiesService } from '../config/app-capabilities';
import { NavDataService } from './nav-data.service';

const moduleEntry = (overrides: Record<string, unknown> = {}) => ({
  module_code: 'inventory',
  module_name: 'Inventory',
  module_description: 'Inventory module',
  module_icon: 'package',
  module_order: 1,
  module_is_active: true,
  menus: [
    {
      menu_code: 'products',
      menu_name: 'Products',
      menu_icon: 'box',
      menu_order: 1,
      menu_route: '',
      menu_is_active: true,
      submenus: [
        {
          submenu_code: 'inventory_products',
          submenu_name: 'Products',
          submenu_icon: 'box',
          submenu_order: 1,
          submenu_route: '/dashboard/inventory/products',
          submenu_is_active: true,
          has_access: true,
        },
        {
          submenu_code: 'product_detail',
          submenu_name: 'Product detail',
          submenu_icon: 'box',
          submenu_order: 2,
          submenu_route: '/dashboard/inventory/products/:id',
          submenu_is_active: true,
          has_access: true,
        },
        {
          submenu_code: 'secret',
          submenu_name: 'Secret',
          submenu_icon: 'lock',
          submenu_order: 3,
          submenu_route: '/dashboard/inventory/secret',
          submenu_is_active: true,
          has_access: false,
        },
      ],
    },
  ],
  ...overrides,
});

describe('NavDataService', () => {
  let service: NavDataService;

  const setup = (payload: unknown): void => {
    sessionStorage.setItem('UI-navigations', JSON.stringify(payload));
    TestBed.configureTestingModule({
      providers: [
        AppCapabilitiesService,
        { provide: Router, useValue: { url: '/' } },
      ],
    });
    service = TestBed.inject(NavDataService);
  };

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('applies label overrides and drops HiddenInNav parameterized routes', () => {
    setup({
      data: [moduleEntry()],
      metadata: { ui_config: { label_overrides: { inventory_products: 'Items' } } },
    });

    const modules = service.getModules();

    expect(modules.length).toBe(1);
    expect(modules[0].name).toBe('Inventory');
    expect(modules[0].routes.map((route) => route.name)).toEqual(['Items']);
    expect(modules[0].routes[0].path.endsWith('/dashboard/inventory/products')).toBeTrue();
    expect(modules[0].routes.some((route) => route.path.includes(':id'))).toBeFalse();
  });

  it('strips the master-only tenants module for non-master tenants', () => {
    localStorage.setItem('tenantId', 'chezious');
    setup({
      data: [moduleEntry(), moduleEntry({ module_code: 'tenants', module_name: 'Tenants', module_order: 2 })],
    });

    expect(service.getModules().map((module) => module.id)).toEqual(['inventory']);
  });

  it('keeps the tenants module for the master tenant', () => {
    localStorage.setItem('tenantId', 'master');
    setup({
      data: [moduleEntry(), moduleEntry({ module_code: 'tenants', module_name: 'Tenants', module_order: 2 })],
    });

    expect(service.getModules().map((module) => module.id)).toEqual(['inventory', 'tenants']);
  });

  it('drops modules disabled by a feature flag', () => {
    setup({
      data: [moduleEntry()],
      metadata: { ui_config: { feature_flags: { inventory: false } } },
    });

    expect(service.getModules()).toEqual([]);
  });

  it('prepends the menu listing route when submenus already exist', () => {
    const withRoute = moduleEntry();
    withRoute.menus[0].menu_route = '/customers/list';
    setup({ data: [withRoute] });

    const menu = service.getModules()[0].menus[0];

    expect(menu.path?.endsWith('/customers/list')).toBeTrue();
    expect(menu.children.length).toBe(2);
    expect(menu.children[0].path.endsWith('/customers/list')).toBeTrue();
    expect(menu.children[0].name).toBe('Products');
  });

  it('does not duplicate a submenu that already points at the menu listing route', () => {
    const withRoute = moduleEntry();
    withRoute.menus[0].menu_route = '/dashboard/inventory/products';
    setup({ data: [withRoute] });

    const menu = service.getModules()[0].menus[0];

    expect(menu.children.length).toBe(1);
    expect(menu.children[0].id).toBe('inventory_products');
  });

  it('never exposes a master-only menu listing route to a tenant', () => {
    localStorage.setItem('tenantId', 'chezious');
    const withRoute = moduleEntry();
    withRoute.menus[0].menu_route = '/admin/tenants';
    setup({ data: [withRoute] });

    const menu = service.getModules()[0].menus[0];

    expect(menu.children.length).toBe(1);
    expect(menu.path).toBeUndefined();
  });
});
