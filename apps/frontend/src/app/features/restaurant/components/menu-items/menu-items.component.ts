import { Component, OnInit, OnDestroy, inject } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { forkJoin, of, Subscription } from "rxjs";
import { catchError } from "rxjs/operators";
import { RestaurantApiService, MenuCategory } from "../../../../core/services/restaurant-api.service";
import { StoreService } from "../../../../core/services/store.service";
import { AuthService } from "../../../../core/services/auth.service";
import { CurrencyService } from "../../../../core/services/currency.service";

export interface Modifiers {
  id: number;
  menu_item_id?: number;
  modifier_name: string;
  modifier_type?: string;
  price_adjustment?: number | string;
  is_active?: boolean;
  display_order?: number;
  metadata?: any;
  created_at?: string;
}

export interface ComboModifierGroup {
  id?: number;
  store_id?: number;
  name: string;
  code?: string;
  selection_type?: string;
  min_selections?: number;
  max_selections?: number;
  is_active?: boolean;
  display_order?: number;
  modifiers?: Modifiers[];
}

export interface ComboComponentItem {
  id?: number;
  store_id?: number;
  menu_category_id?: number;
  recipe_id?: number | null;
  name: string;
  short_name?: string;
  description?: string | null;
  image_url?: string | null;
  base_price?: string | number;
  cost_price?: string | number | null;
  preparation_time_min?: number;
  is_available?: boolean;
  is_active?: boolean;
  display_order?: number;
  item_type?: 'standard' | 'combo' | string;
  modifier_groups?: ComboModifierGroup[];
  modifiers?: Modifiers[];
}

export interface ComboGroupConfig {
  min_selection: number;
  max_selection: number;
  price_adjustment: string | number;
  display_order: number;
}

// Component choice item within a combo group
export interface ComboComponent {
  id?: number;
  parent_menu_item_id?: number;
  component_menu_item_id: number;
  group_name: string;          // e.g. "Included Items", "Main Dish", "Beverage"
  min_selection: number;       // e.g. 1
  max_selection: number;       // e.g. 1
  price_adjustment: string | number;    // e.g. "0" or "0.00"
  display_order: number;
  group_display_order?: number;
  
  // Nested component item details from backend
  component_item?: ComboComponentItem;

  selected_modifier_ids?: number[];
  selected_modifiers?: Modifiers[];
  metadata?: string | any;

  // Flattened / helper properties for UI
  component_name?: string;
  component_base_price?: string;
  component_image_url?: string;
  component_is_available?: boolean;
}

// Menu Item Model
export interface MenuItem {
  // Identifiers
  id?: number;
  menu_item_id?: number;
  store_id?: number;

  // Name & Descriptions
  name: string;
  item_name?: string;
  short_name?: string;
  shortName?: string;
  description?: string | null;
  image_url?: string | null;
  imageUrl?: string | null;

  // Pricing & Prep
  base_price?: string | number;
  price: number;
  cost_price?: string | number | null;
  costPrice?: number;
  margin_percent?: number | null;
  preparation_time_min?: number;
  prepTime: number; // in minutes

  // Status & Ordering
  is_available?: boolean;
  inStock: boolean; // Mapped to "Available"
  is_active?: boolean;
  isActive: boolean; // Mapped to "Active"
  display_order?: number;

  // Category
  category_id?: number;
  menu_category_id?: number;
  category?: string;
  category_name?: string;
  category_code?: string;
  category_display_order?: number;
  category_image_url?: string | null;
  parent_category_id?: number | null;
  parent_category_name?: string | null;

  // Recipe & Product
  product_id?: number | null;
  productId?: number;
  product_sku?: string | null;
  productName?: string;
  product_variant_id?: number | null;
  productVariantId?: number;
  product_variant_name?: string | null;
  variant_name?: string | null;
  recipe_id?: number | null;
  recipeId?: number;
  recipe_name?: string | null;
  recipeName?: string;
  recipe_yield?: number | null;

  // Tax
  tax_category_id?: number | null;
  taxCategory?: string;
  tax_rate?: number | null;
  tax_is_inclusive?: boolean;

  // Combo, Modifiers & Metadata
  item_type: 'standard' | 'combo';
  active_modifier_count?: number;
  modifiers?: Modifiers[];
  combo_components?: ComboComponent[];
  item_metadata?: any;
  metadata?: string | any;
}

interface TaxCategory {
  id: number;
  name: string;
}

interface ProductVariant {
  id: number;
  name: string;
  sku?: string;
  price?: number;
}

interface ProductReference {
  id: number;
  name: string;
  sku?: string;
  price?: number;
  variants?: ProductVariant[];
}

interface RecipeReference {
  id: number;
  name: string;
  costPrice?: number;
  basePrice?: number;
  prepTime?: number;
  raw?: any;
}

