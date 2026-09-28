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
  category_id?: number;
  category_name?: string;
  category_display_order?: number;
}

export interface MenuItemModifier {
  id: number;
  menu_item_id: number;
  modifier_name: string;
  modifier_type?: string; // e.g. 'Size', 'Add-on', 'Crust', 'Spice Level'
  price_adjustment: string | number; // e.g. "2.50" or 2.5
  display_order?: number;
  is_active: boolean;
  menu_item_name?: string;
  metadata?: any;
  created_at?: string;
}

export interface MenuModifierGroup {
  id: number;
  store_id: number;
  name: string;
  code: string;
  selection_type: 'required' | 'optional' | 'multiple' | string;
  min_selections: number;
  max_selections?: number;
  is_active: boolean;
  display_order: number;
  metadata?: any;
  created_at?: string;
  updated_at?: string;
  modifiers?: MenuItemModifier[];
}

export interface ComboComponent {
  id: number;
  parent_menu_item_id: number;
  component_menu_item_id: number;
  group_name: string;
  min_selection: number;
  max_selection: number;
  price_adjustment: string | number;
  display_order: number;
  metadata?: any;
  component_name?: string;
  component_base_price?: number;
  component_image_url?: string;
  component_is_available?: boolean;
  component_item?: MenuItemDetails;
  created_at?: string;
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
  promo_price?: number | string | null;
  effective_price?: number | string | null;
  has_promotion?: boolean;
  promotion_name?: string | null;
  discount_percent?: number | string | null;
  promo_min_quantity?: number | string | null;
  price_list_id?: number | null;
  price_list?: { id?: number | null; [key: string]: any } | null;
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
  item_type?: 'standard' | 'combo' | string;
  
  // Alternative fields from custom API format
  category_id?: number;
  category_name?: string;
  category_code?: string;
  recipe_name?: string;
  product_sku?: string;
  cost_price?: number | string | null;
}

export interface MenuItemDetails extends MenuItem {
  modifier_groups?: MenuModifierGroup[];
  combo_components?: ComboComponent[];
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
  status?: 'available' | 'occupied' | 'reserved' | 'waiting_payment' | 'inactive' | string;
  current_order_id?: number;
}

export interface RestaurantOrderItem {
  id?: number;
  menu_item_id: number;
  /** Linked inventory product, when the server returns it. */
  product_id?: number | null;
  quantity: string | number;
  unit_price: string | number;
  subtotal: string | number;
  modifiers_snapshot?: string | any[] | Record<string, any>;
  modifiers_total?: string | number;
  notes?: string;
  status?: string;
  tax_amount?: string | number;
  discount_amount?: string | number;
  line_number?: number;
  menu_item_name?: string;
}

export interface RestaurantOrder {
  id?: number;
  store_id: number;
  table_id?: number | null;
  cashier_id: number;
  cashier_session_id: number;
  order_number: string;
  order_source: string;
  status: string;
  customer_id?: number | null;
  subtotal: string | number;
  tax_amount: string | number;
  total_amount: string | number;
  amount_paid?: string | number | null;
  change_given?: string | number | null;
  discount_amount?: string | number;
  notes?: string;
  metadata?: any;
  items?: RestaurantOrderItem[];
  pos_transaction_id?: number | null;
  ordered_at?: string;
  confirmed_at?: string;
  served_at?: string;
  paid_at?: string;
  created_at?: string;
}

/**
 * The deployed settlement endpoint only accepts the real POS transaction ID
 * (see POST /api/restaurant/orders/{order_id}/settle in Swagger). The POS
 * transaction is created first, then linked to the restaurant order.
 */
export interface RestaurantSettlementRequest {
  pos_transaction_id: number;
}

export interface PosTransactionLineRequest {
  product_id: number;
  product_variant_id?: number;
  quantity: string;
  unit_price: string;
  line_total: string;
  subtotal?: string;
  tax_amount?: string;
  discount_amount?: string;
  line_number?: number;
  metadata?: any;
}

