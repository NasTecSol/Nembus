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
  imageUrl?: string;
}

interface TaxCategory {
  id: number;
  name: string;
}

interface ProductReference {
  id: number;
  name: string;
  sku?: string;
}

interface RecipeReference {
  id: number;
  name: string;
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
  public pageSize: number = 5;

  // Database lists
  public menuItems: MenuItem[] = [];
  public categories: MenuCategory[] = [];
  
  public taxCategories: TaxCategory[] = [
    { id: 1, name: "Standard VAT (15%)" },
    { id: 2, name: "Zero Rated (0%)" },
    { id: 3, name: "Exempt VAT (0%)" }
  ];

  public productsList: ProductReference[] = [];

  public recipesList: RecipeReference[] = [
    { id: 201, name: "Classic Margherita Pizza Recipe" },
    { id: 202, name: "Truffle Parmesan Fries Recipe" },
    { id: 203, name: "Spicy Chicken Burger Recipe" },
    { id: 204, name: "Garlic Butter Shrimp Pasta Recipe" },
    { id: 205, name: "Chocolate Lava Decadence Recipe" }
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
    // 1. Fetch recipes & products catalog in parallel
    forkJoin({
      recipes: this.restaurantService.getRecipes(this.storeId).pipe(catchError(() => of([]))),
      products: this.restaurantService.getProductMasterCatalog(this.organizationId).pipe(catchError(() => of([])))
    }).subscribe({
      next: ({ recipes, products }) => {
        if (recipes && recipes.length > 0) {
          this.recipesList = recipes.map((r: any) => ({
            id: r.id,
            name: r.recipe_name || r.name || "Untitled Recipe"
          }));
        }

        if (products && products.length > 0) {
          this.productsList = products.map((p: any) => ({
            id: p.product_id !== undefined ? p.product_id : (p.id || 0),
            name: p.product_name || p.name || `Product #${p.product_id || p.id}`,
            sku: p.sku || p.product_sku || ""
          }));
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
            recipeName: item.recipe_name || this.getRecipeName(item.recipe_id || 0),
            productName: item.product_sku || this.getProductName(item.product_id || 0),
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

  getProductName(id: number): string {
    const prod = this.productsList.find(p => p.id === Number(id));
    if (!prod) return "None (Direct)";
    return prod.sku ? `${prod.name} (${prod.sku})` : prod.name;
  }

  getRecipeName(id: number): string {
    const rec = this.recipesList.find(r => r.id === Number(id));
    return rec ? rec.name : "None (Direct)";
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

    // Find product ID
    let prodId = 0;
    if (item.productId) {
      prodId = Number(item.productId);
    } else {
      const prodObj = this.productsList.find(p => p.name === item.productName || (p.sku && item.productName.includes(p.sku)));
      prodId = prodObj ? prodObj.id : 0;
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
    this.formInStock = item.inStock;
    this.formIsActive = item.isActive;

    this.showForm = true;
  }

  closeForm(): void {
    this.showForm = false;
    this.resetForm();
  }

  saveForm(): void {
    if (!this.formName) return;

    const payload = {
      base_price: this.formPrice.toString(),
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
        item.prepTime = this.formPrepTime;
        item.recipeName = this.getRecipeName(this.formRecipeId);
        item.productName = this.getProductName(this.formProductId);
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
            costPrice: 0,
            prepTime: this.formPrepTime,
            inStock: this.formInStock,
            isActive: this.formIsActive,
            recipeName: this.getRecipeName(this.formRecipeId),
            productName: this.getProductName(this.formProductId)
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
