import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { ToastrService } from 'ngx-toastr';
import { TranslateService, TranslateModule } from '@ngx-translate/core';
import { RestaurantApiService, MenuCategory, MenuItem, MenuItemModifier, MenuModifierGroup, ComboComponent, MenuItemDetails } from '../../../../../core/services/restaurant-api.service';
import { StoreService } from '../../../../../core/services/store.service';
import { ModifierSheetComponent } from '../modifier-sheet/modifier-sheet.component';
import { RestaurantOrderPanelComponent } from '../restaurant-order-panel/restaurant-order-panel.component';
import { AddRestaurantItem, SetOrderType } from '../../../../../core/store/restaurant/restaurant-order.actions';
import { SelectedModifier, RestaurantCartItem, SelectedComboComponent } from '../../../../../core/store/restaurant/restaurant-order.model';
import { CartUIService } from '../../../../../core/services/cart-ui.service';
import { CartApiService } from '../../../../../core/services/cart-api.service';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';
import { HeaderService } from '../../../../../core/services/header.service';
import { SetCartId, AddItem } from '../../../../../core/store/cart/cart.actions';
import { CartState } from '../../../../../core/store/cart/cart.state';
import { RestaurantOrderState } from '../../../../../core/store/restaurant/restaurant-order.state';

@Component({
  selector: 'app-restaurant-menu',
  standalone: true,
  imports: [CommonModule, FormsModule, ModifierSheetComponent, RestaurantOrderPanelComponent, TranslateModule],
  templateUrl: './restaurant-menu.component.html'
})
export class RestaurantMenuComponent implements OnInit {
  public categories: MenuCategory[] = [];
  public selectedCategory: number = 0; // 0 = All
  public menuItems: MenuItem[] = [];
  public searchQuery: string = '';
  public isLoading: boolean = true;
  public storeId: number = 1;
  public isCartVisible: boolean = true;

  // Modifier sheet state
  public showModifierSheet: boolean = false;
  public selectedItemForModifiers: MenuItemDetails | MenuItem | null = null;
  public itemModifierGroups: MenuModifierGroup[] = [];
  public itemComboComponents: ComboComponent[] = [];
  public itemModifiers: MenuItemModifier[] = [];

  constructor(
    private restaurantApi: RestaurantApiService,
    private storeService: StoreService,
    private cartUIService: CartUIService,
    private cartApi: CartApiService,
    private sessionService: CashierSessionService,
    private headerService: HeaderService,
    private toasty: ToastrService,
    private translate: TranslateService,
    private route: ActivatedRoute,
    private router: Router,
    private store: Store
  ) {}

  ngOnInit(): void {
    const storeData = this.storeService.getStoreData();
    if (storeData && storeData.id) {
      this.storeId = storeData.id;
    }

    this.cartUIService.cartVisible$.subscribe(visible => {
      this.isCartVisible = visible;
    });
    this.cartUIService.showCart();

    // Sync cart from backend immediately on page load if one is active
    const activeCartId = this.store.selectSnapshot(CartState.selectCart)?.cartId;
    if (activeCartId) {
      this.cartApi.scheduleCartRefresh(activeCartId, this.store);
    }

    this.route.queryParams.subscribe(params => {
      if (params['type'] === 'takeaway') {
        this.store.dispatch(new SetOrderType('takeaway'));
      }
    });

    this.loadCategories();
    this.loadMenuItems();
  }

  loadCategories(): void {
    this.restaurantApi.getMenuCategories(this.storeId).subscribe({
      next: (cats: MenuCategory[]) => {
        this.categories = cats;
      },
      error: (err: any) => console.error('Error loading menu categories', err)
    });
  }

  loadMenuItems(catId: number = 0): void {
    this.isLoading = true;
    this.selectedCategory = catId;
    this.restaurantApi.getStoreMenu(this.storeId, catId > 0 ? catId : undefined).subscribe({
      next: (items: MenuItem[]) => {
        this.menuItems = items;
        this.isLoading = false;
      },
      error: (err: any) => {
        console.error('Error loading menu items', err);
        this.isLoading = false;
      }
    });
  }