export interface PosTransactionRequest {
  store_id: number;
  cashier_id: number;
  cashier_session_id: number;
  pos_terminal_id: number;
  customer_id?: number | null;
  transaction_type?: string;
  transaction_number?: string;
  subtotal: string;
  tax_amount?: string;
  discount_amount?: string;
  total_amount: string;
  total_cost?: string;
  lines: PosTransactionLineRequest[];
  metadata?: any;
}

export interface PosTransactionResult {
  id: number | null;
  transactionNumber: string | null;
  data: any;
}

export interface PosPaymentRequest {
  transaction_id: number;
  payment_method: string;
  amount: string;
  reference_number?: string;
  payment_gateway?: string;
  metadata?: any;
}

export interface RestaurantSettlementResult {
  order?: RestaurantOrder;
  pos_transaction_id?: number;
  transaction_id?: number;
  transaction_number?: string;
  receipt_number?: string;
  [key: string]: any;
}

@Injectable({
  providedIn: 'root'
})
export class RestaurantApiService {
  private apiUrl = `${environment.baseUrl}/api/restaurant`;
  private posApiUrl = `${environment.baseUrl}/api/pos`;

  constructor(
    private http: HttpClient,
    private authService: AuthService
  ) {}

  private extractData<T>(res: any, fallback: T): T {
    if (res === null || res === undefined) return fallback;
    if (res?.data?.data !== undefined) return res.data.data;
    if (res?.data !== undefined) return res.data;
    return res as T;
  }

  /** ========================================================
   *  1. MENU CATEGORIES ENDPOINTS
   *  ======================================================== */

