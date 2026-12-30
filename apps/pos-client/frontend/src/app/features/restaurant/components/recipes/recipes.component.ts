import { Component, OnInit } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { RestaurantApiService } from "../../../../core/services/restaurant-api.service";

interface RecipeIngredient {
  productId: number;
  variant: string;
  qty: number;
  uom: string;
  unitCost: number;
}

interface LocalRecipe {
  id: number;
  name: string;
  code: string;
  category: string;
  yieldQuantity: string;
  cookingTimeMin: number;
  prepTimeMin: number;
  cost: number;
  price: number;
  isActive: boolean;
  isDraft?: boolean;
}

interface ProductReference {
  id: number;
  name: string;
  sku: string;
  price?: number;
  uom?: string;
}

@Component({
  selector: "app-recipes",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./recipes.component.html",
})
export class RecipesComponent implements OnInit {
  // Page Navigation State
  public showForm: boolean = false;
  public isEditing: boolean = false;

  // Search & Filters
  public searchTerm: string = "";
  public activeTab: string = "All Categories";
  public tabs: string[] = ["All Categories", "Main Course", "Appetizers", "Desserts"];

  // Lists
  public recipes: LocalRecipe[] = [];
  public filteredRecipes: LocalRecipe[] = [];
  public paginatedRecipes: LocalRecipe[] = [];
  public catalogProducts: ProductReference[] = [];

  // Pagination
  public currentPage: number = 1;
  public pageSize: number = 5;

  // Form Fields
  public formRecipeName: string = "";
  public formRecipeCode: string = "";
  public formCategory: string = "Main Course";
  public formYieldQuantity: string = "4";
  public formDescription: string = "";
  public formFinishedProductId: number = 0;
  
  public formPrepTimeMin: number = 15;
  public formCookingTimeMin: number = 10;
  public formTargetPrice: number = 28.00;
  public formIsActive: boolean = true;
  
  public formIngredients: RecipeIngredient[] = [];
  public formSteps: string[] = [""];

  // Selected for View
  public selectedRecipe: LocalRecipe | null = null;
  public showIngredientsModal: boolean = false;
  public recipeIngredientsList: string[] = [];

  // Store ID from localStorage
  public storeId: number = 8;

  constructor(private restaurantService: RestaurantApiService) {}

  ngOnInit(): void {
    const storedStoreId = localStorage.getItem("store_id");
    this.storeId = storedStoreId ? parseInt(storedStoreId, 10) : 8;
    this.loadData();
  }

  loadData(): void {
    // 1. Load Recipes
    this.restaurantService.getRecipes(this.storeId).subscribe({
      next: (data) => {
        const items = data && data.length > 0 ? data : this.getMockRecipes();
        this.recipes = items.map(r => ({
          id: r.id || Math.floor(Math.random() * 1000),
          name: r.recipe_name || r.name || "Untitled Recipe",
          code: r.recipe_code || r.code || "RG-BK-001",
          category: r.category || "Main Course",
          yieldQuantity: r.yield_quantity || "4 Portions",
          cookingTimeMin: r.cooking_time_min || 10,
          prepTimeMin: r.preparation_time_min || 15,
          cost: r.cost || 10.90,
          price: r.price || 28.00,
          isActive: r.is_active !== undefined ? r.is_active : true,
          isDraft: r.is_draft || false
        }));
        this.refreshRecipes();
      },
      error: (err) => {
        console.error("Error loading recipes", err);
        this.recipes = this.getMockRecipes();
        this.refreshRecipes();
      }
    });

    // 2. Load Catalog Products
    this.restaurantService.getProductCatalog(1).subscribe({
      next: (products) => {
        this.catalogProducts = products.map(p => ({
          id: p.id,
          name: p.name,
          sku: p.sku,
          price: p.inventory?.[0]?.quantity_on_hand ? 1.20 : 0.85, // mock or price helper
          uom: p.inventory?.[0]?.uom || "unit"
        })) || [];
        if (products.length > 0) {
          this.formFinishedProductId = products[0].id;
        }
      },
      error: (err) => {
        console.error("Error loading product catalog", err);
      }
    });
  }

  getMockRecipes(): any[] {
    return [
      { id: 1, name: "Grilled Truffle Salmon", code: "RSC-MN-012", category: "Main Course", yield_quantity: "4 Portions", cooking_time_min: 15, preparation_time_min: 10, cost: 24.50, price: 35.00, is_active: true },
      { id: 2, name: "Classic Caesar Salad", code: "RSC-AP-015", category: "Appetizers", yield_quantity: "10 Portions", cooking_time_min: 5, preparation_time_min: 8, cost: 8.20, price: 12.00, is_active: true },
      { id: 3, name: "Wagyu Beef Wellington", code: "RSC-MN-999", category: "Main Course", yield_quantity: "2 Portions", cooking_time_min: 45, preparation_time_min: 30, cost: 45.00, price: 80.00, is_active: false, is_draft: true },
      { id: 4, name: "Yuzu Meringue Tart", code: "RSC-DS-012", category: "Desserts", yield_quantity: "12 Portions", cooking_time_min: 25, preparation_time_min: 20, cost: 12.75, price: 18.00, is_active: true },
    ];
  }

  refreshRecipes(): void {
    let result = [...this.recipes];

    // Category Tab Filter
    if (this.activeTab !== "All Categories") {
      result = result.filter(r => r.category.toLowerCase().includes(this.activeTab.toLowerCase().replace(' categories', '').replace('s', '')));
    }

    // Search term
    if (this.searchTerm.trim()) {
      const term = this.searchTerm.toLowerCase();
      result = result.filter(r =>
        r.name.toLowerCase().includes(term) ||
        r.code.toLowerCase().includes(term)
      );
    }

    this.filteredRecipes = result;
    this.updatePagination();
  }