  get filteredItems(): MenuItem[] {
    if (!this.searchQuery.trim()) {
      return this.menuItems;
    }
    const q = this.searchQuery.toLowerCase();
    return this.menuItems.filter((i: any) =>
      (i.name || i.item_name || '').toLowerCase().includes(q) ||
      (i.short_name && i.short_name.toLowerCase().includes(q)) ||
      (i.description && i.description.toLowerCase().includes(q))
    );
  }

  private async addRestaurantItemToCart(cartItem: RestaurantCartItem, itemObj: any): Promise<void> {
    if (!this.sessionService.hasActiveSession()) {
      this.toasty.warning(this.translate.instant('POS.TOAST.START_SESSION_FIRST'));
      this.headerService.requestOpenSessionModal();
      return;
    }

    const customer = this.store.selectSnapshot(RestaurantOrderState.selectOrder)?.customer;
    if (!customer?.name) {
      this.toasty.warning(this.translate.instant('POS.TOAST.ADD_CUSTOMER_FIRST'));
      this.cartUIService.showCart();
      return;
    }

    let cartId = this.store.selectSnapshot(CartState.selectCart)?.cartId;

    if (!cartId) {
      try {
        cartId = await this.cartApi.createCart({
          name: customer.name,
          phone: customer.mobileNo || '',
          email: customer.email || '',
          customerId: customer.id ?? null
        });
        if (cartId) {
          this.store.dispatch(new SetCartId(cartId));
        }
      } catch (err: any) {
        console.error('❌ Failed to create cart:', err);
        this.toasty.error(this.translate.instant('POS.TOAST.FAIL_CREATE_CART'));
        return;
      }
    }

    cartItem.priceListId = cartItem.priceListId || this.resolvePriceListId(itemObj);

    // Check if identical item already exists in current order/cart
    const currentOrder = this.store.selectSnapshot(RestaurantOrderState.selectOrder);
    const existingRestaurantItem = currentOrder?.items?.find(i =>
      i.menuItemId === cartItem.menuItemId &&
      JSON.stringify(i.selectedModifiers || []) === JSON.stringify(cartItem.selectedModifiers || []) &&
      JSON.stringify(i.selectedComboComponents || []) === JSON.stringify(cartItem.selectedComboComponents || []) &&
      (i.notes || '').trim() === (cartItem.notes || '').trim()
    );

    const currentCart = this.store.selectSnapshot(CartState.selectCart);
    const existingCartItem = currentCart?.items?.find(i =>
      (existingRestaurantItem && i.id === existingRestaurantItem.id) ||
      (i.menuItemId === cartItem.menuItemId &&
       JSON.stringify(i.selectedModifiers || []) === JSON.stringify(cartItem.selectedModifiers || []) &&
       JSON.stringify(i.selectedComboComponents || []) === JSON.stringify(cartItem.selectedComboComponents || []) &&
       (i.notes || '').trim() === (cartItem.notes || '').trim())
    );

    if (existingRestaurantItem || existingCartItem) {
      const targetId = existingRestaurantItem?.id || existingCartItem?.id;
      const cartItemId = existingRestaurantItem?.cartItemId || existingCartItem?.cartItemId;
      const addQty = cartItem.quantity || 1;

      // Update backend via delta_quantity
      if (cartId && cartItemId) {
        try {
          await this.cartApi.updateCartItemQuantity(cartItemId, addQty);
          this.cartApi.scheduleCartRefresh(cartId, this.store);
        } catch (err: any) {
          console.error('❌ Failed to update item quantity in cart API:', err);
        }
      }

      // Update both NGXS states
      this.store.dispatch(new AddRestaurantItem({
        ...cartItem,
        id: targetId,
        cartItemId: cartItemId || undefined,
        quantity: addQty
      }));

      this.store.dispatch(new AddItem({
        id: targetId,
        name: cartItem.name,
        price: cartItem.unitPrice,
        quantity: addQty,
        cartItemId: cartItemId || undefined,
        selectedModifiers: cartItem.selectedModifiers,
        selectedComboComponents: cartItem.selectedComboComponents,
        notes: cartItem.notes,
        menuItemId: cartItem.menuItemId,
        priceListId: cartItem.priceListId,
        isPromotional: cartItem.isPromotional,
        promotionName: cartItem.promotionName,
        discountPercent: cartItem.discountPercent
      }));

      this.cartUIService.showCart();
      this.toasty.success(this.translate.instant('POS.TOAST.ADDED_TO_CART', { quantity: addQty, uom: 'Item', variant: '' }));
      return;
    }

    let backendItemId: string | null = null;
    if (cartId) {
      try {
        const productId = itemObj.product_id || itemObj.id || itemObj.menu_item_id;
        backendItemId = await this.cartApi.addItemToCart(cartId, {
          product_id: productId,
          quantity: cartItem.quantity,
          uom_id: 1,
          price_list_id: cartItem.priceListId
        });
      } catch (err: any) {
        console.error('❌ Failed to add item to cart API:', err);
        this.toasty.error(this.translate.instant('POS.TOAST.FAIL_SYNC'));
      }
    }

    const finalCartItem: RestaurantCartItem = {
      ...cartItem,
      cartItemId: backendItemId || undefined
    };

    // 1. Dispatch locally to NGXS RestaurantOrderState so UI updates instantly
    this.store.dispatch(new AddRestaurantItem(finalCartItem));

    // 2. Dispatch to unified CartState for checkout & printing compatibility
    this.store.dispatch(new AddItem({
      id: finalCartItem.id,
      name: finalCartItem.name,
      price: finalCartItem.unitPrice,
      quantity: finalCartItem.quantity,
      cartItemId: finalCartItem.cartItemId,
      selectedModifiers: finalCartItem.selectedModifiers,
      selectedComboComponents: finalCartItem.selectedComboComponents,
      notes: finalCartItem.notes,
      menuItemId: finalCartItem.menuItemId,
      priceListId: finalCartItem.priceListId,
      isPromotional: finalCartItem.isPromotional,
      promotionName: finalCartItem.promotionName,
      discountPercent: finalCartItem.discountPercent
    }));

    // Auto-open cart sidebar on item addition
    this.cartUIService.showCart();

    if (cartId) {
      this.toasty.success(this.translate.instant('POS.TOAST.ADDED_TO_CART', { quantity: finalCartItem.quantity, uom: 'Item', variant: '' }));
      await this.cartApi.scheduleCartRefresh(cartId, this.store);
      await this.cartApi.getCart(cartId);
    }
  }

