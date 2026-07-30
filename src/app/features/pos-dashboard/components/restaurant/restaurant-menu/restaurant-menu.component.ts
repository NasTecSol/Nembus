import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { RestaurantApiService, MenuCategory, MenuItem, MenuItemModifier } from '../../../../../core/services/restaurant-api.service';
import { StoreService } from '../../../../../core/services/store.service';
import { ModifierSheetComponent } from '../modifier-sheet/modifier-sheet.component';
import { RestaurantOrderPanelComponent } from '../restaurant-order-panel/restaurant-order-panel.component';
import { AddRestaurantItem, SetOrderType } from '../../../../../core/store/restaurant/restaurant-order.actions';
import { SelectedModifier, RestaurantCartItem } from '../../../../../core/store/restaurant/restaurant-order.model';

import { CartUIService } from '../../../../../core/services/cart-ui.service';

@Component({
  selector: 'app-restaurant-menu',
  standalone: true,
  imports: [CommonModule, FormsModule, ModifierSheetComponent, RestaurantOrderPanelComponent],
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
    return this.menuItems.filter((i: MenuItem) =>
      i.name.toLowerCase().includes(q) ||
      (i.short_name && i.short_name.toLowerCase().includes(q)) ||
      (i.description && i.description.toLowerCase().includes(q))
    );
  }

  onItemClick(item: MenuItem): void {
    if (!item.is_available) return;

    this.restaurantApi.getItemModifiers(item.id).subscribe({
      next: (mods: MenuItemModifier[]) => {
        if (mods && mods.length > 0) {
          this.selectedItemForModifiers = item;
          this.itemModifiers = mods;
          this.showModifierSheet = true;
        } else {
          // Direct add without modifiers
          const basePrice = parseFloat(item.base_price) || 0;
          const cartItem: RestaurantCartItem = {
            id: `${item.id}-${Date.now()}`,
            menuItemId: item.id,
            name: item.name,
            basePrice,
            quantity: 1,
            unitPrice: basePrice,
            subtotal: basePrice,
            selectedModifiers: [],
            notes: ''
          };
          this.store.dispatch(new AddRestaurantItem(cartItem));
        }
      },
      error: () => {
        const basePrice = parseFloat(item.base_price) || 0;
        const cartItem: RestaurantCartItem = {
          id: `${item.id}-${Date.now()}`,
          menuItemId: item.id,
          name: item.name,
          basePrice,
          quantity: 1,
          unitPrice: basePrice,
          subtotal: basePrice,
          selectedModifiers: [],
          notes: ''
        };
        this.store.dispatch(new AddRestaurantItem(cartItem));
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
    const cartItem: RestaurantCartItem = {
      id: `${event.item.id}-${Date.now()}`,
      menuItemId: event.item.id,
      name: event.item.name,
      basePrice: parseFloat(event.item.base_price) || 0,
      quantity: event.quantity,
      unitPrice: event.unitPrice,
      subtotal: event.subtotal,
      selectedModifiers: event.selectedModifiers,
      notes: event.notes
    };

    this.store.dispatch(new AddRestaurantItem(cartItem));
    this.showModifierSheet = false;
    this.selectedItemForModifiers = null;
  }

  onModifierCancelled(): void {
    this.showModifierSheet = false;
    this.selectedItemForModifiers = null;
  }

  backToTables(): void {
    this.router.navigate(['/dashboard/restaurant-tables']);
  }
}
