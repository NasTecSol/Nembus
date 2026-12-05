import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { ToastrService } from 'ngx-toastr';
import { TranslateService, TranslateModule } from '@ngx-translate/core';
import { RestaurantApiService, MenuCategory, MenuItem, MenuItemModifier, MenuModifierGroup, ComboComponent, MenuItemDetails } from '../../../../../core/services/restaurant-api.service';
import { Subscription } from 'rxjs';
import { StoreService } from '../../../../../core/services/store.service';
import { ModifierSheetComponent } from '../modifier-sheet/modifier-sheet.component';
import { RestaurantOrderPanelComponent } from '../restaurant-order-panel/restaurant-order-panel.component';
import { AddRestaurantItem, SetOrderType } from '../../../../../core/store/restaurant/restaurant-order.actions';
import { SelectedModifier, RestaurantCartItem, SelectedComboComponent } from '../../../../../core/store/restaurant/restaurant-order.model';
import { CashierSessionService } from '../../../../../core/services/cashier-session.service';
import { HeaderService } from '../../../../../core/services/header.service';
import { RestaurantOrderState } from '../../../../../core/store/restaurant/restaurant-order.state';

@Component({
  selector: 'app-restaurant-menu',
  standalone: true,
  imports: [CommonModule, FormsModule, ModifierSheetComponent, RestaurantOrderPanelComponent, TranslateModule],
  templateUrl: './restaurant-menu.component.html'
})
export class RestaurantMenuComponent implements OnInit, OnDestroy {
  public categories: MenuCategory[] = [];
  public selectedCategory: number = 0; // 0 = All
  public menuItems: MenuItem[] = [];
  public searchQuery: string = '';
  public isLoading: boolean = true;
  public storeId: number = 0;
  public isCartVisible: boolean = true;
  private storeSub?: Subscription;

  // Modifier sheet state
  public showModifierSheet: boolean = false;
  public selectedItemForModifiers: MenuItemDetails | MenuItem | null = null;
  public itemModifierGroups: MenuModifierGroup[] = [];
  public itemComboComponents: ComboComponent[] = [];
  public itemModifiers: MenuItemModifier[] = [];

  constructor(
    private restaurantApi: RestaurantApiService,
    private storeService: StoreService,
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

    this.route.queryParams.subscribe(params => {
      if (params['type'] === 'takeaway') {
        this.store.dispatch(new SetOrderType('takeaway'));
      }
    });

    this.storeSub = this.storeService.storeData$.subscribe((storeData) => {
      if (storeData && storeData.id) {
        this.storeId = storeData.id;
      }
      this.loadCategories();
      this.loadMenuItems();
    });
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
  }

  loadCategories(): void {
    if (!this.storeId) {
      console.error('❌ Cannot load menu categories without a real store ID.');
      return;
    }
    this.restaurantApi.getMenuCategories(this.storeId).subscribe({
      next: (cats: MenuCategory[]) => {
        this.categories = cats;
      },
      error: (err: any) => console.error('Error loading menu categories', err)
    });
  }

