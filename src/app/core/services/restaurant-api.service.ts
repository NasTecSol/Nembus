import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, of, forkJoin } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

export interface MenuCategory {
  id: number;
  name: string;
  description?: string;
  display_order?: number;
  is_active: boolean;
  icon?: string;
}

export interface MenuItemModifier {
  id: number;
  menu_item_id: number;
  modifier_name: string;
  modifier_type?: string; // e.g. 'Size', 'Add-on', 'Crust', 'Spice Level'
  price_adjustment: string; // e.g. "2.50"
  display_order?: number;
  is_active: boolean;
  menu_item_name?: string;
}

export interface MenuItem {
  id: number;
  name: string;
  short_name?: string;
  item_name?: string;
  menu_item_id?: number;
  description?: string;
  image_url?: string;
  base_price: string;
  menu_category_id: number;
  store_id: number;
  is_active: boolean;
  is_available: boolean;
  preparation_time_min?: number;
  product_id?: number;
  recipe_id?: number;
  tax_category_id?: number;
  active_modifier_count?: number;
  modifiers?: MenuItemModifier[];
  
  // Alternative fields from custom API format
  category_id?: number;
  category_name?: string;
  category_code?: string;
  recipe_name?: string;
  product_sku?: string;
  product_variant_id?: number | null;
  variant_id?: number | null;
  cost_price?: number | null;
}

export interface RestaurantTable {
  id: number;
  store_id: number;
  table_number: string;
  table_name?: string;
  section?: string;
  capacity?: number;
  is_active: boolean;
  status?: 'available' | 'occupied' | 'reserved';
  current_order_id?: string;
}

export interface RestaurantOrderItem {
  id?: string;
  menu_item_id: number;
  quantity: string;
  unit_price: string;
  subtotal: string;
  modifiers_snapshot?: string;
  modifiers_total?: string;
  notes?: string;
  status?: string;
  tax_amount?: string;
  discount_amount?: string;
  line_number?: number;
  menu_item_name?: string;
}

export interface RestaurantOrder {
  id?: string;
  store_id: number;
  table_id?: number | null;
  cashier_id: number;
  cashier_session_id: string;
  order_number: string;
  order_source: string;
  status: string;
  customer_id?: string | null;
  pos_transaction_id?: string | null;
  subtotal: string;
  tax_amount: string;
  total_amount: string;
  discount_amount?: string;
  notes?: string;
  metadata?: string;
  items?: RestaurantOrderItem[];
}

@Injectable({
  providedIn: 'root'
})
export class RestaurantApiService {
  private apiUrl = `${environment.baseUrl}/api/restaurant`;

  constructor(
    private http: HttpClient,
    private authService: AuthService
  ) {}

  /** MOCK DATA FALLBACKS */
  private mockCategories: MenuCategory[] = [
    { id: 1, name: 'Main Dishes', description: 'Gourmet burgers & entrees', display_order: 1, is_active: true, icon: '🍔' },
    { id: 2, name: 'Pizza & Pasta', description: 'Wood-fired pizza & pasta', display_order: 2, is_active: true, icon: '🍕' },
    { id: 3, name: 'Appetizers & Starters', description: 'Crispy sides & finger food', display_order: 3, is_active: true, icon: '🍟' },
    { id: 4, name: 'Hot & Cold Drinks', description: 'Espresso, teas & coolers', display_order: 4, is_active: true, icon: '☕' },
    { id: 5, name: 'Desserts', description: 'Cakes, waffles & gelato', display_order: 5, is_active: true, icon: '🍰' }
  ];