  /** GET /api/restaurant/stores/{store_id}/menu-categories */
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
    { id: 3, store_id: 1, table_number: 'T-03', table_name: 'Table 3', section: 'Main Floor', capacity: 4, is_active: true, status: 'occupied', current_order_id: 991 },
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
        const data = this.extractData<any[]>(res, []);
        const items = Array.isArray(data) ? data : [];
        return items.map((c: any) => ({
          id: c.id !== undefined ? c.id : c.category_id,
          name: c.name || c.category_name || 'Untitled Category',
          description: c.description || '',
          display_order: c.display_order !== undefined ? c.display_order : c.category_display_order || 0,
          is_active: c.is_active !== undefined ? c.is_active : true,
          icon: c.icon || 'restaurant'
        }));
      }),
      catchError(err => {
        console.error('❌ Could not load menu categories:', err);
        return of([]);
      })
    );
  }

  /** GET /api/restaurant/menu-categories/{category_id} */
  getMenuCategory(categoryId: number): Observable<MenuCategory | null> {
    return this.http.get<any>(`${this.apiUrl}/menu-categories/${categoryId}`).pipe(
      map(res => this.extractData<MenuCategory | null>(res, null)),
      catchError(() => of(null))
    );
  }

  /** POST /api/restaurant/menu-categories */
  createMenuCategory(category: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/menu-categories`, category);
  }

  /** PUT /api/restaurant/menu-categories/{category_id} */
  updateMenuCategory(categoryId: number, category: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/menu-categories/${categoryId}`, category);
  }

  /** DELETE /api/restaurant/menu-categories/{category_id} */
  deleteMenuCategory(categoryId: number): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/menu-categories/${categoryId}`);
  }

  /** GET /api/restaurant/menu-categories/{category_id}/items */
  getCategoryItems(categoryId: number): Observable<MenuItem[]> {
    return this.http.get<any>(`${this.apiUrl}/menu-categories/${categoryId}/items`).pipe(
      map(res => this.extractData<MenuItem[]>(res, [])),
      catchError(() => of([]))
    );
  }

  /** ========================================================
   *  2. MENU ITEMS & FULL DETAILS ENDPOINTS
   *  ======================================================== */

  /** DELETE MENU MODIFIER */
  // deleteModifier(modifierId: number): Observable<any> {
  //   return this.http.delete<any>(`${this.apiUrl}/modifiers/${modifierId}`);
  // }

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
    const params: string[] = [];
    if (categoryId) params.push(`category_id=${categoryId}`);
    if (includeUnavailable) params.push(`include_unavailable=true`);
    if (params.length > 0) url += `?${params.join('&')}`;

    return this.http.get<any>(url).pipe(
      map(res => {
        const data = this.extractData<any[]>(res, []);
        let items = Array.isArray(data) ? data : [];
        
        items = items.map((i: any) => ({
          ...i,
          id: i.id !== undefined ? i.id : i.menu_item_id,
          name: i.name || i.item_name || 'Untitled Item',
          short_name: i.short_name || i.name || i.item_name || 'Untitled Item',
          menu_category_id: i.menu_category_id !== undefined ? i.menu_category_id : i.category_id,
          base_price: i.base_price !== undefined ? i.base_price.toString() : '0.00',
          is_active: i.is_active !== undefined ? i.is_active : true,
          is_available: i.is_available !== undefined ? i.is_available : true,
          item_type: i.item_type || 'standard'
        }));

        if (categoryId) {
          items = items.filter(i => i.menu_category_id === categoryId);
        }
        return items;
      }),
      catchError(err => {
        console.error('❌ Could not load store menu from API:', err);
        return of([]);
      })
    );
  }

  /**
   * Fetches modifiers for a menu item using the old modifier call (GET /api/restaurant/menu-items/{item_id}/modifiers),
   * then uses the modifier group IDs to fetch group details via GET /api/restaurant/menu-modifier-groups/{id}
   * to get accurate rules (code, selection_type, min_selections, max_selections, display_order, etc.).
   */
  getItemModifiersWithGroupDetails(
    itemId: number,
    storeId?: number
  ): Observable<{ groups: MenuModifierGroup[]; modifiers: MenuItemModifier[]; combo_components: ComboComponent[] }> {
    const storedStoreId = Number(localStorage.getItem('store_id'));
    const resolvedStoreId = storeId && storeId > 0
      ? storeId
      : (Number.isInteger(storedStoreId) && storedStoreId > 0 ? storedStoreId : 0);

    return forkJoin({
      mods: this.getItemModifiers(itemId),
      combos: this.getItemComboComponents(itemId),
      storeGroups: resolvedStoreId > 0
        ? this.getStoreModifierGroups(resolvedStoreId).pipe(catchError(() => of([])))
        : of([] as MenuModifierGroup[])
    }).pipe(
      switchMap(({ mods, combos, storeGroups }) => {
        if (!mods || mods.length === 0) {
          return of({
            groups: [],
            modifiers: [],
            combo_components: combos || []
          });
        }

        // Identify unique group IDs from modifiers or by matching modifier_type with store modifier groups
        const groupIds = new Set<number>();
        mods.forEach(m => {
          const directGid = (m as any).modifier_group_id || (m as any).group_id;
          if (directGid && Number(directGid) > 0) {
            groupIds.add(Number(directGid));
          } else if (m.modifier_type) {
            const matched = storeGroups.find(g =>
              g.name?.trim().toLowerCase() === m.modifier_type?.trim().toLowerCase() ||
              g.code?.trim().toLowerCase() === m.modifier_type?.trim().toLowerCase()
            );
            if (matched && matched.id) {
              groupIds.add(Number(matched.id));
            }
          }
        });

        // If specific group IDs were found, call /api/restaurant/menu-modifier-groups/{id} for each
        if (groupIds.size > 0) {
          const groupDetailRequests = Array.from(groupIds).map(gid =>
            this.getModifierGroup(gid).pipe(
              catchError(() => of(null))
            )
          );

          return forkJoin(groupDetailRequests).pipe(
            map(groupResults => {
              const validGroups: MenuModifierGroup[] = [];

              groupResults.forEach(res => {
                if (res && res.id) {
                  const gModifiers = mods.filter(m => {
                    const directGid = (m as any).modifier_group_id || (m as any).group_id;
                    if (directGid && Number(directGid) === res.id) return true;
                    if (m.modifier_type) {
                      const t = m.modifier_type.trim().toLowerCase();
                      return t === res.name?.trim().toLowerCase() || t === res.code?.trim().toLowerCase();
                    }
                    return false;
                  });

                  validGroups.push({
                    id: res.id,
                    store_id: res.store_id || resolvedStoreId,
                    name: res.name || 'Options',
                    code: res.code || 'OPTIONS',
                    selection_type: (res.selection_type || 'optional').toLowerCase(),
                    min_selections: res.min_selections !== undefined ? Number(res.min_selections) : 0,
                    max_selections: res.max_selections !== undefined ? Number(res.max_selections) : 1,
                    is_active: res.is_active !== undefined ? res.is_active : true,
                    display_order: res.display_order || 0,
                    metadata: res.metadata,
                    created_at: res.created_at,
                    updated_at: res.updated_at,
                    modifiers: gModifiers
                  });
                }
              });

              // Also check for any modifiers that weren't assigned to a group, group them by modifier_type
              const assignedModIds = new Set(validGroups.flatMap(g => (g.modifiers || []).map(m => m.id)));
              const unassigned = mods.filter(m => !assignedModIds.has(m.id));

              if (unassigned.length > 0) {
                const unassignedMap = new Map<string, MenuItemModifier[]>();
                unassigned.forEach(m => {
                  const key = m.modifier_type || 'Options';
                  if (!unassignedMap.has(key)) unassignedMap.set(key, []);
                  unassignedMap.get(key)!.push(m);
                });

                unassignedMap.forEach((mList, key) => {
                  validGroups.push({
                    id: 0,
                    store_id: resolvedStoreId,
                    name: key,
                    code: key.toUpperCase().replace(/\s+/g, '_'),
                    selection_type: 'optional',
                    min_selections: 0,
                    max_selections: mList.length,
                    is_active: true,
                    display_order: validGroups.length + 1,
                    modifiers: mList
                  });
                });
              }

              return {
                groups: validGroups,
                modifiers: mods,
                combo_components: combos || []
              };
            })
          );
        } else {
          // If no modifier groups could be resolved by ID, create visual groups from modifier_type
          const typeMap = new Map<string, MenuItemModifier[]>();
          mods.forEach(m => {
            const key = m.modifier_type || 'Options';
            if (!typeMap.has(key)) typeMap.set(key, []);
            typeMap.get(key)!.push(m);
          });

          const fallbackGroups: MenuModifierGroup[] = [];
          typeMap.forEach((mList, key) => {
            fallbackGroups.push({
              id: 0,
              store_id: resolvedStoreId,
              name: key,
              code: key.toUpperCase().replace(/\s+/g, '_'),
              selection_type: 'optional',
              min_selections: 0,
              max_selections: mList.length,
              is_active: true,
              display_order: fallbackGroups.length + 1,
              modifiers: mList
            });
          });

          return of({
            groups: fallbackGroups,
            modifiers: mods,
            combo_components: combos || []
          });
        }
      }),
      catchError(err => {
        console.warn(`⚠️ Error in getItemModifiersWithGroupDetails for item ${itemId}:`, err);
        return of({
          groups: [],
          modifiers: [],
          combo_components: []
        });
      })
    );
  }

  /**
   * Constructs complete tree structure for a menu item by combining the old modifiers call
   * and modifier groups detail calls (/api/restaurant/menu-modifier-groups/{id}).
   */
  getMenuItemFullDetails(itemId: number, storeId?: number): Observable<MenuItemDetails | null> {
    return forkJoin({
      item: this.getMenuItem(itemId),
      details: this.getItemModifiersWithGroupDetails(itemId, storeId)
    }).pipe(
      map(({ item, details }) => {
        if (!item) return null;
        return {
          ...item,
          modifier_groups: details.groups,
          modifiers: details.modifiers,
          combo_components: details.combo_components
        };
      }),
      catchError(err => {
        console.warn(`⚠️ Could not fetch full details for item ${itemId}:`, err);
        return of(null);
      })
    );
  }

  /** GET /api/restaurant/menu-items/{item_id} */
  getMenuItem(itemId: number): Observable<MenuItem | null> {
    return this.http.get<any>(`${this.apiUrl}/menu-items/${itemId}`).pipe(
      map(res => this.extractData<MenuItem | null>(res, null)),
      catchError(() => of(null))
    );
  }

  /** POST /api/restaurant/menu-items */
  createMenuItem(menuItem: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/menu-items`, menuItem);
  }

  /** PUT /api/restaurant/menu-items/{item_id} */
  updateMenuItem(itemId: number, menuItem: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/menu-items/${itemId}`, menuItem);
  }

  /** DELETE /api/restaurant/menu-items/{item_id} */
  deleteMenuItem(itemId: number): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/menu-items/${itemId}`);
  }

  /** GET /api/restaurant/menu-items/{item_id}/combo-components */
  getItemComboComponents(itemId: number): Observable<ComboComponent[]> {
    return this.http.get<any>(`${this.apiUrl}/menu-items/${itemId}/combo-components`).pipe(
      map(res => this.extractData<ComboComponent[]>(res, [])),
      catchError(() => of([]))
    );
  }

  /** ========================================================
   *  3. MODIFIERS & MODIFIER GROUPS ENDPOINTS
   *  ======================================================== */

  /** GET /api/restaurant/menu-items/{item_id}/modifiers */
  getItemModifiers(itemId: number): Observable<MenuItemModifier[]> {
    return this.http.get<any>(`${this.apiUrl}/menu-items/${itemId}/modifiers`).pipe(
      map(res => {
        const data = this.extractData<MenuItemModifier[]>(res, []);
        return Array.isArray(data) ? data : [];
      }),
      catchError(err => {
        console.error(`❌ Could not load modifiers for menu item ${itemId}:`, err);
        return of([]);
      })
    );
  }

  /**
   * GET /api/restaurant/stores/{store_id}/modifiers
   * Returns all modifiers for all menu items of a given store in one call!
   */
  getStoreModifiers(storeId: number): Observable<MenuItemModifier[]> {
    return this.http.get<any>(`${this.apiUrl}/stores/${storeId}/modifiers`).pipe(
      map(res => {
        const data = this.extractData<MenuItemModifier[]>(res, []);
        return Array.isArray(data) ? data : [];
      }),
      catchError(err => {
        console.warn('⚠️ Could not load store modifiers directly, falling back:', err);
        return of([]);
      })
    );
  }

  /** GET /api/restaurant/modifiers/{modifier_id} */
  getModifier(modifierId: number): Observable<MenuItemModifier | null> {
    return this.http.get<any>(`${this.apiUrl}/modifiers/${modifierId}`).pipe(
      map(res => this.extractData<MenuItemModifier | null>(res, null)),
      catchError(() => of(null))
    );
  }

  /** POST /api/restaurant/modifiers */
  createModifier(modifier: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/modifiers`, modifier);
  }

  /** PUT /api/restaurant/modifiers/{modifier_id} */
  updateModifier(modifierId: number, modifier: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/modifiers/${modifierId}`, modifier);
  }

  /** DELETE /api/restaurant/modifiers/{modifier_id} */
  deleteModifier(modifierId: number): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/modifiers/${modifierId}`);
  }

  /**
   * GET /api/restaurant/stores/{store_id}/menu-modifier-groups
   * Returns a list of all menu modifier groups for a store.
   */
  getStoreModifierGroups(storeId: number): Observable<MenuModifierGroup[]> {
    return this.http.get<any>(`${this.apiUrl}/stores/${storeId}/menu-modifier-groups`).pipe(
      map(res => {
        const data = this.extractData<MenuModifierGroup[]>(res, []);
        return Array.isArray(data) ? data : [];
      }),
      catchError(err => {
        console.warn('⚠️ Could not load store modifier groups:', err);
        return of([]);
      })
    );
  }

  /** GET /api/restaurant/menu-modifier-groups/{id} */
  getModifierGroup(groupId: number): Observable<MenuModifierGroup | null> {
    return this.http.get<any>(`${this.apiUrl}/menu-modifier-groups/${groupId}`).pipe(
      map(res => this.extractData<MenuModifierGroup | null>(res, null)),
      catchError(() => of(null))
    );
  }

  /** POST /api/restaurant/menu-modifier-groups */
  // createModifierGroup(group: any): Observable<any> {
  //   return this.http.post<any>(`${this.apiUrl}/menu-modifier-groups`, group);
  // }

  /** PUT /api/restaurant/menu-modifier-groups/{id} */
  updateModifierGroup(groupId: number, group: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/menu-modifier-groups/${groupId}`, group);
  }

  /** DELETE /api/restaurant/menu-modifier-groups/{id} */
  deleteModifierGroup(groupId: number): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/menu-modifier-groups/${groupId}`);
  }

  /** ========================================================
   *  4. TABLES ENDPOINTS
   *  ======================================================== */

  /** GET /api/restaurant/stores/{store_id}/tables */
  getStoreTables(storeId: number): Observable<RestaurantTable[]> {
    return this.http.get<any>(`${this.apiUrl}/stores/${storeId}/tables`).pipe(
      map(res => {
        const data = this.extractData<any[]>(res, []);
        const tables = Array.isArray(data) ? data : [];
        return tables.map((t: any) => ({
          id: t.id,
          store_id: t.store_id || storeId,
          table_number: t.table_number || `T-${t.id}`,
          table_name: t.table_name || `Table ${t.table_number || t.id}`,
          section: t.section || 'Main Floor',
          capacity: t.capacity || 4,
          is_active: t.is_active !== undefined ? t.is_active : true,
          status: (t.status || 'available').toLowerCase(),
          current_order_id: t.current_order_id
        }));
      }),
      catchError(err => {
        console.error('❌ Could not load store tables:', err);
        return of([]);
      })
    );
  }

  /** GET /api/restaurant/tables/{table_id} */
  getTable(tableId: number): Observable<RestaurantTable | null> {
    return this.http.get<any>(`${this.apiUrl}/tables/${tableId}`).pipe(
      map(res => this.extractData<RestaurantTable | null>(res, null)),
      catchError(() => of(null))
    );
  }

  /** POST /api/restaurant/tables */
  // createTable(table: any): Observable<any> {
  //   return this.http.post<any>(`${this.apiUrl}/tables`, table);
  // }

  /** PUT /api/restaurant/tables/{table_id} */
  updateTable(tableId: number, table: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/tables/${tableId}`, table);
  }

  /** DELETE /api/restaurant/tables/{table_id} */
  deleteTable(tableId: number): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/tables/${tableId}`);
  }

  /** ========================================================
   *  5. ORDERS & KDS ENDPOINTS
   *  ======================================================== */

  /**
   * GET /api/restaurant/stores/{store_id}/orders
   *
   * This is the documented order-list endpoint and it is the one the POS/KDS
   * can use reliably. The `/kds` endpoint exists in Swagger but is currently
   * returning 500 on the deployed server, so KDS/table occupancy is derived
   * from this list and filtered by status on the client.
   */
  getStoreOrders(storeId: number): Observable<RestaurantOrder[]> {
    return this.http.get<any>(`${this.apiUrl}/stores/${storeId}/orders`).pipe(
      map(res => {
        const data = this.extractData<any>(res, []);
        const orders = Array.isArray(data)
          ? data
          : (Array.isArray(data?.orders)
            ? data.orders
            : (Array.isArray(data?.data) ? data.data : []));
        return orders.map((o: any) => ({
          ...o,
          // Normalize both the plain order shape and the view shape.
          id: o.id ?? o.order_id,
          status: o.status ?? o.order_status,
          table_id: o.table_id ?? o.tableId,
          order_number: o.order_number ?? o.orderNumber
        }));
      })
    );
  }

  /**
   * KDS/occupancy helper. It keeps the old call-site signature but reads the
   * documented store-orders endpoint and filters by the requested statuses.
   */
  getKdsOrders(
    storeId: number,
    statuses: string = 'pending,confirmed,preparing'
  ): Observable<RestaurantOrder[]> {
    const allowed = new Set(
      statuses.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
    );
    return this.getStoreOrders(storeId).pipe(
      map(orders => orders.filter(o => allowed.has(String(o.status || '').toLowerCase())))
    );
  }

  /** GET /api/restaurant/orders/{order_id} */
  getOrder(orderId: number): Observable<{ order: RestaurantOrder; items: RestaurantOrderItem[] } | null> {
    return this.http.get<any>(`${this.apiUrl}/orders/${orderId}`).pipe(
      map(res => {
        const data = this.extractData<any>(res, null);
        if (!data) return null;
        const orderObj = data.order || data;
        const itemsArr = data.items || data.order_items || orderObj.items || orderObj.order_items || [];
        return {
          order: orderObj,
          items: itemsArr
        };
      }),
      catchError(() => of(null))
    );
  }

  /** POST /api/restaurant/orders */
  createOrder(order: RestaurantOrder): Observable<{ id: number | null; data: any }> {
    return this.http.post<any>(`${this.apiUrl}/orders`, order).pipe(
      map(res => {
        const data = this.extractData<any>(res, null);
        const id = Number(data?.id ?? data?.order?.id);
        return {
          id: Number.isInteger(id) && id > 0 ? id : null,
          data
        };
      })
    );
  }

  /** POST /api/restaurant/orders/online */
  createOnlineOrder(order: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/orders/online`, order);
  }

  /** PUT /api/restaurant/orders/{order_id} */
  updateOrder(orderId: number, order: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/orders/${orderId}`, order);
  }

  /** DELETE /api/restaurant/orders/{order_id} */
  deleteOrder(orderId: number): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/orders/${orderId}`);
  }

  /** PATCH /api/restaurant/orders/{order_id}/status */
  updateOrderStatus(orderId: number, status: string): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/orders/${orderId}/status`, { status });
  }

  /**
   * POST /api/restaurant/orders/{order_id}/settle
   *
   * Swagger contract: { "pos_transaction_id": <real POS transaction id> }.
   * The POS transaction (and its payment) must be created first through the
   * /api/pos endpoints below. The client never invents a transaction ID.
   */
  settleOrder(orderId: number, settlement: RestaurantSettlementRequest): Observable<RestaurantSettlementResult> {
    return this.http.post<RestaurantSettlementResult>(
      `${this.apiUrl}/orders/${orderId}/settle`,
      settlement
    );
  }

  /** POST /api/pos/transactions - creates the POS transaction header + lines. */
  createPosTransaction(payload: PosTransactionRequest): Observable<PosTransactionResult> {
    return this.http.post<any>(`${this.posApiUrl}/transactions`, payload).pipe(
      map(res => {
        const data = this.extractData<any>(res, null);
        const transaction = data?.transaction ?? data?.pos_transaction ?? data;
        const rawId = transaction?.id
          ?? data?.transaction_id
          ?? data?.pos_transaction_id;
        const id = Number(rawId);
        const transactionNumber = transaction?.transaction_number
          ?? data?.transaction_number
          ?? null;

        return {
          id: Number.isInteger(id) && id > 0 ? id : null,
          transactionNumber: transactionNumber ? String(transactionNumber) : null,
          data
        };
      })
    );
  }

  /** POST /api/pos/payments - records the payment against the POS transaction. */
  addPosPayment(payload: PosPaymentRequest): Observable<any> {
    return this.http.post<any>(`${this.posApiUrl}/payments`, payload);
  }

  /** GET /api/pos/transactions/{id}/payments */
  getPosTransactionPayments(transactionId: number): Observable<any[]> {
    return this.http.get<any>(`${this.posApiUrl}/transactions/${transactionId}/payments`).pipe(
      map(res => {
        const data = this.extractData<any>(res, []);
        if (Array.isArray(data)) return data;
        if (Array.isArray(data?.payments)) return data.payments;
        return [];
      })
    );
  }

  /** GET /api/pos/transactions/{id}/full */
  getPosTransactionFull(transactionId: number): Observable<any> {
    return this.http.get<any>(`${this.posApiUrl}/transactions/${transactionId}/full`).pipe(
      map(res => this.extractData<any>(res, null)),
      catchError(() => of(null))
    );
  }

  /** GET /api/restaurant/order-items/{order_item_id} */
  getOrderItem(orderItemId: number): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/order-items/${orderItemId}`).pipe(
      map(res => this.extractData<any>(res, null)),
      catchError(() => of(null))
    );
  }

  /** PUT /api/restaurant/order-items/{order_item_id} */
  updateOrderItem(orderItemId: number, item: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/order-items/${orderItemId}`, item);
  }

  /** DELETE /api/restaurant/order-items/{order_item_id} */
  deleteOrderItem(orderItemId: number): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/order-items/${orderItemId}`);
  }

  /** ========================================================
   *  6. RECIPES & WASTE LOGS ENDPOINTS
   *  ======================================================== */

  getRecipes(storeId?: number): Observable<any[]> {
    const url = storeId 
      ? `${this.apiUrl}/stores/${storeId}/recipes` 
      : `${this.apiUrl}/recipes`;
    return this.http.get<any>(url).pipe(
      map(res => this.extractData<any[]>(res, [])),
      catchError(() => of([]))
    );
  }

  getRecipe(recipeId: number): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/recipes/${recipeId}`).pipe(
      map(res => this.extractData<any>(res, null)),
      catchError(() => of(null))
    );
  }

  createRecipe(recipe: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/recipes`, recipe);
  }

  updateRecipe(recipeId: number, recipe: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/recipes/${recipeId}`, recipe);
  }

  deleteRecipe(recipeId: number): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/recipes/${recipeId}`);
  }

  addRecipeIngredient(recipeId: number, ingredient: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/recipes/${recipeId}/ingredients`, ingredient);
  }

  getWasteLogs(): Observable<any[]> {
    return this.http.get<any>(`${this.apiUrl}/waste-logs`).pipe(
      map(res => this.extractData<any[]>(res, [])),
         catchError(() => of([]))
    );
  }
  /** GET PRODUCT CATALOG */
  // getProductCatalog(orgId?: number): Observable<any[]> {
  //   const effectiveOrgId = orgId && orgId > 0 ? orgId : this.authService.getOrganizationId();
  //   const base = this.apiUrl.replace('/api/restaurant', '');
  //   return this.http.get<any>(`${base}/api/products/catalog?organization_id=${effectiveOrgId}`).pipe(
  //     map(res => res?.data || res || []),
  //     catchError(() => of([]))
  //   );
  // }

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


  getWasteReport(storeId: number): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/stores/${storeId}/waste-report`).pipe(
      map(res => this.extractData<any>(res, null)),
      catchError(() => of(null))
    );
  }

  getProductCatalog(orgId: number = 1): Observable<any[]> {
    const base = this.apiUrl.replace('/api/restaurant', '');
    return this.http.get<any>(`${base}/api/products/catalog?organization_id=${orgId}`).pipe(
      map(res => this.extractData<any[]>(res, [])),
      catchError(() => of([]))
    );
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