  loadMenuItems(catId: number = 0): void {
    this.selectedCategory = catId;
    if (!this.storeId) {
      console.error('❌ Cannot load the menu without a real store ID.');
      this.isLoading = false;
      this.toasty.error('Store is not available. Please reload the page.');
      return;
    }
    this.isLoading = true;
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

  private addRestaurantItemToCart(cartItem: RestaurantCartItem, itemObj: any): void {
    if (!this.sessionService.hasActiveSession()) {
      this.toasty.warning(this.translate.instant('POS.TOAST.START_SESSION_FIRST'));
      this.headerService.requestOpenSessionModal();
      return;
    }

    const currentOrder = this.store.selectSnapshot(RestaurantOrderState.selectOrder);
    if (String(currentOrder?.paymentStatus || '').toLowerCase() === 'paid'
      || String(currentOrder?.status || '').toLowerCase() === 'paid') {
      this.toasty.warning('This order is already paid and awaiting service. It cannot be changed.');
      return;
    }
    if (!currentOrder?.customer?.name && !currentOrder?.customer?.id) {
      this.toasty.warning(this.translate.instant('POS.TOAST.ADD_CUSTOMER_FIRST'));
      this.isCartVisible = true;
      return;
    }

    cartItem.priceListId = cartItem.priceListId ?? this.resolvePriceListId(itemObj);

    // A restaurant order is the single source of truth. No retail cart is created here.
    const existingRestaurantItem = currentOrder.items?.find(i =>
      i.menuItemId === cartItem.menuItemId &&
      JSON.stringify(i.selectedModifiers || []) === JSON.stringify(cartItem.selectedModifiers || []) &&
      JSON.stringify(i.selectedComboComponents || []) === JSON.stringify(cartItem.selectedComboComponents || []) &&
      (i.notes || '').trim() === (cartItem.notes || '').trim()
    );

    if (existingRestaurantItem) {
      const addQty = cartItem.quantity || 1;
      this.store.dispatch(new AddRestaurantItem({
        ...cartItem,
        id: existingRestaurantItem.id,
        quantity: addQty
      }));

      this.isCartVisible = true;
      this.toasty.success(this.translate.instant('POS.TOAST.ADDED_TO_CART', {
        name: cartItem.name,
        quantity: addQty,
        uom: 'Item',
        variant: ''
      }));
      return;
    }

    this.store.dispatch(new AddRestaurantItem({ ...cartItem }));

    this.isCartVisible = true;
    this.toasty.success(this.translate.instant('POS.TOAST.ADDED_TO_CART', {
      name: cartItem.name,
      quantity: cartItem.quantity,
      uom: 'Item',
      variant: ''
    }));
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
      itemType: item.item_type || 'standard',
      productId: this.resolveProductId(item),
      name: itemName,
      basePrice,
      priceListId: this.resolvePriceListId(item),
      isPromotional: this.hasPromotion(item),
      promotionName: item.promotion_name || null,
      discountPercent: item.discount_percent ?? null,
      preparationTimeMin: this.getPreparationTime(item),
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
      error: (err: any) => {
        // Do not silently add an item without its required options.
        console.error(`❌ Could not load modifiers for menu item ${itemId}:`, err);
        this.toasty.error('Could not load this item\'s options. Please try again.');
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
      itemType: event.item.item_type || 'standard',
      productId: this.resolveProductId(event.item),
      name: itemName,
      basePrice: this.getBasePrice(event.item),
      priceListId: this.resolvePriceListId(event.item),
      isPromotional: this.hasPromotion(event.item),
      promotionName: event.item.promotion_name || null,
      discountPercent: event.item.discount_percent ?? null,
      preparationTimeMin: this.getPreparationTime(event.item),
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
    this.isCartVisible = !this.isCartVisible;
  }

  get cartQuantity(): number {
    return this.store.selectSnapshot(RestaurantOrderState.selectOrder)?.totalQuantity || 0;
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

  private resolvePriceListId(item: any): number | undefined {
    const explicitId = Number(item?.price_list_id ?? item?.price_list?.id);
    if (Number.isInteger(explicitId) && explicitId > 0) return explicitId;

    const activeId = Number(this.storeService.getCurrentActivePriceList()?.id);
    if (Number.isInteger(activeId) && activeId > 0) return activeId;

    const priceLists = this.storeService.getStoreData()?.metadata?.price_lists || [];
    const activeLists = Array.isArray(priceLists) ? priceLists.filter((list: any) => list?.is_active !== false) : [];
    const defaultList = activeLists.find((list: any) => list?.is_default);
    const fallbackId = Number(defaultList?.id ?? activeLists[0]?.id);
    return Number.isInteger(fallbackId) && fallbackId > 0 ? fallbackId : undefined;
  }

  /**
   * The POS transaction line needs the inventory product linked to the menu
   * item. Swagger exposes it as `product_id` on the restaurant menu view.
   */
  private resolveProductId(item: any): number | undefined {
    const productId = Number(item?.product_id);
    return Number.isInteger(productId) && productId > 0 ? productId : undefined;
  }

  private getPreparationTime(item: any): number | undefined {
    const minutes = Number(item?.preparation_time_min);
    return Number.isFinite(minutes) && minutes > 0 ? minutes : undefined;
  }

  formatAmount(amount: number | string | null | undefined): string {
    const num = Number(amount) || 0;
    const isAr = this.translate.currentLang === 'ar';
    const currency = isAr ? 'ر.س' : 'SAR';
    return `${num.toFixed(2)} ${currency}`;
  }
}