  private mockMenuItems: MenuItem[] = [
    { id: 101, menu_category_id: 1, store_id: 1, name: 'Classic Beef Burger', short_name: 'Burger', description: 'Angus beef patty with fresh lettuce, cheddar cheese and signature sauce', base_price: '28.00', preparation_time_min: 15, is_active: true, is_available: true, image_url: 'assets/images/placeholder.png' },
    { id: 102, menu_category_id: 1, store_id: 1, name: 'Truffle Mushroom Burger', short_name: 'Truffle Burger', description: 'Juicy patty topped with sautéed mushrooms & truffle mayo', base_price: '34.00', preparation_time_min: 15, is_active: true, is_available: true },
    { id: 103, menu_category_id: 1, store_id: 1, name: 'Crispy Chicken Sandwich', short_name: 'Crispy Chicken', description: 'Spicy fried chicken breast, pickles & coleslaw on brioche', base_price: '26.00', preparation_time_min: 12, is_active: true, is_available: true },
    { id: 104, menu_category_id: 2, store_id: 1, name: 'Margherita Pizza', short_name: 'Margherita', description: 'Classic San Marzano tomato sauce, mozzarella & fresh basil', base_price: '32.00', preparation_time_min: 18, is_active: true, is_available: true },
    { id: 105, menu_category_id: 2, store_id: 1, name: 'Pepperoni Supreme', short_name: 'Pepperoni', description: 'Mozzarella, premium beef pepperoni & chilli flakes', base_price: '38.00', preparation_time_min: 18, is_active: true, is_available: true },
    { id: 106, menu_category_id: 2, store_id: 1, name: 'Penne Creamy Alfredo', short_name: 'Alfredo', description: 'Penne in rich parmesan cream sauce with grilled chicken', base_price: '35.00', preparation_time_min: 15, is_active: true, is_available: true },
    { id: 107, menu_category_id: 3, store_id: 1, name: 'Loaded Cheese Fries', short_name: 'Loaded Fries', description: 'Crispy fries topped with melted cheddar, jalapeños & bacon bits', base_price: '18.00', preparation_time_min: 8, is_active: true, is_available: true },
    { id: 108, menu_category_id: 3, store_id: 1, name: 'Mozzarella Sticks (6pcs)', short_name: 'Mozz Sticks', description: 'Golden fried mozzarella served with marinara dip', base_price: '16.00', preparation_time_min: 8, is_active: true, is_available: true },
    { id: 109, menu_category_id: 4, store_id: 1, name: 'Spanish Latte (Iced/Hot)', short_name: 'Spanish Latte', description: 'Espresso blend with sweetened condensed milk', base_price: '15.00', preparation_time_min: 5, is_active: true, is_available: true },
    { id: 110, menu_category_id: 4, store_id: 1, name: 'Passion Fruit Mojito', short_name: 'Mojito', description: 'Refreshing sparkling cooler with mint & fresh passion fruit', base_price: '14.00', preparation_time_min: 5, is_active: true, is_available: true },
    { id: 111, menu_category_id: 5, store_id: 1, name: 'Chocolate Fondant Cake', short_name: 'Fondant', description: 'Warm molten chocolate cake served with vanilla ice cream', base_price: '22.00', preparation_time_min: 10, is_active: true, is_available: true }
  ];