  onItemClick(item: any): void {
    if (!item.is_available) return;

    const itemId = item.id ?? item.menu_item_id;
    const itemName = item.name || item.item_name || item.short_name || 'Item';
    const basePrice = this.getBasePrice(item);
    const unitPrice = this.getEffectivePrice(item);

    const cartItem: RestaurantCartItem = {
      id: `${itemId}-${Date.now()}`,
      menuItemId: itemId,
      name: itemName,
      basePrice,
      priceListId: this.resolvePriceListId(item),
      isPromotional: this.hasPromotion(item),
      promotionName: item.promotion_name || null,
      discountPercent: item.discount_percent ?? null,
      quantity: 1,
      unitPrice,
      subtotal: unitPrice,
      selectedModifiers: [],
      notes: ''
    };

    // If item explicitly has 0 active modifiers and is standard item without combos, fast-path
    if (item.item_type !== 'combo' && (item.active_modifier_count === 0 || (item.modifiers && item.modifiers.length === 0))) {
      this.addRestaurantItemToCart(cartItem, item);
      return;
    }

    // Use the old call of modifier (GET /api/restaurant/menu-items/{item_id}/modifiers)
    // then fetch group details via GET /api/restaurant/menu-modifier-groups/{id}
    this.restaurantApi.getItemModifiersWithGroupDetails(itemId, this.storeId).subscribe({
      next: (result) => {
        const hasModGroups = result.groups && result.groups.some(g => g.modifiers && g.modifiers.length > 0);
        const hasCombos = result.combo_components && result.combo_components.length > 0;
        const hasFlatMods = result.modifiers && result.modifiers.length > 0;

        if (hasModGroups || hasCombos || hasFlatMods) {
          this.selectedItemForModifiers = item;
          this.itemModifierGroups = result.groups || [];
          this.itemComboComponents = result.combo_components || [];
          this.itemModifiers = result.modifiers || [];
          this.showModifierSheet = true;
        } else {
          this.addRestaurantItemToCart(cartItem, item);
        }
      },
      error: () => {
        this.addRestaurantItemToCart(cartItem, item);
      }
    });
  }

