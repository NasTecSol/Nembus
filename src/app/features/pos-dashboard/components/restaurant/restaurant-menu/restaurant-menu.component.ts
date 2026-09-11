import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { ToastrService } from 'ngx-toastr';
import { TranslateService, TranslateModule } from '@ngx-translate/core';
import { RestaurantApiService, MenuCategory, MenuItem, MenuItemModifier } from '../../../../../core/services/restaurant-api.service';
import { StoreService } from '../../../../../core/services/store.service';
import { ModifierSheetComponent } from '../modifier-sheet/modifier-sheet.component';
import { RestaurantOrderPanelComponent } from '../restaurant-order-panel/restaurant-order-panel.component';
import { AddRestaurantItem, SetOrderType } from '../../../../../core/store/restaurant/restaurant-order.actions';
import { SelectedModifier, RestaurantCartItem } from '../../../../../core/store/restaurant/restaurant-order.model';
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
  public selectedItemForModifiers: MenuItem | null = null;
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

    let backendItemId: string | null = null;
    if (cartId) {
      try {
        const productId = itemObj.product_id || itemObj.id || itemObj.menu_item_id;
        backendItemId = await this.cartApi.addItemToCart(cartId, {
          product_id: productId,
          quantity: cartItem.quantity,
          uom_id: 1,
          price_list_id: 1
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
      notes: finalCartItem.notes,
      menuItemId: finalCartItem.menuItemId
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
    const basePrice = typeof item.base_price === 'number' ? item.base_price : parseFloat(item.base_price) || 0;

    const cartItem: RestaurantCartItem = {
      id: `${itemId}-${Date.now()}`,
      menuItemId: itemId,
      name: itemName,
      basePrice,
      quantity: 1,
      unitPrice: basePrice,
      subtotal: basePrice,
      selectedModifiers: [],
      notes: ''
    };

    // If item explicitly has 0 active modifiers, bypass API call & add directly to cart
    if (item.active_modifier_count === 0 || (item.modifiers && item.modifiers.length === 0)) {
      this.addRestaurantItemToCart(cartItem, item);
      return;
    }

    // Only fetch modifiers from API if item might have active modifiers
    this.restaurantApi.getItemModifiers(itemId).subscribe({
      next: (mods: MenuItemModifier[]) => {
        if (mods && mods.length > 0) {
          this.selectedItemForModifiers = item;
          this.itemModifiers = mods;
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
      basePrice: parseFloat(event.item.base_price) || 0,
      quantity: event.quantity,
      unitPrice: event.unitPrice,
      subtotal: event.subtotal,
      selectedModifiers: event.selectedModifiers,
      notes: event.notes
    };

    this.addRestaurantItemToCart(cartItem, event.item);
    this.showModifierSheet = false;
    this.selectedItemForModifiers = null;
  }

  onModifierCancelled(): void {
    this.showModifierSheet = false;
    this.selectedItemForModifiers = null;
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

  formatAmount(amount: number | string | null | undefined): string {
    const num = Number(amount) || 0;
    const isAr = this.translate.currentLang === 'ar';
    const currency = isAr ? 'ر.س' : 'SAR';
    return `${num.toFixed(2)} ${currency}`;
  }
}
