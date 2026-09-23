import { Component, OnInit, OnDestroy } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { forkJoin, of, Subscription } from "rxjs";
import { catchError } from "rxjs/operators";
import { RestaurantApiService, MenuCategory } from "../../../../core/services/restaurant-api.service";
import { StoreService } from "../../../../core/services/store.service";
import { AuthService } from "../../../../core/services/auth.service";

interface MenuItem {
  id: number;
  name: string;
  shortName: string;
  description: string;
  category: string;
  taxCategory: string;
  price: number;
  costPrice: number;
  prepTime: number; // in minutes
  inStock: boolean; // Mapped to "Available"
  isActive: boolean; // Mapped to "Active"
  recipeName: string;
  productName: string;
  recipeId?: number;
  productId?: number;
  productVariantId?: number | null;
  productVariantName?: string;
  imageUrl?: string;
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
        this.tabs = ["All Items", ...cats.map(c => c.name)];
        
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
      next: (items) => {
        // Map backend MenuItem structure to local MenuItem representation
        this.menuItems = items.map((item) => {
          const categoryId = item.menu_category_id !== undefined ? item.menu_category_id : item.category_id;
          const categoryObj = this.categories.find(c => c.id === categoryId);
          const categoryName = item.category_name || (categoryObj ? categoryObj.name : "Other");
          const prodVariantId = item.product_variant_id || item.variant_id || null;
          
          return {
            id: item.id !== undefined ? item.id : (item.menu_item_id || 0),
            name: item.name || item.item_name || "Untitled Item",
            shortName: item.short_name || item.name || item.item_name || "Untitled Item",
            description: item.description || "",
            category: categoryName,
            taxCategory: this.getTaxCategoryName(item.tax_category_id || 1),
            price: parseFloat(item.base_price as any) || 0,
            costPrice: typeof item.cost_price === 'number' ? item.cost_price : parseFloat(String(item.cost_price || 0)) || 0,
            prepTime: item.preparation_time_min || 15,
            inStock: item.is_available !== undefined ? item.is_available : true,
            isActive: item.is_active !== undefined ? item.is_active : true,
            recipeId: item.recipe_id,
            productId: item.product_id,
            productVariantId: prodVariantId,
            recipeName: item.recipe_name || this.getRecipeName(item.recipe_id || 0),
            productName: item.product_sku || this.getProductName(item.product_id || 0, prodVariantId),
            imageUrl: item.image_url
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

  getRecipeName(id: number): string {
    const rec = this.recipesList.find(r => r.id === Number(id));
    return rec ? rec.name : "None (Direct)";
  }

  get availableProductVariants(): ProductVariant[] {
    const prod = this.productsList.find(p => p.id === Number(this.formProductId));
    return prod && prod.variants && prod.variants.length > 0 ? prod.variants : [];
  }

  onProductSelect(productId: any): void {
    const pId = Number(productId);
    this.formProductId = pId;
    const prod = this.productsList.find(p => p.id === pId);
    if (prod && prod.variants && prod.variants.length > 0) {
      const exists = prod.variants.some(v => v.id === Number(this.formProductVariantId));
      if (!exists) {
        this.formProductVariantId = 0;
      }
    } else {
      this.formProductVariantId = 0;
    }
  }

  // List operations
  refreshList(): void {
    let result = [...this.menuItems];

    // Filter by Tab
    if (this.activeTab !== "All Items") {
      result = result.filter(item => item.category === this.activeTab);
    }

    // Filter by Search Term
    if (this.searchTerm.trim()) {
      const term = this.searchTerm.toLowerCase();
      result = result.filter(item =>
        item.name.toLowerCase().includes(term) ||
        item.shortName.toLowerCase().includes(term) ||
        item.category.toLowerCase().includes(term)
      );
    }

    // Sort
    if (this.sortBy === "newest") {
      result.sort((a, b) => b.id - a.id);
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
    this.refreshList();
  }

  deleteItem(item: MenuItem): void {
    if (confirm(`Are you sure you want to delete ${item.name}?`)) {
      this.menuItems = this.menuItems.filter(i => i.id !== item.id);
      this.refreshList();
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
    if (item.productId) {
      prodId = Number(item.productId);
    } else {
      const prodObj = this.productsList.find(p => p.name === item.productName || (p.sku && item.productName.includes(p.sku)));
      prodId = prodObj ? prodObj.id : 0;
    }
    if (item.productVariantId) {
      varId = Number(item.productVariantId);
    }

    // Find recipe ID
    let recId = 0;
    if (item.recipeId) {
      recId = Number(item.recipeId);
    } else {
      const recObj = this.recipesList.find(r => r.name === item.recipeName);
      recId = recObj ? recObj.id : 0;
    }

    // Load data to form fields
    this.formName = item.name;
    this.formShortName = item.shortName;
    this.formDescription = item.description;
    this.formMenuCategoryId = categoryId;
    this.formTaxCategoryId = taxId;
    this.formPrice = item.price;
    this.formCostPrice = item.costPrice;
    this.formPrepTime = item.prepTime;
    this.formRecipeId = recId;
    this.formProductId = prodId;
    this.formProductVariantId = varId;
    this.formInStock = item.inStock;
    this.formIsActive = item.isActive;

    this.showForm = true;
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
    }
  }

  saveForm(): void {
    if (!this.formName) return;

    const payload = {
      base_price: this.formPrice.toString(),
      cost_price: Number(this.formCostPrice),
      description: this.formDescription,
      display_order: 0,
      image_url: "",
      is_active: this.formIsActive,
      is_available: this.formInStock,
      menu_category_id: Number(this.formMenuCategoryId),
      metadata: "",
      name: this.formName,
      preparation_time_min: Number(this.formPrepTime),
      product_id: Number(this.formProductId),
      product_variant_id: this.formProductVariantId ? Number(this.formProductVariantId) : null,
      recipe_id: Number(this.formRecipeId),
      short_name: this.formShortName || this.formName,
      store_id: Number(this.storeId),
      tax_category_id: Number(this.formTaxCategoryId)
    };

    if (this.isEditing && this.selectedItem) {
      // Local update for edit
      const item = this.menuItems.find(i => i.id === this.selectedItem!.id);
      if (item) {
        item.name = this.formName;
        item.shortName = this.formShortName;
        item.description = this.formDescription;
        item.category = this.getCategoryName(this.formMenuCategoryId);
        item.taxCategory = this.getTaxCategoryName(this.formTaxCategoryId);
        item.price = this.formPrice;
        item.costPrice = this.formCostPrice;
        item.prepTime = this.formPrepTime;
        item.recipeId = Number(this.formRecipeId);
        item.productId = Number(this.formProductId);
        item.productVariantId = this.formProductVariantId ? Number(this.formProductVariantId) : null;
        item.recipeName = this.getRecipeName(this.formRecipeId);
        item.productName = this.getProductName(this.formProductId, this.formProductVariantId);
        item.inStock = this.formInStock;
        item.isActive = this.formIsActive;
      }
      this.refreshList();
      this.closeForm();
    } else {
      // POST API Call to create
      this.restaurantService.createMenuItem(payload).subscribe({
        next: (response) => {
          // Success: reload items
          this.loadData();
          this.closeForm();
        },
        error: (err) => {
          console.error("Error creating menu item via API, pushing locally as fallback", err);
          
          // Local fallback creation
          const newId = this.menuItems.length ? Math.max(...this.menuItems.map(i => i.id)) + 1 : 1;
          const newItem: MenuItem = {
            id: newId,
            name: this.formName,
            shortName: this.formShortName || this.formName,
            description: this.formDescription,
            category: this.getCategoryName(this.formMenuCategoryId),
            taxCategory: this.getTaxCategoryName(this.formTaxCategoryId),
            price: this.formPrice,
            costPrice: this.formCostPrice,
            prepTime: this.formPrepTime,
            inStock: this.formInStock,
            isActive: this.formIsActive,
            recipeId: Number(this.formRecipeId),
            productId: Number(this.formProductId),
            productVariantId: this.formProductVariantId ? Number(this.formProductVariantId) : null,
            recipeName: this.getRecipeName(this.formRecipeId),
            productName: this.getProductName(this.formProductId, this.formProductVariantId)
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
  }

  // Dashboard Metrics Calculations
  get totalItemsCount(): number {
    return this.menuItems.length;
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