  updatePagination(): void {
    const startIndex = (this.currentPage - 1) * this.pageSize;
    this.paginatedRecipes = this.filteredRecipes.slice(startIndex, startIndex + this.pageSize);
  }

  get totalPages(): number {
    return Math.ceil(this.filteredRecipes.length / this.pageSize) || 1;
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
    this.refreshRecipes();
  }

  // Dashboard summary stats
  get totalRecipesCount(): number {
    return this.recipes.length;
  }

  get activeRecipesCount(): number {
    return this.recipes.filter(r => r.isActive).length;
  }

  get averageCost(): number {
    if (this.recipes.length === 0) return 0;
    return this.recipes.reduce((sum, r) => sum + r.cost, 0) / this.recipes.length;
  }

  get draftRecipesCount(): number {
    return this.recipes.filter(r => r.isDraft).length;
  }

  // BOM Actions
  addIngredient(): void {
    const defaultProduct = this.catalogProducts[0];
    this.formIngredients.push({
      productId: defaultProduct ? defaultProduct.id : 0,
      variant: "",
      qty: 1,
      uom: defaultProduct?.uom || "unit",
      unitCost: 1.00
    });
  }

  removeIngredient(idx: number): void {
    this.formIngredients.splice(idx, 1);
  }

  onIngredientProductChange(ing: RecipeIngredient): void {
    const prod = this.catalogProducts.find(p => p.id === Number(ing.productId));
    if (prod) {
      ing.uom = prod.uom || "unit";
      ing.unitCost = prod.price || 1.00;
    }
  }

  get totalIngredientCost(): number {
    return this.formIngredients.reduce((sum, ing) => sum + (Number(ing.qty) * Number(ing.unitCost)), 0);
  }

  // Steps Actions
  addStep(): void {
    this.formSteps.push("");
  }

  removeStep(idx: number): void {
    if (this.formSteps.length > 1) {
      this.formSteps.splice(idx, 1);
    } else {
      this.formSteps[0] = "";
    }
  }

  trackByFn(index: any, item: any) {
    return index;
  }

  // Form actions
  openAdd(): void {
    this.isEditing = false;
    this.resetForm();
    this.showForm = true;
  }

  closeForm(): void {
    this.showForm = false;
    this.resetForm();
  }

  saveRecipe(): void {
    if (!this.formRecipeName || !this.formRecipeCode) return;

    // Serialize steps to string
    const stepsStr = JSON.stringify(this.formSteps.filter(s => s.trim() !== ""));

    const payload = {
      cooking_time_min: Number(this.formCookingTimeMin),
      description: this.formDescription || this.formRecipeName,
      finished_product_id: Number(this.formFinishedProductId),
      is_active: this.formIsActive,
      metadata: JSON.stringify(this.formIngredients),
      organization_id: 1,
      preparation_steps: stepsStr,
      preparation_time_min: Number(this.formPrepTimeMin),
      recipe_code: this.formRecipeCode,
      recipe_name: this.formRecipeName,
      yield_quantity: this.formYieldQuantity.toString(),
      yield_uom_id: 1
    };

    this.restaurantService.createRecipe(payload).subscribe({
      next: () => {
        this.loadData();
        this.closeForm();
      },
      error: (err) => {
        console.error("Error creating recipe via API, pushing locally as fallback", err);
        const newId = this.recipes.length ? Math.max(...this.recipes.map(r => r.id)) + 1 : 1;
        this.recipes.unshift({
          id: newId,
          name: this.formRecipeName,
          code: this.formRecipeCode,
          category: this.formCategory,
          yieldQuantity: this.formYieldQuantity + " Portions",
          cookingTimeMin: this.formCookingTimeMin,
          prepTimeMin: this.formPrepTimeMin,
          cost: this.totalIngredientCost || 10.90,
          price: this.formTargetPrice,
          isActive: this.formIsActive
        });
        this.refreshRecipes();
        this.closeForm();
      }
    });
  }

  resetForm(): void {
    this.formRecipeName = "";
    this.formRecipeCode = "RG-BK-" + Math.floor(Math.random() * 900 + 100);
    this.formCategory = "Main Course";
    this.formYieldQuantity = "4";
    this.formDescription = "";
    this.formFinishedProductId = this.catalogProducts[0]?.id || 0;
    this.formPrepTimeMin = 15;
    this.formCookingTimeMin = 10;
    this.formTargetPrice = 28.00;
    this.formIsActive = true;
    this.formIngredients = [];
    this.formSteps = [""];
    
    // Add default ingredient
    this.addIngredient();
  }

  // Details Modal
  openIngredients(recipe: LocalRecipe): void {
    this.selectedRecipe = recipe;
    if (recipe.code === "RSC-MN-012") {
      this.recipeIngredientsList = ["Wagyu Beef Patty - 200 g ($9.00)", "Brioche Bun - 1 unit ($1.20)", "Cheddar Cheese - 2 slices ($0.70)"];
    } else if (recipe.code === "RSC-AP-015") {
      this.recipeIngredientsList = ["Romaine Lettuce - 150 g ($2.50)", "Caesar dressing - 50 ml ($1.50)", "Croutons - 30 g ($0.80)", "Grated Parmesan - 20 g ($3.40)"];
    } else {
      this.recipeIngredientsList = ["Premium Raw Ingredients", "Seasoning Pack", "Chef Signature Sauce"];
    }
    this.showIngredientsModal = true;
  }

  closeIngredients(): void {
    this.showIngredientsModal = false;
    this.selectedRecipe = null;
  }

  toggleRecipeStatus(recipe: LocalRecipe): void {
    recipe.isActive = !recipe.isActive;
  }
}
