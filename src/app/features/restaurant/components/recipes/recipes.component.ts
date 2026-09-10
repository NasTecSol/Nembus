import { Component, OnInit } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { RestaurantApiService } from "../../../../core/services/restaurant-api.service";

export interface ProductVariant {
  id: number;
  variant_name: string;
  variant_sku?: string;
  price?: number;
  uom?: string;
}

export interface ProductReference {
  id: number;
  name: string;
  sku: string;
  price?: number;
  uom?: string;
  variants: ProductVariant[];
}

export interface RecipeIngredient {
  productId: number;
  variantId?: number | null;
  variant: string;
  qty: number;
  uom: string;
  unitCost: number;
  availableVariants?: ProductVariant[];
}

export interface LocalRecipe {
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
  
  // Finished Product and its variant
  public formFinishedProductId: number = 0;
  public formFinishedProductVariantId: number | null = null;
  public finishedProductVariants: ProductVariant[] = [];
  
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

  // Store & Organization ID from localStorage
  public storeId: number = 8;
  public organizationId: number = 1;

  constructor(private restaurantService: RestaurantApiService) {}

  ngOnInit(): void {
    const storedStoreId = localStorage.getItem("store_id");
    this.storeId = storedStoreId ? parseInt(storedStoreId, 10) : 8;

    try {
      const storeDataStr = localStorage.getItem("store_data");
      if (storeDataStr) {
        const storeData = JSON.parse(storeDataStr);
        this.organizationId = storeData.organization_id || 1;
      }
    } catch (e) {
      this.organizationId = 1;
    }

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

    // 2. Load Product Master Catalog with Variants
    this.restaurantService.getProductMasterCatalog(this.organizationId).subscribe({
      next: (products) => {
        if (products && products.length > 0) {
          this.catalogProducts = products.map((p: any) => {
            const rawId = p.id ?? p.product_id ?? p.productId;
            const rawVariants = Array.isArray(p.variants) ? p.variants : (p.product_variants || []);
            const variants: ProductVariant[] = rawVariants.map((v: any) => ({
              id: Number(v.id ?? v.variant_id ?? v.product_variant_id),
              variant_name: v.variant_name || v.name || v.sku || `Variant #${v.id || v.variant_id}`,
              variant_sku: v.variant_sku || v.sku || '',
              price: parseFloat(v.effective_price || v.price || v.cost_price || p.effective_price || p.price || 0) || 1.00,
              uom: v.uom_code || v.uom_name || v.uom || p.uom_code || p.uom || 'unit'
            }));

            return {
              id: Number(rawId),
              name: (p.name || p.product_name || `Product #${rawId}`).trim(),
              sku: (p.sku || p.product_sku || '').trim(),
              price: parseFloat(p.effective_price || p.price || 0) || 1.00,
              uom: p.uom_code || p.uom_name || p.uom || 'unit',
              variants
            };
          });

          if (this.catalogProducts.length > 0 && !this.formFinishedProductId) {
            this.formFinishedProductId = this.catalogProducts[0].id;
            this.onFinishedProductChange();
          }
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

  // Finished Product selection handler
  onFinishedProductChange(): void {
    const prod = this.catalogProducts.find(p => p.id === Number(this.formFinishedProductId));
    if (prod && prod.variants && prod.variants.length > 0) {
      this.finishedProductVariants = prod.variants;
      this.formFinishedProductVariantId = prod.variants[0].id;
    } else {
      this.finishedProductVariants = [];
      this.formFinishedProductVariantId = null;
    }
  }

  // BOM Actions
  addIngredient(): void {
    const defaultProduct = this.catalogProducts[0];
    const rawVariants = defaultProduct?.variants || [];
    const firstVariant = rawVariants.length > 0 ? rawVariants[0] : null;

    const ing: RecipeIngredient = {
      productId: defaultProduct ? defaultProduct.id : 0,
      variantId: firstVariant ? firstVariant.id : null,
      variant: firstVariant ? firstVariant.variant_name : "",
      qty: 1,
      uom: firstVariant?.uom || defaultProduct?.uom || "unit",
      unitCost: firstVariant?.price || defaultProduct?.price || 1.00,
      availableVariants: rawVariants
    };

    this.formIngredients.push(ing);
  }

  removeIngredient(idx: number): void {
    this.formIngredients.splice(idx, 1);
  }

  onIngredientProductChange(ing: RecipeIngredient): void {
    const prod = this.catalogProducts.find(p => p.id === Number(ing.productId));
    if (prod) {
      ing.availableVariants = prod.variants || [];
      if (ing.availableVariants.length > 0) {
        ing.variantId = ing.availableVariants[0].id;
        ing.variant = ing.availableVariants[0].variant_name;
        ing.uom = ing.availableVariants[0].uom || prod.uom || "unit";
        ing.unitCost = ing.availableVariants[0].price || prod.price || 1.00;
      } else {
        ing.variantId = null;
        ing.variant = "";
        ing.uom = prod.uom || "unit";
        ing.unitCost = prod.price || 1.00;
      }
    } else {
      ing.availableVariants = [];
      ing.variantId = null;
      ing.variant = "";
      ing.uom = "unit";
      ing.unitCost = 0;
    }
  }

  onIngredientVariantChange(ing: RecipeIngredient): void {
    if (!ing.availableVariants || ing.availableVariants.length === 0) return;
    const selectedVariant = ing.availableVariants.find(v => v.id === Number(ing.variantId));
    if (selectedVariant) {
      ing.variant = selectedVariant.variant_name;
      if (selectedVariant.uom) ing.uom = selectedVariant.uom;
      if (selectedVariant.price !== undefined) ing.unitCost = selectedVariant.price;
    } else {
      ing.variant = "";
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
      finished_product_variant_id: this.formFinishedProductVariantId ? Number(this.formFinishedProductVariantId) : null,
      is_active: this.formIsActive,
      metadata: JSON.stringify({
        ingredients: this.formIngredients.map(ing => ({
          product_id: ing.productId,
          variant_id: ing.variantId,
          variant_name: ing.variant,
          quantity: ing.qty,
          uom: ing.uom,
          unit_cost: ing.unitCost,
          line_total: ing.qty * ing.unitCost
        })),
        finished_product_variant_id: this.formFinishedProductVariantId
      }),
      organization_id: this.organizationId || 1,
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
    
    this.onFinishedProductChange();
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