  onModifierConfirmed(event: {
    item: MenuItem;
    selectedModifiers: SelectedModifier[];
    selectedComboComponents?: SelectedComboComponent[];
    quantity: number;
    notes: string;
    unitPrice: number;
    subtotal: number;
  }): void {
    const itemId = event.item.id ?? (event.item as any).menu_item_id;
    const itemName = event.item.name || (event.item as any).item_name || (event.item as any).short_name || 'Item';

    const cartItem: RestaurantCartItem = {
      id: `${itemId}-${Date.now()}`,
      menuItemId: itemId,
      name: itemName,
      basePrice: this.getBasePrice(event.item),
      priceListId: this.resolvePriceListId(event.item),
      isPromotional: this.hasPromotion(event.item),
      promotionName: event.item.promotion_name || null,
      discountPercent: event.item.discount_percent ?? null,
      quantity: event.quantity,
      unitPrice: event.unitPrice,
      subtotal: event.subtotal,
      selectedModifiers: event.selectedModifiers,
      selectedComboComponents: event.selectedComboComponents,
      notes: event.notes
    };

    this.addRestaurantItemToCart(cartItem, event.item);
    this.showModifierSheet = false;
    this.selectedItemForModifiers = null;
    this.itemModifierGroups = [];
    this.itemComboComponents = [];
    this.itemModifiers = [];
  }

  onModifierCancelled(): void {
    this.showModifierSheet = false;
    this.selectedItemForModifiers = null;
    this.itemModifierGroups = [];
    this.itemComboComponents = [];
    this.itemModifiers = [];
  }

  toggleCart(): void {
    this.cartUIService.toggleCart();
  }

  get cartQuantity(): number {
    return this.store.selectSnapshot(CartState.selectCart)?.totalQuantity || 0;
  }

  backToTables(): void {
    this.router.navigate(['/dashboard/restaurant-tables']);
  }

  getBasePrice(item: MenuItem | null | undefined): number {
    const price = Number(item?.base_price);
    return Number.isFinite(price) && price >= 0 ? price : 0;
  }

  getEffectivePrice(item: MenuItem | null | undefined): number {
    const basePrice = this.getBasePrice(item);
    const effectivePrice = Number(item?.effective_price);
    const promoPrice = Number(item?.promo_price);
    if (this.hasPromotion(item)) {
      if (Number.isFinite(effectivePrice) && effectivePrice > 0) return effectivePrice;
      if (Number.isFinite(promoPrice) && promoPrice > 0) return promoPrice;
    }
    return basePrice;
  }

  hasPromotion(item: MenuItem | null | undefined): boolean {
    if (!item) return false;
    const basePrice = this.getBasePrice(item);
    const effectivePrice = Number(item.effective_price);
    const promoPrice = Number(item.promo_price);
    return item.has_promotion === true ||
      (Number.isFinite(effectivePrice) && effectivePrice > 0 && effectivePrice < basePrice) ||
      (Number.isFinite(promoPrice) && promoPrice > 0 && promoPrice < basePrice);
  }

  private resolvePriceListId(item: any): number {
    const explicitId = Number(item?.price_list_id ?? item?.price_list?.id);
    if (Number.isInteger(explicitId) && explicitId > 0) return explicitId;

    const activeId = Number(this.storeService.getCurrentActivePriceList()?.id);
    if (Number.isInteger(activeId) && activeId > 0) return activeId;

    const priceLists = this.storeService.getStoreData()?.metadata?.price_lists || [];
    const activeLists = Array.isArray(priceLists) ? priceLists.filter((list: any) => list?.is_active !== false) : [];
    const defaultList = activeLists.find((list: any) => list?.is_default);
    const fallbackId = Number(defaultList?.id ?? activeLists[0]?.id);
    return Number.isInteger(fallbackId) && fallbackId > 0 ? fallbackId : 1;
  }

  formatAmount(amount: number | string | null | undefined): string {
    const num = Number(amount) || 0;
    const isAr = this.translate.currentLang === 'ar';
    const currency = isAr ? 'ر.س' : 'SAR';
    return `${num.toFixed(2)} ${currency}`;
  }
}