  private mockModifiers: Record<number, MenuItemModifier[]> = {
    101: [
      { id: 1, menu_item_id: 101, modifier_name: 'Extra Cheddar Cheese', modifier_type: 'Add-on', price_adjustment: '3.00', is_active: true },
      { id: 2, menu_item_id: 101, modifier_name: 'Double Patty', modifier_type: 'Add-on', price_adjustment: '10.00', is_active: true },
      { id: 3, menu_item_id: 101, modifier_name: 'Gluten-Free Bun', modifier_type: 'Bun', price_adjustment: '4.00', is_active: true }
    ],
    102: [
      { id: 4, menu_item_id: 102, modifier_name: 'Extra Truffle Sauce', modifier_type: 'Add-on', price_adjustment: '4.00', is_active: true },
      { id: 5, menu_item_id: 102, modifier_name: 'Extra Mushrooms', modifier_type: 'Add-on', price_adjustment: '3.50', is_active: true }
    ],
    104: [
      { id: 6, menu_item_id: 104, modifier_name: 'Large Size (14")', modifier_type: 'Size', price_adjustment: '12.00', is_active: true },
      { id: 7, menu_item_id: 104, modifier_name: 'Cheese Stuffed Crust', modifier_type: 'Crust', price_adjustment: '6.00', is_active: true }
    ],
    105: [
      { id: 8, menu_item_id: 105, modifier_name: 'Large Size (14")', modifier_type: 'Size', price_adjustment: '14.00', is_active: true },
      { id: 9, menu_item_id: 105, modifier_name: 'Extra Pepperoni', modifier_type: 'Add-on', price_adjustment: '5.00', is_active: true }
    ],
    109: [
      { id: 10, menu_item_id: 109, modifier_name: 'Oat Milk Substitute', modifier_type: 'Milk', price_adjustment: '3.00', is_active: true },
      { id: 11, menu_item_id: 109, modifier_name: 'Extra Espresso Shot', modifier_type: 'Add-on', price_adjustment: '4.00', is_active: true },
      { id: 12, menu_item_id: 109, modifier_name: 'Iced', modifier_type: 'Temperature', price_adjustment: '0.00', is_active: true }
    ]
  };

  private mockTables: RestaurantTable[] = [
    { id: 1, store_id: 1, table_number: 'T-01', table_name: 'Table 1', section: 'Main Floor', capacity: 2, is_active: true, status: 'available' },
    { id: 2, store_id: 1, table_number: 'T-02', table_name: 'Table 2', section: 'Main Floor', capacity: 4, is_active: true, status: 'available' },
    { id: 3, store_id: 1, table_number: 'T-03', table_name: 'Table 3', section: 'Main Floor', capacity: 4, is_active: true, status: 'occupied', current_order_id: '00000000-0000-4000-8000-000000000991' },
    { id: 4, store_id: 1, table_number: 'T-04', table_name: 'Table 4', section: 'Main Floor', capacity: 6, is_active: true, status: 'available' },
    { id: 5, store_id: 1, table_number: 'W-01', table_name: 'Window Booth 1', section: 'Window View', capacity: 4, is_active: true, status: 'available' },
    { id: 6, store_id: 1, table_number: 'W-02', table_name: 'Window Booth 2', section: 'Window View', capacity: 4, is_active: true, status: 'reserved' },
    { id: 7, store_id: 1, table_number: 'V-01', table_name: 'VIP Suite 1', section: 'VIP Lounge', capacity: 8, is_active: true, status: 'available' },
    { id: 8, store_id: 1, table_number: 'O-01', table_name: 'Patio Table 1', section: 'Outdoor Terrace', capacity: 4, is_active: true, status: 'available' }
  ];

  private mockModifierGroups: any[] = [
    { id: 1, store_id: 1, name: "Extra Sauce", code: "EXTRA_SAUCE", selection_type: "optional", min_selections: 0, max_selections: 3, display_order: 1, is_active: true },
    { id: 2, store_id: 1, name: "Choose Crust", code: "CHOOSE_CRUST", selection_type: "required", min_selections: 1, max_selections: 1, display_order: 2, is_active: true }
  ];

  /** GET MENU CATEGORIES FOR STORE */
  getMenuCategories(storeId: number): Observable<MenuCategory[]> {
    return this.http.get<any>(`${this.apiUrl}/stores/${storeId}/menu-categories`).pipe(
      map(res => {
        const data = res?.data !== undefined ? res.data : res;
        let items = Array.isArray(data) ? data : [];
        return items.map((c: any) => ({
          id: c.id !== undefined ? c.id : c.category_id,
          name: c.name || c.category_name || "Untitled Category",
          description: c.description || "",
          display_order: c.display_order !== undefined ? c.display_order : c.category_display_order || 0,
          is_active: c.is_active !== undefined ? c.is_active : true,
          icon: c.icon || "restaurant"
        }));
      }),
      catchError(() => of(this.mockCategories))
    );
  }