@Component({
  selector: "app-menu-items",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./menu-items.component.html",
})
export class MenuItemsComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  // Navigation & Page State
  public showForm: boolean = false;
  public isEditing: boolean = false;

  // Search, Filter, Sort
  public searchTerm: string = "";
  public activeTab: string = "All Items";
  public tabs: string[] = ["All Items"];
  public sortBy: string = "newest";

  // Pagination
  public currentPage: number = 1;
  public pageSize: number = 20;

  // Database lists
  public menuItems: MenuItem[] = [];
  public categories: MenuCategory[] = [];
  
  public taxCategories: TaxCategory[] = [
    { id: 1, name: "Standard VAT (15%)" },
    { id: 2, name: "Zero Rated (0%)" },
    { id: 3, name: "Exempt VAT (0%)" }
  ];

  public productsList: ProductReference[] = [
    {
      id: 101,
      name: "Truffle Pasta Package",
      sku: "PRD-TRF-001",
      price: 15.00,
      variants: [
        { id: 1001, name: "500g Box", sku: "TRF-500G", price: 15.00 },
        { id: 1002, name: "1kg Family Pack", sku: "TRF-1KG", price: 28.00 }
      ]
    },
    {
      id: 102,
      name: "San Marzano Pizza Sauce",
      sku: "PRD-PIZ-002",
      price: 8.50,
      variants: [
        { id: 1003, name: "Can 400g", sku: "SAUCE-400", price: 8.50 },
        { id: 1004, name: "Can 800g", sku: "SAUCE-800", price: 14.00 }
      ]
    },
    {
      id: 103,
      name: "Angus Beef Patty",
      sku: "PRD-BEEF-003",
      price: 12.00,
      variants: [
        { id: 1005, name: "Single Patty (150g)", sku: "BEEF-150", price: 12.00 },
        { id: 1006, name: "Double Patty (300g)", sku: "BEEF-300", price: 20.00 }
      ]
    },
    {
      id: 104,
      name: "Tiger Prawns Frozen",
      sku: "PRD-PRW-004",
      price: 25.00,
      variants: []
    }
  ];

  public recipesList: RecipeReference[] = [
    {
      id: 201,
      name: "Classic Margherita Pizza Recipe",
      costPrice: 4.5,
      basePrice: 12.99,
      prepTime: 15,
      raw: {
        cost_per_portion: 4.5,
        estimated_margin: 8.49,
        metadata: { cost_per_portion: 4.5, estimated_margin: 8.49 }
      }
    },
    {
      id: 202,
      name: "Truffle Parmesan Fries Recipe",
      costPrice: 2.2,
      basePrice: 6.99,
      prepTime: 10,
      raw: {
        cost_per_portion: 2.2,
        estimated_margin: 4.79,
        metadata: { cost_per_portion: 2.2, estimated_margin: 4.79 }
      }
    },
    {
      id: 203,
      name: "Spicy Chicken Burger Recipe",
      costPrice: 3.8,
      basePrice: 10.99,
      prepTime: 12,
      raw: {
        cost_per_portion: 3.8,
        estimated_margin: 7.19,
        metadata: { cost_per_portion: 3.8, estimated_margin: 7.19 }
      }
    },
    {
      id: 204,
      name: "Garlic Butter Shrimp Pasta Recipe",
      costPrice: 5.5,
      basePrice: 14.99,
      prepTime: 18,
      raw: {
        cost_per_portion: 5.5,
        estimated_margin: 9.49,
        metadata: { cost_per_portion: 5.5, estimated_margin: 9.49 }
      }
    },
    {
      id: 205,
      name: "Chocolate Lava Decadence Recipe",
      costPrice: 2.5,
      basePrice: 7.99,
      prepTime: 8,
      raw: {
        cost_per_portion: 2.5,
        estimated_margin: 5.49,
        metadata: { cost_per_portion: 2.5, estimated_margin: 5.49 }
      }
    }
  ];

  // Working Form fields
  public selectedItem: MenuItem | null = null;
  public formItemType: 'standard' | 'combo' = 'standard';
  public isLoadingDetails: boolean = false;
  public isSaving: boolean = false;
  public formName: string = "";
  public formShortName: string = "";
  public formDescription: string = "";
  public formMenuCategoryId: number = 1;
  public formTaxCategoryId: number = 1;
  public formPrice: number = 0;
  public formCostPrice: number = 0;
  public formPrepTime: number = 15;
  public formRecipeId: number = 0;
  public formProductId: number = 0;
  public formProductVariantId: number = 0;
  public formInStock: boolean = true;
  public formIsActive: boolean = true;
  public formDisplayOrder: number = 1;

  // Combo Components configuration
  public comboComponents: ComboComponent[] = [];
  public newCompMenuItemId: number = 0;
  public newCompGroupName: string = "Main Dish";
  public newCompMinSelection: number = 1;
  public newCompMaxSelection: number = 1;
  public newCompPriceAdjustment: number = 0;
  public newCompDisplayOrder: number = 1;
  public commonGroupNames: string[] = ["Included Items", "Main Dish", "Side", "Beverage", "Dessert", "Appetizer"];
  
  // Modifiers
  public itemModifiersMap: { [itemId: number]: any[] } = {};
  public newCompSelectedModifierIds: number[] = [];

  // Filtered lists
  public filteredItems: MenuItem[] = [];
  public paginatedItems: MenuItem[] = [];
  
  // Store & Organization ID from localStorage / StoreService / AuthService
  public storeId: number = 8;
  public organizationId: number = 1;
  private storeSub?: Subscription;

  constructor(
    private restaurantService: RestaurantApiService,
    private storeService: StoreService,
    private authService: AuthService
  ) {}

  ngOnInit(): void {
    this.organizationId = this.authService.getOrganizationId();
    this.storeSub = this.storeService.storeData$.subscribe((store) => {
      if (store && store.id) {
        this.storeId = Number(store.id);
        this.organizationId = (store as any).organization_id || this.authService.getOrganizationId();
      } else {
        const storedStoreId = localStorage.getItem("store_id");
        this.storeId = storedStoreId ? parseInt(storedStoreId, 10) : 8;

        try {
          const storeDataStr = localStorage.getItem("store_data");
          if (storeDataStr) {
            const storeData = JSON.parse(storeDataStr);
            this.organizationId = storeData.organization_id || this.authService.getOrganizationId();
          } else {
            this.organizationId = this.authService.getOrganizationId();
          }
        } catch (e) {
          this.organizationId = this.authService.getOrganizationId();
        }
      }

      this.loadData();
    });
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
  }

  loadData(): void {
    // 1. Fetch recipes & products catalog in parallel using searchMasterProductCatalog
    forkJoin({
      recipes: this.restaurantService.getRecipes(this.storeId).pipe(catchError(() => of([]))),
      products: this.restaurantService.searchMasterProductCatalog(this.organizationId, "").pipe(catchError(() => of([])))
    }).subscribe({
      next: ({ recipes, products }) => {
        if (recipes && recipes.length > 0) {
          this.recipesList = recipes.map((r: any) => {
            let metaObj: any = null;
            if (r.metadata) {
              if (typeof r.metadata === 'string') {
                try {
                  metaObj = JSON.parse(r.metadata);
                } catch (e) {
                  metaObj = null;
                }
              } else if (typeof r.metadata === 'object') {
                metaObj = r.metadata;
              }
            }

            const costPerPortion = Number(metaObj?.cost_per_portion ?? r.cost_per_portion ?? r.cost ?? 0);
            const estimatedMargin = Number(metaObj?.estimated_margin ?? r.estimated_margin ?? 0);
            const basePrice = (costPerPortion + estimatedMargin) > 0
              ? Number((costPerPortion + estimatedMargin).toFixed(2))
              : (Number(r.price) || 0);

            return {
              id: Number(r.id),
              name: r.recipe_name || r.name || `Recipe #${r.id}`,
              costPrice: costPerPortion,
              basePrice: basePrice,
              prepTime: r.preparation_time_min ? Number(r.preparation_time_min) : undefined,
              raw: r
            };
          });
        }

        if (products && products.length > 0) {
          this.productsList = products.map((p: any) => {
            const rawId = p.id ?? p.product_id ?? p.productId ?? 0;
            const rawVariants = Array.isArray(p.variants) ? p.variants : (p.product_variants || []);
            const variants: ProductVariant[] = rawVariants.map((v: any) => {
              const vId = Number(v.id ?? v.variant_id ?? v.product_variant_id ?? 0);
              return {
                id: vId,
                name: (v.variant_name || v.name || v.sku || `Variant #${vId}`).trim(),
                sku: (v.variant_sku || v.sku || "").trim(),
                price: parseFloat(v.cost_price || v.cost || v.effective_price || v.price || 0) || 0
              };
            });

            return {
              id: Number(rawId),
              name: (p.product_name || p.name || `Product #${rawId}`).trim(),
              sku: (p.sku || p.product_sku || "").trim(),
              price: parseFloat(p.cost_price || p.cost || p.effective_price || p.price || 0) || 0,
              variants: variants
            };
          });
        }

        this.loadCategoriesAndItems();
      },
      error: (err) => {
        console.error("Error loading reference data", err);
        this.loadCategoriesAndItems();
      }
    });
  }

  loadCategoriesAndItems(): void {
    // 2. Fetch categories
    this.restaurantService.getMenuCategories(this.storeId).subscribe({
      next: (cats) => {
        this.categories = cats;
        this.tabs = ["All Items", "Combo Deals", ...cats.map(c => c.name)];
        
        // Default form category to first category if available
        if (cats.length > 0) {
          this.formMenuCategoryId = cats[0].id;
        }

        // 3. Fetch menu items
        this.loadMenuItems();
      },
      error: (err) => {
        console.error("Error loading categories", err);
        this.loadMenuItems();
      }
    });
  }

  loadMenuItems(): void {
    this.restaurantService.getStoreMenu(this.storeId).subscribe({
      next: (items: any[]) => {
        // Map backend MenuItem structure to local MenuItem representation
        this.menuItems = items.map((item: any) => {
          const categoryId = item.menu_category_id !== undefined ? item.menu_category_id : item.category_id;
          const categoryObj = this.categories.find(c => c.id === categoryId);
          const categoryName = item.category_name || (categoryObj ? categoryObj.name : "Other");
          const itemType = ((item as any).item_type as 'standard' | 'combo') || 'standard';

          return {
            id: item.id !== undefined ? item.id : (item.menu_item_id || 0),
            menu_item_id: item.menu_item_id !== undefined ? item.menu_item_id : item.id,
            store_id: item.store_id || this.storeId,
            menu_category_id: categoryId,
            category_id: categoryId,
            category_name: categoryName,
            category_code: item.category_code,
            category_display_order: item.category_display_order,
            category_image_url: item.category_image_url,
            parent_category_id: item.parent_category_id,
            parent_category_name: item.parent_category_name,
            product_id: item.product_id ?? null,
            product_sku: item.product_sku ?? null,
            product_variant_id: item.product_variant_id ?? null,
            recipe_id: item.recipe_id ?? null,
            recipe_name: item.recipe_name ?? null,
            recipe_yield: item.recipe_yield ?? null,
            name: item.name || item.item_name || "Untitled Item",
            item_name: item.item_name || item.name || "Untitled Item",
            short_name: item.short_name || item.name || item.item_name || "Untitled Item",
            shortName: item.short_name || item.name || item.item_name || "Untitled Item",
            description: item.description || "",
            image_url: item.image_url,
            imageUrl: item.image_url,
            base_price: item.base_price !== undefined ? String(item.base_price) : "0.00",
            price: typeof item.base_price === 'number' ? item.base_price : (parseFloat(item.base_price as any) || 0),
            cost_price: item.cost_price !== undefined && item.cost_price !== null ? String(item.cost_price) : "0.00",
            costPrice: typeof item.cost_price === 'number' ? item.cost_price : (parseFloat(String(item.cost_price || 0)) || 0),
            margin_percent: item.margin_percent ?? null,
            preparation_time_min: item.preparation_time_min || 15,
            prepTime: item.preparation_time_min || 15,
            tax_category_id: item.tax_category_id ?? null,
            taxCategory: this.getTaxCategoryName(item.tax_category_id || 1),
            tax_rate: item.tax_rate ?? null,
            tax_is_inclusive: item.tax_is_inclusive ?? false,
            is_available: item.is_available !== undefined ? item.is_available : true,
            inStock: item.is_available !== undefined ? item.is_available : true,
            is_active: item.is_active !== undefined ? item.is_active : true,
            isActive: item.is_active !== undefined ? item.is_active : true,
            display_order: item.display_order || 0,
            category: categoryName,
            recipeId: item.recipe_id ?? undefined,
            productId: item.product_id ?? undefined,
            productVariantId: item.product_variant_id ?? undefined,
            recipeName: item.recipe_name || this.getRecipeName(item.recipe_id || 0),
            productName: item.product_sku || this.getProductName(item.product_id || 0, item.product_variant_id || 0),
            item_type: itemType,
            active_modifier_count: item.active_modifier_count ?? 0,
            combo_components: item.combo_components ? item.combo_components.map((comp: any, idx: number) => ({
              id: comp.id || 0,
              parent_menu_item_id: comp.parent_menu_item_id || item.id,
              component_menu_item_id: Number(comp.component_menu_item_id || comp.component_item?.id || 0),
              group_name: comp.group_name || "Included Items",
              min_selection: Number(comp.min_selection ?? 1),
              max_selection: Number(comp.max_selection ?? 1),
              price_adjustment: comp.price_adjustment !== undefined ? String(comp.price_adjustment) : "0",
              display_order: Number(comp.display_order ?? (idx + 1)),
              group_display_order: comp.group_display_order !== undefined ? Number(comp.group_display_order) : undefined,
              component_item: comp.component_item,
              selected_modifier_ids: comp.selected_modifier_ids || [],
              selected_modifiers: comp.selected_modifiers || [],
              metadata: comp.metadata,
              component_name: comp.component_item?.name || comp.component_name || "",
              component_base_price: comp.component_item?.base_price ? parseFloat(String(comp.component_item.base_price)).toFixed(2) : (comp.component_base_price || "0.00"),
              component_image_url: comp.component_item?.image_url || comp.component_image_url || "",
              component_is_available: comp.component_item?.is_available !== undefined ? comp.component_item.is_available : (comp.component_is_available !== undefined ? comp.component_is_available : true)
            })) : [],
            item_metadata: item.item_metadata ?? {},
            metadata: (item as any).metadata || "{}"
          };
        });
        this.refreshList();
      },
      error: (err) => {
        console.error("Error loading menu items", err);
        this.refreshList();
      }
    });
  }

  // Helper mappings
  getCategoryName(id: number): string {
    const cat = this.categories.find(c => c.id === id);
    return cat ? cat.name : "Other";
  }

  getTaxCategoryName(id: number): string {
    const tax = this.taxCategories.find(t => t.id === id);
    return tax ? tax.name : "Standard VAT (15%)";
  }

  getProductName(id: number, variantId?: number | null): string {
    const prod = this.productsList.find(p => p.id === Number(id));
    if (!prod) return "None (Direct)";
    let label = prod.sku ? `${prod.name} (${prod.sku})` : prod.name;
    if (variantId && prod.variants && prod.variants.length > 0) {
      const variant = prod.variants.find(v => v.id === Number(variantId));
      if (variant) {
        label += ` - ${variant.name}`;
      }
    }
    return label;
  }

  get selectedProductVariants(): ProductVariant[] {
    if (!this.formProductId) return [];
    const prod = this.productsList.find(p => p.id === Number(this.formProductId));
    return (prod && prod.variants) ? prod.variants : [];
  }

  onProductSelect(productId: any): void {
    const pId = Number(productId);
    this.formProductId = pId;
    const prod = this.productsList.find(p => p.id === pId);
    if (prod && prod.variants && prod.variants.length > 0) {
      const exists = prod.variants.some(v => v.id === this.formProductVariantId);
      if (!exists) {
        this.formProductVariantId = 0;
      }
    } else {
      this.formProductVariantId = 0;
    }
  }

  onVariantSelect(variantId: any): void {
    this.formProductVariantId = Number(variantId);
  }

  getRecipeName(id: number): string {
    const rec = this.recipesList.find(r => r.id === Number(id));
    return rec ? rec.name : "None (Direct)";
  }

  getMenuItem(id: number): MenuItem | undefined {
    return this.menuItems.find(i => (i.id !== undefined && i.id === Number(id)));
  }

  getMenuItemName(id: number): string {
    const item = this.getMenuItem(id);
    return item ? item.name : `Item #${id}`;
  }

  getComponentItemName(comp: ComboComponent): string {
    if (comp.component_name) return comp.component_name;
    if (comp.component_item?.name) return comp.component_item.name;
    return this.getMenuItemName(comp.component_menu_item_id);
  }

  getComponentTitleWithModifiers(comp: ComboComponent): string {
    const baseName = this.getComponentItemName(comp);
    if (comp.selected_modifiers && comp.selected_modifiers.length > 0) {
      const modNames = comp.selected_modifiers.map(m => m.modifier_name).join(', ');
      return `${baseName} [${modNames}]`;
    }
    return baseName;
  }

  getComponentBasePrice(comp: ComboComponent): string {
    if (comp.component_item?.base_price && parseFloat(String(comp.component_item.base_price)) > 0) {
      return parseFloat(String(comp.component_item.base_price)).toFixed(2);
    }
    const item = this.getMenuItem(comp.component_menu_item_id);
    if (item && item.price > 0) {
      return item.price.toFixed(2);
    }
    if (comp.component_base_price && parseFloat(comp.component_base_price) > 0) {
      return parseFloat(comp.component_base_price).toFixed(2);
    }
    return "0.00";
  }

  parsePrice(val: string | number | undefined): number {
    return parseFloat(String(val || 0)) || 0;
  }

  // Combo Components Configuration
  public comboGroupSettings: { [groupName: string]: ComboGroupConfig } = {};

  getGroupConfig(groupName: string): ComboGroupConfig {
    const g = groupName?.trim() || "Main Dish";
    if (!this.comboGroupSettings[g]) {
      const existing = this.comboComponents.find(c => (c.group_name || "Main Dish").toLowerCase() === g.toLowerCase());
      const currentGroupCount = Object.keys(this.comboGroupSettings).length;
      this.comboGroupSettings[g] = {
        min_selection: existing?.min_selection !== undefined ? Number(existing.min_selection) : 1,
        max_selection: existing?.max_selection !== undefined ? Number(existing.max_selection) : 1,
        price_adjustment: existing?.price_adjustment !== undefined ? String(existing.price_adjustment) : "0",
        display_order: existing?.group_display_order !== undefined ? Number(existing.group_display_order) : (currentGroupCount + 1)
      };
    }
    return this.comboGroupSettings[g];
  }

  onSelectComponentItem(itemId: any): void {
    const id = Number(itemId);
    if (!id) return;

    const groupName = (this.newCompGroupName || "Main Dish").trim();
    const groupConfig = this.getGroupConfig(groupName);
    const selectedItem = this.getMenuItem(id);
    const countInGroup = this.comboComponents.filter(c => c.group_name.toLowerCase() === groupName.toLowerCase()).length;
    
    this.fetchModifiersForItem(id);
    const availableMods = this.getItemModifiersList(id);

    const newComponent: ComboComponent = {
      id: 0,
      component_menu_item_id: id,
      group_name: groupName,
      min_selection: Number(groupConfig.min_selection ?? 1),
      max_selection: Number(groupConfig.max_selection ?? 1),
      price_adjustment: String(groupConfig.price_adjustment ?? "0"),
      display_order: countInGroup + 1,
      group_display_order: Number(groupConfig.display_order ?? 1),
      selected_modifier_ids: [],
      selected_modifiers: [],
      metadata: {
        selected_modifier_ids: []
      },
      component_name: selectedItem ? selectedItem.name : this.getMenuItemName(id),
      component_base_price: selectedItem ? selectedItem.price.toFixed(2) : "0.00",
      component_image_url: selectedItem ? (selectedItem.image_url || "") : "",
      component_is_available: selectedItem ? selectedItem.inStock : true,
      component_item: selectedItem ? {
        id: selectedItem.id,
        name: selectedItem.name,
        base_price: selectedItem.price.toFixed(2),
        item_type: selectedItem.item_type || 'standard',
        modifier_groups: availableMods && availableMods.length > 0 ? [{
          id: 1,
          name: 'Modifiers',
          code: 'MODIFIERS',
          selection_type: 'optional',
          min_selections: 0,
          max_selections: availableMods.length,
          modifiers: availableMods
        }] : []
      } : undefined
    };

    this.comboComponents.push(newComponent);

    // Reset dropdown so user can immediately select another item
    this.newCompMenuItemId = 0;
    setTimeout(() => {
      this.newCompMenuItemId = 0;
    }, 0);
  }

  toggleComponentModifier(comp: ComboComponent, mod: any): void {
    if (!comp.selected_modifier_ids) {
      comp.selected_modifier_ids = [];
    }
    if (!comp.selected_modifiers) {
      comp.selected_modifiers = [];
    }
    const idx = comp.selected_modifier_ids.indexOf(mod.id);
    if (idx >= 0) {
      comp.selected_modifier_ids.splice(idx, 1);
      comp.selected_modifiers = comp.selected_modifiers.filter(m => m.id !== mod.id);
    } else {
      comp.selected_modifier_ids.push(mod.id);
      comp.selected_modifiers.push({
        id: mod.id,
        modifier_name: mod.modifier_name,
        modifier_type: mod.modifier_type,
        price_adjustment: mod.price_adjustment
      });
    }
    comp.metadata = {
      selected_modifier_ids: [...comp.selected_modifier_ids]
    };
  }

  isComponentModifierSelected(comp: ComboComponent, modId: number): boolean {
    return comp.selected_modifier_ids ? comp.selected_modifier_ids.includes(modId) : false;
  }

  removeComponent(index: number): void {
    if (index >= 0 && index < this.comboComponents.length) {
      this.comboComponents.splice(index, 1);
    }
  }

  setPresetGroup(group: string): void {
    this.newCompGroupName = group;
    const countInGroup = this.comboComponents.filter(c => c.group_name.toLowerCase() === group.toLowerCase()).length;
    this.newCompDisplayOrder = countInGroup + 1;
  }

  get groupedComboComponents(): { [groupName: string]: ComboComponent[] } {
    const groups: { [groupName: string]: ComboComponent[] } = {};
    for (const comp of this.comboComponents) {
      const g = comp.group_name || "General";
      if (!groups[g]) {
        groups[g] = [];
      }
      groups[g].push(comp);
    }
    return groups;
  }

  get comboGroupNames(): string[] {
    const groups = Object.keys(this.groupedComboComponents);
    return groups.sort((a, b) => {
      const orderA = this.getGroupConfig(a).display_order ?? 0;
      const orderB = this.getGroupConfig(b).display_order ?? 0;
      return orderA - orderB;
    });
  }

  get standardMenuItems(): MenuItem[] {
    return this.menuItems.filter(item => {
      if (this.selectedItem && item.id === this.selectedItem.id) return false;
      return item.item_type !== 'combo';
    });
  }

  fetchModifiersForItem(itemId: number): void {
    if (this.itemModifiersMap[itemId] && this.itemModifiersMap[itemId].length > 0) return;
    const item = this.getMenuItem(itemId);
    if (item && (item as any).modifiers && (item as any).modifiers.length > 0) {
      this.itemModifiersMap[itemId] = (item as any).modifiers;
      return;
    }
    this.restaurantService.getItemModifiers(itemId).subscribe({
      next: (res: any) => {
        const list = Array.isArray(res) ? res : (res?.data && Array.isArray(res.data) ? res.data : []);
        this.itemModifiersMap[itemId] = list;
      },
      error: () => {
        this.itemModifiersMap[itemId] = [];
      }
    });
  }

  getItemModifiersList(itemId: number): Modifiers[] {
    if (!itemId) return [];
    if (this.itemModifiersMap[itemId] && this.itemModifiersMap[itemId].length > 0) {
      return this.itemModifiersMap[itemId];
    }
    // Check if any combo component has component_item with modifier_groups
    const compWithItem = this.comboComponents.find(c => Number(c.component_menu_item_id) === Number(itemId));
    if (compWithItem?.component_item?.modifier_groups && Array.isArray(compWithItem.component_item.modifier_groups)) {
      const extracted = compWithItem.component_item.modifier_groups.flatMap(g => g.modifiers || []);
      if (extracted.length > 0) {
        this.itemModifiersMap[itemId] = extracted;
        return extracted;
      }
    }
    if (compWithItem?.component_item?.modifiers && Array.isArray(compWithItem.component_item.modifiers)) {
      this.itemModifiersMap[itemId] = compWithItem.component_item.modifiers;
      return compWithItem.component_item.modifiers;
    }
    const item = this.getMenuItem(itemId);
    if (item && item.modifiers && item.modifiers.length > 0) {
      return item.modifiers as any;
    }
    return this.itemModifiersMap[itemId] || [];
  }

  getItemModifiersGrouped(itemId: number): { type: string; modifiers: any[] }[] {
    const list = this.getItemModifiersList(itemId);
    if (!list || list.length === 0) return [];
    const groups: { [key: string]: any[] } = {};
    for (const m of list) {
      const type = m.modifier_type || 'Modifiers';
      if (!groups[type]) {
        groups[type] = [];
      }
      groups[type].push(m);
    }
    return Object.keys(groups).map(type => ({
      type,
      modifiers: groups[type]
    }));
  }

  getComponentModifiers(comp: ComboComponent): ComboModifierGroup[] {
    if (comp.component_item?.modifier_groups && comp.component_item.modifier_groups.length > 0) {
      return comp.component_item.modifier_groups;
    }
    const mods = this.getItemModifiersList(comp.component_menu_item_id);
    if (mods && mods.length > 0) {
      return [{
        id: 1,
        name: 'Modifiers',
        code: 'MODIFIERS',
        selection_type: 'optional',
        min_selections: 0,
        max_selections: mods.length,
        modifiers: mods
      }];
    }
    return [];
  }

  getComponentModifiersTotalPrice(comp: ComboComponent): number {
    let total = 0;
    const availableMods = this.getItemModifiersList(comp.component_menu_item_id);
    const selectedIds = comp.selected_modifier_ids || [];

    if (selectedIds.length > 0) {
      for (const id of selectedIds) {
        const selectedMod = comp.selected_modifiers?.find(m => m.id === id);
        if (selectedMod && selectedMod.price_adjustment !== undefined && selectedMod.price_adjustment !== null) {
          total += parseFloat(String(selectedMod.price_adjustment)) || 0;
        } else {
          const found = availableMods.find(m => m.id === id);
          if (found && found.price_adjustment !== undefined && found.price_adjustment !== null) {
            total += parseFloat(String(found.price_adjustment)) || 0;
          }
        }
      }
    } else if (comp.selected_modifiers && comp.selected_modifiers.length > 0) {
      for (const mod of comp.selected_modifiers) {
        total += parseFloat(String(mod.price_adjustment || 0)) || 0;
      }
    }
    return total;
  }

  getComponentTotalPrice(comp: ComboComponent): number {
    const base = parseFloat(this.getComponentBasePrice(comp)) || 0;
    const mods = this.getComponentModifiersTotalPrice(comp);
    return base + mods;
  }

  get comboComponentsBasePriceOnly(): number {
    return this.comboComponents.reduce((sum, comp) => {
      return sum + (parseFloat(this.getComponentBasePrice(comp)) || 0);
    }, 0);
  }

  get comboComponentsModifiersPrice(): number {
    return this.comboComponents.reduce((sum, comp) => {
      return sum + this.getComponentModifiersTotalPrice(comp);
    }, 0);
  }

  get comboComponentsTotalStandardPrice(): number {
    return this.comboComponents.reduce((sum, comp) => {
      return sum + this.getComponentTotalPrice(comp);
    }, 0);
  }

  get comboCustomerSavings(): number {
    const totalStandard = this.comboComponentsTotalStandardPrice;
    if (totalStandard > this.formPrice && this.formPrice > 0) {
      return totalStandard - this.formPrice;
    }
    return 0;
  }

  get comboCustomerSavingsPercent(): number {
    const totalStandard = this.comboComponentsTotalStandardPrice;
    if (totalStandard > 0 && this.comboCustomerSavings > 0) {
      return Math.round((this.comboCustomerSavings / totalStandard) * 100);
    }
    return 0;
  }

  // List operations
  refreshList(): void {
    let result = [...this.menuItems];

    // Filter by Tab
    if (this.activeTab === "Combo Deals") {
      result = result.filter(item => item.item_type === 'combo');
    } else if (this.activeTab !== "All Items") {
      result = result.filter(item => item.category === this.activeTab);
    }

    // Filter by Search Term
    if (this.searchTerm.trim()) {
      const term = this.searchTerm.toLowerCase();
      result = result.filter(item =>
        item.name.toLowerCase().includes(term) ||
        (item.shortName && item.shortName.toLowerCase().includes(term)) ||
        (item.category && item.category.toLowerCase().includes(term)) ||
        (item.item_type && item.item_type.toLowerCase().includes(term))
      );
    }

    // Sort
    if (this.sortBy === "newest") {
      result.sort((a, b) => (b.id || 0) - (a.id || 0));
    } else if (this.sortBy === "price-low") {
      result.sort((a, b) => a.price - b.price);
    } else if (this.sortBy === "price-high") {
      result.sort((a, b) => b.price - a.price);
    } else if (this.sortBy === "name") {
      result.sort((a, b) => a.name.localeCompare(b.name));
    }

    this.filteredItems = result;
    this.updatePagination();
  }

  updatePagination(): void {
    const startIndex = (this.currentPage - 1) * this.pageSize;
    this.paginatedItems = this.filteredItems.slice(startIndex, startIndex + this.pageSize);
  }

  get totalPages(): number {
    return Math.ceil(this.filteredItems.length / this.pageSize) || 1;
  }

  nextPage(): void {
    if (this.currentPage < this.totalPages) {
      this.currentPage++;
      this.updatePagination();
    }
  }

  previousPage(): void {
    if (this.currentPage > 1) {
      this.currentPage--;
      this.updatePagination();
    }
  }

  setTab(tab: string): void {
    this.activeTab = tab;
    this.currentPage = 1;
    this.refreshList();
  }

  toggleStock(item: MenuItem): void {
    item.inStock = !item.inStock;
    item.is_available = item.inStock;
    this.refreshList();
  }

  deleteItem(item: MenuItem): void {
    const itemId = item.id !== undefined ? item.id : item.menu_item_id;
    if (!itemId) return;

    if (confirm(`Are you sure you want to delete "${item.name}"?`)) {
      this.restaurantService.deleteMenuItem(itemId).subscribe({
        next: () => {
          this.menuItems = this.menuItems.filter(i => (i.id !== itemId && i.menu_item_id !== itemId));
          this.refreshList();
        },
        error: (err: any) => {
          console.error(`Error deleting menu item ${itemId} via API, removing locally as fallback`, err);
          this.menuItems = this.menuItems.filter(i => (i.id !== itemId && i.menu_item_id !== itemId));
          this.refreshList();
        }
      });
    }
  }

  // Form actions
  openAdd(): void {
    this.selectedItem = null;
    this.isEditing = false;
    this.resetForm();
    this.showForm = true;
  }

  openEdit(item: MenuItem): void {
    this.selectedItem = item;
    this.isEditing = true;
    
    // Find category ID matching the name
    const categoryObj = this.categories.find(c => c.name === item.category);
    const categoryId = categoryObj ? categoryObj.id : (this.categories[0]?.id || 1);

    // Find tax category ID matching the name
    const taxObj = this.taxCategories.find(t => t.name === item.taxCategory);
    const taxId = taxObj ? taxObj.id : 1;

    // Find product ID and variant ID
    let prodId = 0;
    let varId = 0;
    if (item.productId || item.product_id) {
      prodId = Number(item.productId || item.product_id);
    } else {
      const prodObj = this.productsList.find(p => p.name === item.productName || (p.sku && item.productName?.includes(p.sku)));
      prodId = prodObj ? prodObj.id : 0;
    }
    if (item.productVariantId || item.product_variant_id) {
      varId = Number(item.productVariantId || item.product_variant_id);
    }

    // Find recipe ID
    let recId = 0;
    if (item.recipeId || item.recipe_id) {
      recId = Number(item.recipeId || item.recipe_id);
    } else {
      const recObj = this.recipesList.find(r => r.name === item.recipeName);
      recId = recObj ? recObj.id : 0;
    }

    // Load data to form fields
    this.formName = item.name;
    this.formShortName = item.shortName || item.short_name || item.name;
    this.formDescription = item.description || "";
    this.formMenuCategoryId = categoryId;
    this.formTaxCategoryId = taxId;
    this.formPrice = item.price;
    this.formCostPrice = item.costPrice || (typeof item.cost_price === 'number' ? item.cost_price : parseFloat(String(item.cost_price || 0))) || 0;
    this.formPrepTime = item.prepTime || 15;
    this.formRecipeId = recId;
    this.formProductId = prodId;
    this.formProductVariantId = varId;
    this.formInStock = item.inStock;
    this.formIsActive = item.isActive;
    this.formDisplayOrder = item.display_order || 1;
    this.formItemType = item.item_type || 'standard';
    this.comboComponents = item.combo_components ? JSON.parse(JSON.stringify(item.combo_components)) : [];
    this.comboGroupSettings = {};
    if (this.comboComponents && this.comboComponents.length > 0) {
      let gIndex = 1;
      for (const comp of this.comboComponents) {
        const g = comp.group_name || "Main Dish";
        if (!this.comboGroupSettings[g]) {
          this.comboGroupSettings[g] = {
            min_selection: comp.min_selection !== undefined ? Number(comp.min_selection) : 1,
            max_selection: comp.max_selection !== undefined ? Number(comp.max_selection) : 1,
            price_adjustment: comp.price_adjustment !== undefined ? String(comp.price_adjustment) : "0",
            display_order: comp.group_display_order !== undefined ? Number(comp.group_display_order) : gIndex++
          };
        }
      }
    }
    this.showForm = true;

    // Fetch full details from API for menu item (especially combo items with components)
    if (item.id) {
      this.isLoadingDetails = true;
      this.restaurantService.getMenuItemDetails(item.id).subscribe({
        next: (res: any) => {
          this.isLoadingDetails = false;
          const details = res?.data !== undefined ? res.data : res;
          if (details) {
            this.populateFormFromDetails(details);
          }
        },
        error: (err: any) => {
          console.error(`Error fetching full details for menu item ${item.id}`, err);
          this.isLoadingDetails = false;
        }
      });
    }
  }

  populateFormFromDetails(details: any): void {
    if (!details) return;

    if (details.name) this.formName = details.name;
    if (details.short_name || details.shortName) {
      this.formShortName = details.short_name || details.shortName;
    }
    if (details.description !== undefined) {
      this.formDescription = details.description || "";
    }
    const catId = details.menu_category_id !== undefined ? details.menu_category_id : details.category_id;
    if (catId) {
      this.formMenuCategoryId = Number(catId);
    }
    if (details.tax_category_id) {
      this.formTaxCategoryId = Number(details.tax_category_id);
    }
    if (details.base_price !== undefined || details.price !== undefined) {
      this.formPrice = parseFloat(details.base_price !== undefined ? details.base_price : details.price) || 0;
    }
    if (details.cost_price !== undefined) {
      this.formCostPrice = typeof details.cost_price === 'number' ? details.cost_price : (parseFloat(details.cost_price) || 0);
    }
    if (details.preparation_time_min !== undefined || details.prepTime !== undefined) {
      this.formPrepTime = Number(details.preparation_time_min || details.prepTime) || 15;
    }
    if (details.product_id !== undefined && details.product_id !== null) {
      this.formProductId = Number(details.product_id);
    }
    if (details.product_variant_id !== undefined && details.product_variant_id !== null) {
      this.formProductVariantId = Number(details.product_variant_id);
    }
    if (details.recipe_id !== undefined && details.recipe_id !== null) {
      this.formRecipeId = Number(details.recipe_id);
    }
    if (details.is_available !== undefined) {
      this.formInStock = Boolean(details.is_available);
    }
    if (details.is_active !== undefined) {
      this.formIsActive = Boolean(details.is_active);
    }
    if (details.display_order !== undefined) {
      this.formDisplayOrder = Number(details.display_order) || 1;
    }
    if (details.item_type) {
      this.formItemType = details.item_type;
    }

    // Process combo_components
    const rawComps: any[] = details.combo_components || details.components || [];
    if (rawComps && rawComps.length > 0) {
      this.comboComponents = rawComps.map((comp: any, idx: number) => {
        const compItemId = Number(comp.component_menu_item_id || comp.component_id || comp.menu_item_id || comp.component_item?.id || 0);
        const selectedItem = this.getMenuItem(compItemId);

        // Preload any returned modifiers into itemModifiersMap from modifier_groups or modifiers
        let compMods: any[] = [];
        if (comp.component_item?.modifier_groups && Array.isArray(comp.component_item.modifier_groups)) {
          compMods = comp.component_item.modifier_groups.flatMap((g: any) => g.modifiers || []);
        } else if (comp.component_item?.modifiers && Array.isArray(comp.component_item.modifiers)) {
          compMods = comp.component_item.modifiers;
        } else if (comp.modifiers && Array.isArray(comp.modifiers)) {
          compMods = comp.modifiers;
        } else if (comp.selected_modifiers && Array.isArray(comp.selected_modifiers)) {
          compMods = comp.selected_modifiers;
        }

        if (compMods.length > 0) {
          this.itemModifiersMap[compItemId] = compMods;
        }

        let metadataObj: any = {};
        if (typeof comp.metadata === 'string') {
          try {
            metadataObj = JSON.parse(comp.metadata);
          } catch (e) {}
        } else if (comp.metadata && typeof comp.metadata === 'object') {
          metadataObj = comp.metadata;
        }

        const rawSelectedIds: number[] = Array.isArray(metadataObj.selected_modifier_ids)
          ? metadataObj.selected_modifier_ids
          : (Array.isArray(metadataObj) ? metadataObj : (comp.selected_modifier_ids || []));

        const selectedMods: Modifiers[] = (comp.selected_modifiers && Array.isArray(comp.selected_modifiers) && comp.selected_modifiers.length > 0)
          ? comp.selected_modifiers.map((m: any) => ({
              id: m.id,
              modifier_name: m.modifier_name || m.name,
              modifier_type: m.modifier_type || m.type,
              price_adjustment: m.price_adjustment
            }))
          : rawSelectedIds.map(id => {
              const found = compMods.find(m => m.id === id);
              return found ? {
                id: found.id,
                modifier_name: found.modifier_name || found.name,
                modifier_type: found.modifier_type,
                price_adjustment: found.price_adjustment
              } : { id, modifier_name: `Modifier #${id}` };
            });

        const selectedIds: number[] = rawSelectedIds.length > 0
          ? rawSelectedIds
          : selectedMods.map(m => m.id);

        return {
          id: comp.id || 0,
          parent_menu_item_id: comp.parent_menu_item_id || details.id,
          component_menu_item_id: compItemId,
          group_name: comp.group_name || "Included Items",
          min_selection: Number(comp.min_selection ?? 1),
          max_selection: Number(comp.max_selection ?? 1),
          price_adjustment: comp.price_adjustment !== undefined ? String(comp.price_adjustment) : "0",
          display_order: Number(comp.display_order ?? (idx + 1)),
          group_display_order: comp.group_display_order !== undefined ? Number(comp.group_display_order) : undefined,
          selected_modifier_ids: selectedIds,
          selected_modifiers: selectedMods,
          component_name: comp.component_item?.name || comp.component_name || comp.name || (selectedItem ? selectedItem.name : this.getMenuItemName(compItemId)),
          component_base_price: comp.component_item?.base_price ? parseFloat(String(comp.component_item.base_price)).toFixed(2) : (comp.component_base_price || (selectedItem ? selectedItem.price.toFixed(2) : "0.00")),
          component_image_url: comp.component_item?.image_url || comp.component_image_url || (selectedItem ? selectedItem.image_url : "") || "",
          component_is_available: comp.component_item?.is_available !== undefined ? comp.component_item.is_available : (comp.component_is_available !== undefined ? comp.component_is_available : (selectedItem ? selectedItem.inStock : true)),
          component_item: comp.component_item || (selectedItem ? {
            id: selectedItem.id,
            name: selectedItem.name,
            base_price: selectedItem.price.toFixed(2),
            item_type: selectedItem.item_type || 'standard'
          } : undefined),
          metadata: comp.metadata
        };
      });

      // Rebuild comboGroupSettings
      this.comboGroupSettings = {};
      let gIndex = 1;
      for (const comp of this.comboComponents) {
        const g = comp.group_name || "Included Items";
        if (!this.comboGroupSettings[g]) {
          this.comboGroupSettings[g] = {
            min_selection: comp.min_selection !== undefined ? Number(comp.min_selection) : 1,
            max_selection: comp.max_selection !== undefined ? Number(comp.max_selection) : 1,
            price_adjustment: comp.price_adjustment !== undefined ? String(comp.price_adjustment) : "0",
            display_order: comp.group_display_order !== undefined ? Number(comp.group_display_order) : gIndex++
          };
        }
      }
    }
  }

  private updateLocalItem(itemId: number): void {
    const item = this.menuItems.find(i => i.id === itemId);
    if (item) {
      item.name = this.formName;
      item.shortName = this.formShortName;
      item.short_name = this.formShortName;
      item.description = this.formDescription;
      item.category = this.getCategoryName(this.formMenuCategoryId);
      item.taxCategory = this.getTaxCategoryName(this.formTaxCategoryId);
      item.price = this.formPrice;
      item.base_price = Number(this.formPrice).toFixed(2);
      item.costPrice = Number(this.formCostPrice) || 0;
      item.cost_price = Number(this.formCostPrice).toFixed(2);
      item.prepTime = this.formPrepTime;
      item.recipe_id = this.formRecipeId || null;
      item.recipeId = this.formRecipeId || undefined;
      item.recipeName = this.getRecipeName(this.formRecipeId);
      item.product_id = this.formProductId || null;
      item.productId = this.formProductId || undefined;
      item.product_variant_id = this.formProductVariantId || null;
      item.productVariantId = this.formProductVariantId || undefined;
      item.productName = this.getProductName(this.formProductId, this.formProductVariantId);
      item.inStock = this.formInStock;
      item.is_available = this.formInStock;
      item.isActive = this.formIsActive;
      item.is_active = this.formIsActive;
      item.display_order = Number(this.formDisplayOrder) || 0;
      item.item_type = this.formItemType;
      item.combo_components = JSON.parse(JSON.stringify(this.comboComponents));
    }
  }

  closeForm(): void {
    this.showForm = false;
    this.resetForm();
  }

  onRecipeSelect(recipeId: any): void {
    const rId = Number(recipeId);
    this.formRecipeId = rId;
    if (!rId || rId === 0) return;

    const selectedRecipe = this.recipesList.find(r => Number(r.id) === rId);
    if (selectedRecipe) {
      let metaObj: any = null;
      const raw = selectedRecipe.raw || {};
      if (raw.metadata) {
        if (typeof raw.metadata === "string") {
          try {
            metaObj = JSON.parse(raw.metadata);
          } catch (e) {
            metaObj = null;
          }
        } else if (typeof raw.metadata === "object") {
          metaObj = raw.metadata;
        }
      }

      // Cost price is cost_per_portion from metadata / recipe
      const costPerPortion = Number(
        metaObj?.cost_per_portion ??
        raw.cost_per_portion ??
        selectedRecipe.costPrice ??
        raw.cost ??
        0
      );

      // Estimated margin from metadata / recipe
      const estimatedMargin = Number(
        metaObj?.estimated_margin ??
        raw.estimated_margin ??
        0
      );

      // Base price = cost_per_portion + estimated_margin
      let calculatedBasePrice = costPerPortion + estimatedMargin;
      if (calculatedBasePrice === 0 && (raw.price || selectedRecipe.basePrice)) {
        calculatedBasePrice = Number(raw.price || selectedRecipe.basePrice) || 0;
      }

      this.formCostPrice = Number(costPerPortion.toFixed(2));
      this.formPrice = Number(calculatedBasePrice.toFixed(2));

      if (raw.preparation_time_min || selectedRecipe.prepTime) {
        this.formPrepTime = Number(raw.preparation_time_min || selectedRecipe.prepTime);
      }

      // Auto-link finished product / variant from recipe if available and not currently set
      if (!this.formProductId && (raw.finished_product_id || metaObj?.finished_product_id)) {
        const finProdId = Number(raw.finished_product_id || metaObj?.finished_product_id);
        if (this.productsList.some(p => p.id === finProdId)) {
          this.formProductId = finProdId;
          const finVarId = Number(raw.finished_product_variant_id || metaObj?.finished_product_variant_id || 0);
          if (finVarId && this.selectedProductVariants.some(v => v.id === finVarId)) {
            this.formProductVariantId = finVarId;
          }
        }
      }
    }
  }

  saveForm(): void {
    if (!this.formName) return;

    if (this.formItemType === 'combo' && this.comboComponents.length === 0) {
      alert("Please add at least one component to the combo deal.");
      return;
    }

    // Sync group properties to components
    if (this.formItemType === 'combo') {
      this.comboComponents.forEach((comp, idx) => {
        const gConfig = this.getGroupConfig(comp.group_name || "Main Dish");
        comp.min_selection = Number(gConfig.min_selection ?? 1);
        comp.max_selection = Number(gConfig.max_selection ?? 1);
        comp.price_adjustment = String(gConfig.price_adjustment ?? "0");
        comp.group_display_order = Number(gConfig.display_order ?? 1);
        if (!comp.display_order) {
          comp.display_order = idx + 1;
        }
      });
    }

    const payload: any = {
      store_id: Number(this.storeId),
      menu_category_id: Number(this.formMenuCategoryId),
      product_id: this.formItemType === 'combo' ? null : (Number(this.formProductId) || null),
      product_variant_id: this.formItemType === 'combo' ? null : (Number(this.formProductVariantId) || null),
      recipe_id: this.formItemType === 'combo' ? null : (Number(this.formRecipeId) || null),
      cost_price: Number(this.formCostPrice) || 0,
      name: this.formName,
      short_name: this.formShortName || this.formName,
      description: this.formDescription || "",
      image_url: "",
      base_price: Number(this.formPrice).toFixed(2),
      preparation_time_min: Number(this.formPrepTime) || 15,
      tax_category_id: Number(this.formTaxCategoryId) || null,
      is_available: Boolean(this.formInStock),
      is_active: Boolean(this.formIsActive),
      display_order: Number(this.formDisplayOrder) || 0,
      item_type: this.formItemType,
      metadata: "{}",
      combo_components: this.formItemType === 'combo'
        ? this.comboComponents.map((comp, idx) => {
            const groupConfig = this.getGroupConfig(comp.group_name || "Included Items");
            let metaObj: any = {};
            if (typeof comp.metadata === 'string') {
              try {
                metaObj = JSON.parse(comp.metadata);
              } catch (e) {
                metaObj = {};
              }
            } else if (comp.metadata && typeof comp.metadata === 'object') {
              metaObj = { ...comp.metadata };
            }

            // Only send selected modifier ids of selected menu item in metadata only
            metaObj.selected_modifier_ids = comp.selected_modifier_ids || [];
            delete metaObj.selected_modifiers;

            const compPayload: any = {
              component_menu_item_id: Number(comp.component_menu_item_id),
              group_name: comp.group_name || "Included Items",
              min_selection: Number(groupConfig.min_selection ?? 1),
              max_selection: Number(groupConfig.max_selection ?? 1),
              price_adjustment: String(groupConfig.price_adjustment ?? "0"),
              display_order: Number(comp.display_order ?? (idx + 1)),
              metadata: metaObj
            };

            if (comp.id) {
              compPayload.id = comp.id;
            }
            if (this.isEditing && this.selectedItem?.id) {
              compPayload.parent_menu_item_id = Number(this.selectedItem.id);
            }

            return compPayload;
          })
        : null
    };

    this.isSaving = true;

    if (this.isEditing && this.selectedItem) {
      const itemId = Number(this.selectedItem.id);
      this.restaurantService.updateMenuItem(itemId, payload).subscribe({
        next: (response: any) => {
          this.isSaving = false;
          this.loadData();
          this.closeForm();
        },
        error: (err: any) => {
          console.error("Error updating menu item via API, updating locally as fallback", err);
          this.isSaving = false;
          this.updateLocalItem(itemId);
          this.refreshList();
          this.closeForm();
        }
      });
    } else {
      // POST API Call to create
      this.restaurantService.createMenuItem(payload).subscribe({
        next: (response: any) => {
          this.isSaving = false;
          // Success: reload items
          this.loadData();
          this.closeForm();
        },
        error: (err: any) => {
          console.error("Error creating menu item via API, pushing locally as fallback", err);
          this.isSaving = false;
          
          // Local fallback creation
          const newId = this.menuItems.length ? Math.max(...this.menuItems.map(i => i.id || 0)) + 1 : 1;
          const newItem: MenuItem = {
            id: newId,
            store_id: Number(this.storeId),
            menu_category_id: Number(this.formMenuCategoryId),
            name: this.formName,
            shortName: this.formShortName || this.formName,
            short_name: this.formShortName || this.formName,
            description: this.formDescription,
            category: this.getCategoryName(this.formMenuCategoryId),
            taxCategory: this.getTaxCategoryName(this.formTaxCategoryId),
            price: this.formPrice,
            base_price: Number(this.formPrice).toFixed(2),
            costPrice: Number(this.formCostPrice) || 0,
            cost_price: Number(this.formCostPrice).toFixed(2),
            prepTime: this.formPrepTime,
            inStock: this.formInStock,
            is_available: this.formInStock,
            isActive: this.formIsActive,
            is_active: this.formIsActive,
            display_order: Number(this.formDisplayOrder) || 0,
            recipe_id: this.formRecipeId || null,
            recipeId: this.formRecipeId || undefined,
            recipeName: this.getRecipeName(this.formRecipeId),
            product_id: this.formProductId || null,
            productId: this.formProductId || undefined,
            product_variant_id: this.formProductVariantId || null,
            productVariantId: this.formProductVariantId || undefined,
            productName: this.getProductName(this.formProductId, this.formProductVariantId),
            item_type: this.formItemType,
            combo_components: this.formItemType === 'combo' ? JSON.parse(JSON.stringify(this.comboComponents)) : [],
            metadata: "{}"
          };
          this.menuItems.push(newItem);
          this.refreshList();
          this.closeForm();
        }
      });
    }
  }

  private resetForm(): void {
    this.formName = "";
    this.formShortName = "";
    this.formDescription = "";
    this.formMenuCategoryId = this.categories[0]?.id || 1;
    this.formTaxCategoryId = 1;
    this.formPrice = 0;
    this.formCostPrice = 0;
    this.formPrepTime = 15;
    this.formRecipeId = 0;
    this.formProductId = 0;
    this.formProductVariantId = 0;
    this.formInStock = true;
    this.formIsActive = true;
    this.formDisplayOrder = 1;
    this.formItemType = 'standard';
    this.comboComponents = [];
    this.comboGroupSettings = {};
    this.newCompMenuItemId = 0;
    this.newCompGroupName = "Main Dish";
    this.newCompMinSelection = 1;
    this.newCompMaxSelection = 1;
    this.newCompPriceAdjustment = 0;
    this.newCompDisplayOrder = 1;
    this.newCompSelectedModifierIds = [];
    this.isLoadingDetails = false;
    this.isSaving = false;
  }

  // Dashboard Metrics Calculations
  get totalItemsCount(): number {
    return this.menuItems.length;
  }

  get comboDealsCount(): number {
    return this.menuItems.filter(item => item.item_type === 'combo').length;
  }

  get currentlyAvailableCount(): number {
    return this.menuItems.filter(item => item.inStock).length;
  }

  get averagePrepTime(): number {
    if (this.menuItems.length === 0) return 0;
    const totalPrepTime = this.menuItems.reduce((sum, item) => sum + item.prepTime, 0);
    return Math.round(totalPrepTime / this.menuItems.length);
  }
}