  /** CREATE MENU CATEGORY */
  createMenuCategory(category: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/menu-categories`, category);
  }

  /** GET ALL STORE MODIFIERS BY FETCHING ITS MENU ITEMS */
  getStoreModifiers(storeId: number): Observable<MenuItemModifier[]> {
    return this.getStoreMenu(storeId).pipe(
      switchMap(items => {
        if (!items || items.length === 0) return of([]);
        const requests = items.map(item => 
          this.getItemModifiers(item.id).pipe(
            map(mods => mods.map(m => ({
              ...m,
              menu_item_name: item.name // enrich with menu item name
            }))),
            catchError(() => of([]))
          )
        );
        return forkJoin(requests).pipe(
          map(results => results.reduce((acc, val) => acc.concat(val), [] as MenuItemModifier[]))
        );
      }),
      catchError(() => of([]))
    );
  }

  /** CREATE MENU MODIFIER */
  createModifier(modifier: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/modifiers`, modifier);
  }

  /** DELETE MENU MODIFIER */
  deleteModifier(modifierId: number): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/modifiers/${modifierId}`);
  }

  /** GET MODIFIER GROUPS FOR STORE */
  getModifierGroupsByStore(storeId: number): Observable<any[]> {
    return this.http.get<any>(`${this.apiUrl}/stores/${storeId}/menu-modifier-groups`).pipe(
      map(res => {
        const data = res?.data !== undefined ? res.data : res;
        let items = Array.isArray(data) ? data : (data ? [data] : []);
        return items.map((g: any) => ({
          ...g,
          id: Number(g.id !== undefined ? g.id : (g.menu_modifier_group_id || g.modifier_group_id || 0)),
          name: g.name || g.group_name || "Untitled Group",
          code: g.code || g.group_code || "",
          min_selections: g.min_selections !== undefined ? g.min_selections : 0,
          max_selections: g.max_selections !== undefined ? g.max_selections : 1,
          selection_type: g.selection_type || 'optional',
          is_active: g.is_active !== undefined ? g.is_active : true
        }));
      }),
      catchError(() => of(this.mockModifierGroups))
    );
  }

  /** CREATE MODIFIER GROUP */
  createModifierGroup(group: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/menu-modifier-groups`, group);
  }

  /** GET FULL STORE MENU */
  getStoreMenu(storeId: number, categoryId?: number): Observable<MenuItem[]> {
    let url = `${this.apiUrl}/stores/${storeId}/menu`;
    if (categoryId) {
      url += `?category_id=${categoryId}`;
    }
    return this.http.get<any>(url).pipe(
      map(res => {
        const data = res?.data !== undefined ? res.data : res;
        let items = Array.isArray(data) ? data : [];
        
        // Normalize properties to support both standard and custom API formats
        items = items.map((i: any) => ({
          ...i,
          id: i.id !== undefined ? i.id : i.menu_item_id,
          name: i.name || i.item_name || "Untitled Item",
          short_name: i.short_name || i.name || i.item_name || "Untitled Item",
          menu_category_id: i.menu_category_id !== undefined ? i.menu_category_id : i.category_id,
          base_price: i.base_price !== undefined ? i.base_price.toString() : "0.00",
          is_active: i.is_active !== undefined ? i.is_active : true,
          is_available: i.is_available !== undefined ? i.is_available : true
        }));

        if (categoryId) {
          items = items.filter(i => i.menu_category_id === categoryId);
        }
        return items;
      }),
      catchError(() => {
        let items = this.mockMenuItems;
        if (categoryId) {
          items = items.filter(i => i.menu_category_id === categoryId);
        }
        return of(items);
      })
    );
  }

  /** GET MODIFIERS FOR MENU ITEM */
  getItemModifiers(itemId: number): Observable<MenuItemModifier[]> {
    return this.http.get<any>(`${this.apiUrl}/menu-items/${itemId}/modifiers`).pipe(
      map(res => {
        const data = res?.data !== undefined ? res.data : res;
        return Array.isArray(data) ? data : [];
      }),
      catchError(() => of(this.mockModifiers[itemId] || []))
    );
  }

  /** GET STORE TABLES */
  getStoreTables(storeId: number): Observable<RestaurantTable[]> {
    return this.http.get<any>(`${this.apiUrl}/stores/${storeId}/tables`).pipe(
      map(res => {
        const data = res?.data !== undefined ? res.data : res;
        return Array.isArray(data) ? data : [];
      }),
      catchError(() => of(this.mockTables))
    );
  }

  /** GET RESTAURANT ORDERS */
  getOrders(storeId: number): Observable<any[]> {
    return this.http.get<any>(`${this.apiUrl}/orders`, {
      params: { store_id: storeId }
    }).pipe(
      map(res => {
        if (res && res.data && Array.isArray(res.data)) {
          return res.data;
        }
        return Array.isArray(res) ? res : [];
      }),
      catchError(err => {
        console.error('Error fetching restaurant orders:', err);
        return of([]);
      })
    );
  }

  /** CREATE RESTAURANT ORDER */
  createOrder(order: RestaurantOrder): Observable<{ id: string; data?: any }> {
    const fallbackId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : '00000000-0000-4000-8000-000000000999';
    return this.http.post<any>(`${this.apiUrl}/orders`, order).pipe(
      map(res => res?.data || res || { id: fallbackId }),
      catchError(() => of({ id: fallbackId }))
    );
  }

  /** UPDATE ORDER STATUS */
  updateOrderStatus(orderId: string, status: string): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/orders/${orderId}/status`, { status }).pipe(
      catchError(() => of({ success: true, status }))
    );
  }

  /** SETTLE RESTAURANT ORDER */
  settleOrder(orderId: string, posTransactionId: string): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/orders/${orderId}/settle`, { pos_transaction_id: posTransactionId }).pipe(
      catchError(() => of({ success: true, order_id: orderId, pos_transaction_id: posTransactionId }))
    );
  }

  /** GET KDS ORDERS */
  getKdsOrders(storeId: number): Observable<RestaurantOrder[]> {
    return this.http.get<any>(`${this.apiUrl}/stores/${storeId}/kds?statuses=pending,confirmed,preparing`).pipe(
      map(res => res?.data || []),
      catchError(() => of([]))
    );
  }

  /** CREATE MENU ITEM */
  createMenuItem(menuItem: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/menu-items`, menuItem);
  }

  /** GET MENU ITEM DETAILS */
  getMenuItemDetails(itemId: number): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/menu-items/${itemId}/details`).pipe(
      map(res => res?.data !== undefined ? res.data : res),
      catchError(err => {
        console.error(`Error fetching menu item details for item ${itemId}:`, err);
        return of(null);
      })
    );
  }

  /** UPDATE MENU ITEM */
  updateMenuItem(itemId: number, menuItem: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/menu-items/${itemId}`, menuItem);
  }

  /** DELETE MENU ITEM */
  deleteMenuItem(itemId: number): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/menu-items/${itemId}`);
  }

  /** GET RECIPES */
  getRecipes(storeId?: number): Observable<any[]> {
    const url = storeId 
      ? `${this.apiUrl}/stores/${storeId}/recipes` 
      : `${this.apiUrl}/recipes`;
    return this.http.get<any>(url).pipe(
      map(res => res?.data || res || []),
      catchError(() => of([]))
    );
  }

  /** GET RECIPE BY ID */
  getRecipeById(id: number): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/recipes/${id}`).pipe(
      map(res => res?.data || res),
      catchError(err => {
        console.error(`Error fetching recipe ${id}:`, err);
        return of(null);
      })
    );
  }

  /** CREATE RECIPE */
  createRecipe(recipe: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/recipes`, recipe);
  }

  /** UPDATE RECIPE */
  updateRecipe(id: number, recipe: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/recipes/${id}`, recipe);
  }

  /** DELETE RECIPE */
  deleteRecipe(id: number): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/recipes/${id}`);
  }

  /** GET UOMS */
  getUoms(): Observable<any[]> {
    const base = this.apiUrl.replace('/api/restaurant', '');
    return this.http.get<any>(`${base}/api/uoms`).pipe(
      map(res => {
        const data = res?.data !== undefined ? res.data : res;
        return Array.isArray(data) ? data : [];
      }),
      catchError(err => {
        console.error('Error fetching UOMs in RestaurantApiService:', err);
        return of([]);
      })
    );
  }

  /** GET PRODUCT CATALOG */
  getProductCatalog(orgId?: number): Observable<any[]> {
    const effectiveOrgId = orgId && orgId > 0 ? orgId : this.authService.getOrganizationId();
    const base = this.apiUrl.replace('/api/restaurant', '');
    return this.http.get<any>(`${base}/api/products/catalog?organization_id=${effectiveOrgId}`).pipe(
      map(res => res?.data || res || []),
      catchError(() => of([]))
    );
  }

  /** GET PRODUCT MASTER CATALOG */
  getProductMasterCatalog(orgId?: number): Observable<any[]> {
    const effectiveOrgId = orgId && orgId > 0 ? orgId : this.authService.getOrganizationId();
    const base = this.apiUrl.replace('/api/restaurant', '');
    return this.http.get<any>(`${base}/api/products/master-catalog?organization_id=${effectiveOrgId}`).pipe(
      map(res => {
        let items: any[] = [];
        if (res?.data) {
          items = Array.isArray(res.data) ? res.data : (res.data.data || []);
        } else if (Array.isArray(res)) {
          items = res;
        }
        return items;
      }),
      catchError(err => {
        console.error('Error fetching products master catalog:', err);
        return of([]);
      })
    );
  }

  /** GET PRODUCT MASTER CATALOG BY CATEGORY */
  getProductMasterCatalogByCategory(categoryId: number, orgId?: number, limit: number = 100, offset: number = 0): Observable<any> {
    const effectiveOrgId = orgId && orgId > 0 ? orgId : this.authService.getOrganizationId();
    const base = this.apiUrl.replace('/api/restaurant', '');
    const params = new HttpParams()
      .set('organization_id', String(effectiveOrgId))
      .set('limit', String(limit))
      .set('offset', String(offset));
    return this.http.get<any>(`${base}/api/products/master-catalog/category/${categoryId}`, { params });
  }

  /** SEARCH PRODUCT MASTER CATALOG */
  searchMasterProductCatalog(orgId?: number, query: string = ''): Observable<any[]> {
    const effectiveOrgId = orgId && orgId > 0 ? orgId : this.authService.getOrganizationId();
    const base = this.apiUrl.replace('/api/restaurant', '');
    const trimmed = (query || '').trim();
    let url = `${base}/api/products/master-catalog/search?organization_id=${effectiveOrgId}`;
    if (trimmed) {
      url += `&query=${encodeURIComponent(trimmed)}&q=${encodeURIComponent(trimmed)}&search=${encodeURIComponent(trimmed)}`;
    }
    return this.http.get<any>(url).pipe(
      map(res => {
        let items: any[] = [];
        if (res?.data) {
          items = Array.isArray(res.data) ? res.data : (res.data.data || []);
        } else if (Array.isArray(res)) {
          items = res;
        }
        return items;
      }),
      catchError(err => {
        console.warn('Error from searchMasterProductCatalog endpoint, falling back to full catalog:', err);
        return this.getProductMasterCatalog(effectiveOrgId);
      })
    );
  }

  /** CREATE TABLE */
  createTable(table: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/tables`, table);
  }

  /** RETRIEVE CASHIER BY ID */
  getCashier(id: number | string): Observable<any> {
    const base = this.apiUrl.replace('/api/restaurant', '');
    return this.http.get<any>(`${base}/api/cashiers/${id}`).pipe(
      map(res => res?.data || res),
      catchError(err => {
        console.error(`Error fetching cashier ${id}:`, err);
        return of(null);
      })
    );
  }
}


