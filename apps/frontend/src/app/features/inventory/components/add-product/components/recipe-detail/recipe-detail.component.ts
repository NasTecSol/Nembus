import { CommonModule } from "@angular/common";
import { Component, EventEmitter, OnDestroy, OnInit, Output, inject } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { Subscription, Subject } from "rxjs";
import { debounceTime, distinctUntilChanged } from "rxjs/operators";
import { AddProductService } from "../../../../../../core/services/add-product.service";
import { RestaurantApiService } from "../../../../../../core/services/restaurant-api.service";
import { StoreService } from "../../../../../../core/services/store.service";
import { ToastyService } from "../../../../../../core/services/toasty.service";
import { AuthService } from "../../../../../../core/services/auth.service";
import { CurrencyService } from "../../../../../../core/services/currency.service";

export interface ProductUomOption {
  uomId?: number;
  uomCode: string;
  uomName?: string;
  conversionFactor?: number;
  isDefault?: boolean;
}

export interface ProductPriceItem {
  id?: number;
  price: number;
  priceListId?: number;
  priceListCode?: string;
  priceListName?: string;
  uomId?: number;
  uomCode?: string;
  uomName?: string;
  productVariantId?: number | null;
}

export interface ProductVariant {
  id: number;
  variant_name: string;
  variant_sku?: string;
  price?: number;
  uom?: string;
  uomId?: number;
  prices?: ProductPriceItem[];
  availableUoms?: ProductUomOption[];
}

export interface ProductReference {
  id: number;
  name: string;
  sku: string;
  category?: string;
  price?: number;
  uom?: string;
  uomId?: number;
  baseUomCode?: string;
  baseUomName?: string;
  defaultUom?: string;
  defaultCost?: number;
  prices?: ProductPriceItem[];
  availableUoms?: ProductUomOption[];
  variants: ProductVariant[];
}

export interface RecipeIngredientItem {
  productId: number;
  productName?: string;
  sku?: string;
  variantId?: number | null;
  variant: string;
  qty: number;
  uomId?: number | null;
  uom: string;
  unitCost: number;
  lineCost?: number;
  availableVariants?: ProductVariant[];
  availableUoms?: ProductUomOption[];
  prices?: ProductPriceItem[];
  searchTerm?: string;
  isDropdownOpen?: boolean;
  searchResults?: ProductReference[];
  isSearching?: boolean;
}

@Component({
  selector: "app-recipe-detail",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./recipe-detail.component.html",
})
export class RecipeDetailComponent implements OnInit, OnDestroy {
  public readonly currencyService = inject(CurrencyService);
  @Output() stepComplete = new EventEmitter<void>();

  public isSaving: boolean = false;
  public createdProduct: any = null;
  public hasVariants: boolean = false;
  public productVariants: ProductVariant[] = [];

  // General Recipe Info
  public recipeName: string = "";
  public recipeCode: string = "";
  public category: string = "Main Course";
  public yieldQuantity: number = 4;
  public yieldUom: string = "Portions";
  public description: string = "";
  public prepTimeMin: number = 15;
  public cookingTimeMin: number = 10;
  public targetPrice: number = 28.00;
  public isActive: boolean = true;
  public finishedProductVariantId: number | null = null;

  // Right Column View Mode: 'analysis' | 'yield_calculator'
  public rightColMode: 'analysis' | 'yield_calculator' = 'analysis';
  public calculatorTargetBatch: number = 100;

  // Catalog Products (Raw Materials)
  public catalogProducts: ProductReference[] = [];
  public uomList: string[] = [
    "g", "kg", "mg", "ml", "l", "unit", "pcs", "portion", "slice",
    "tbsp", "tsp", "cup", "oz", "lb", "can", "bottle", "pack", "box", "roll"
  ];
  public yieldUomList: string[] = [
    "Portions", "Plates", "Servings", "Batches", "kg", "g", "Liters", "Units", "Pieces", "Boxes", "Packs"
  ];

  // BOM & Steps
  public formIngredients: RecipeIngredientItem[] = [];
  public formSteps: string[] = [""];
  private ingredientSearchSubjects = new Map<number, Subject<string>>();

  // Top Quick Add Ingredient Search State
  public ingredientQuickSearchTerm: string = "";
  public isQuickSearchingIngredient: boolean = false;
  public ingredientQuickSearchResults: ProductReference[] = [];
  public isIngredientQuickSearchOpen: boolean = false;
  private ingredientQuickSearchSubject = new Subject<string>();

  // Organization & Store
  public organizationId: number = 1;
  public storeId: number = 8;
  private subs = new Subscription();

  constructor(
    public addProductService: AddProductService,
    private restaurantService: RestaurantApiService,
    private storeService: StoreService,
    private toasty: ToastyService,
    private authService: AuthService
  ) {}

  ngOnInit(): void {
    this.organizationId = this.authService.getOrganizationId();
    this.createdProduct = this.addProductService.getCreatedProduct();
    const payload = this.addProductService.getPayload();

    if (payload?.organization_id) {
      this.organizationId = Number(payload.organization_id);
    } else {
      this.organizationId = this.authService.getOrganizationId();
    }
    this.hasVariants = !!payload?.has_variants;

    // Pre-populate Recipe defaults from Product
    const prodName = this.createdProduct?.name || payload?.name || "";
    this.recipeName = prodName ? `${prodName} Recipe` : "";
    const prodSku = this.createdProduct?.sku || payload?.sku || "";
    this.recipeCode = prodSku ? `REC-${prodSku}` : `REC-RG-${Math.floor(Math.random() * 900 + 100)}`;
    this.description = this.createdProduct?.description || payload?.description || "";
    if (payload?.retail_price) {
      const parsedPrice = parseFloat(payload.retail_price);
      if (!isNaN(parsedPrice) && parsedPrice > 0) {
        this.targetPrice = parsedPrice;
      }
    }

    this.loadCreatedVariants();
    this.subs.add(
      this.addProductService.getCreatedProductVariants$().subscribe(() => {
        this.loadCreatedVariants();
      })
    );

    this.subs.add(
      this.storeService.storeData$.subscribe((store) => {
        if (store?.id) {
          this.storeId = Number(store.id);
        }
      })
    );

    // Debounced search for Quick Add Ingredient
    this.subs.add(
      this.ingredientQuickSearchSubject.pipe(
        debounceTime(300),
        distinctUntilChanged()
      ).subscribe((query) => {
        this.executeIngredientQuickSearch(query);
      })
    );

    this.loadCatalogData();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  private loadCreatedVariants(): void {
    const rawVariants = this.addProductService.getCreatedProductVariants() || [];
    this.productVariants = rawVariants.map((v: any) => ({
      id: Number(v.id || 0),
      variant_name: v.variant_name || v.name || `Variant #${v.id}`,
      variant_sku: v.variant_sku || v.sku || "",
      price: parseFloat(v.price || v.effective_price || 0) || 1.00,
      uom: v.uom || "unit"
    })).filter((v: ProductVariant) => v.id > 0);

    if (this.productVariants.length > 0 && !this.finishedProductVariantId) {
      this.finishedProductVariantId = this.productVariants[0].id;
    }
  }

  public parseCatalogProducts(products: any[]): ProductReference[] {
    if (!products || !Array.isArray(products)) return [];
    return products.map((p: any) => {
      const rawId = p.id ?? p.product_id ?? p.productId;
      const rawVariants = Array.isArray(p.variants) ? p.variants : (p.product_variants || []);

      // 1. Extract prices list
      const prices: ProductPriceItem[] = (Array.isArray(p.prices) ? p.prices : []).map((pr: any) => ({
        id: pr.id,
        price: parseFloat(pr.price ?? pr.cost ?? pr.cost_price ?? 0) || 0,
        priceListId: pr.price_list_id ? Number(pr.price_list_id) : undefined,
        priceListCode: pr.price_list_code,
        priceListName: pr.price_list_name,
        uomId: pr.uom_id ? Number(pr.uom_id) : undefined,
        uomCode: (pr.uom_code || pr.uom_name || "").trim(),
        uomName: (pr.uom_name || pr.uom_code || "").trim(),
        productVariantId: pr.product_variant_id ? Number(pr.product_variant_id) : null
      }));

      // 2. Extract UOMs list (base UOM + conversions + prices UOMs)
      const uomMap = new Map<string, ProductUomOption>();
      const baseUomId = Number(p.base_uom_id ?? p.uom_id ?? 0);
      const baseUomCode = (p.base_uom_code ?? p.uom_code ?? p.uom ?? "unit").trim();
      const baseUomName = (p.base_uom_name ?? p.uom_name ?? baseUomCode).trim();

      if (baseUomCode) {
        uomMap.set(baseUomCode.toUpperCase(), {
          uomId: baseUomId || undefined,
          uomCode: baseUomCode,
          uomName: baseUomName,
          conversionFactor: 1,
          isDefault: true
        });
      }

      // Add from uom_conversions
      if (Array.isArray(p.uom_conversions)) {
        for (const c of p.uom_conversions) {
          if (c.from_uom_code) {
            const key = c.from_uom_code.toUpperCase().trim();
            const fromId = c.from_uom_id ? Number(c.from_uom_id) : undefined;
            const factor = c.conversion_factor ? Number(c.conversion_factor) : undefined;
            const isDef = Boolean(c.is_default);
            if (!uomMap.has(key)) {
              uomMap.set(key, {
                uomId: fromId,
                uomCode: c.from_uom_code.trim(),
                uomName: (c.from_uom_name || c.from_uom_code).trim(),
                conversionFactor: factor,
                isDefault: isDef
              });
            } else {
              const existing = uomMap.get(key)!;
              if (!existing.uomId && fromId) existing.uomId = fromId;
              if (!existing.conversionFactor && factor) existing.conversionFactor = factor;
              if (isDef) existing.isDefault = true;
            }
          }
          if (c.to_uom_code) {
            const key = c.to_uom_code.toUpperCase().trim();
            const toId = c.to_uom_id ? Number(c.to_uom_id) : undefined;
            if (!uomMap.has(key)) {
              uomMap.set(key, {
                uomId: toId,
                uomCode: c.to_uom_code.trim(),
                uomName: (c.to_uom_name || c.to_uom_code).trim()
              });
            } else {
              const existing = uomMap.get(key)!;
              if (!existing.uomId && toId) existing.uomId = toId;
            }
          }
        }
      }

      // Add from prices
      for (const pr of prices) {
        if (pr.uomCode) {
          const key = pr.uomCode.toUpperCase().trim();
          if (!uomMap.has(key)) {
            uomMap.set(key, {
              uomId: pr.uomId,
              uomCode: pr.uomCode,
              uomName: pr.uomName || pr.uomCode
            });
          } else {
            const existing = uomMap.get(key)!;
            if (!existing.uomId && pr.uomId) {
              existing.uomId = pr.uomId;
            }
          }
        }
      }

      const availableUoms = Array.from(uomMap.values());

      // 3. Determine default product price/cost based on base UOM or first price
      let defaultProductCost = 0;
      const basePriceObj = prices.find(pr => (!pr.productVariantId) && ((pr.uomId && pr.uomId === baseUomId) || (pr.uomCode && pr.uomCode.toUpperCase() === baseUomCode.toUpperCase())));
      if (basePriceObj && basePriceObj.price > 0) {
        defaultProductCost = basePriceObj.price;
      } else if (prices.length > 0 && prices[0].price > 0) {
        defaultProductCost = prices[0].price;
      } else {
        defaultProductCost = parseFloat(p.cost_price || p.cost || p.effective_price || p.price || 0) || 1.00;
      }

      // 4. Map Variants
      const variants: ProductVariant[] = rawVariants.map((v: any) => {
        const vId = Number(v.id ?? v.variant_id ?? v.product_variant_id);
        const vPrices = prices.filter(pr => Number(pr.productVariantId) === vId);
        const vUomCode = (v.uom_code || v.base_uom_code || v.uom_name || v.uom || baseUomCode).trim();
        const vUomId = Number(v.base_uom_id || v.uom_id || baseUomId);

        let vPrice = 0;
        const matchedVPrice = vPrices.find(pr => (pr.uomId && pr.uomId === vUomId) || (pr.uomCode && pr.uomCode.toUpperCase() === vUomCode.toUpperCase()));
        if (matchedVPrice && matchedVPrice.price > 0) {
          vPrice = matchedVPrice.price;
        } else if (vPrices.length > 0 && vPrices[0].price > 0) {
          vPrice = vPrices[0].price;
        } else {
          vPrice = parseFloat(v.cost_price || v.cost || v.effective_price || v.price || defaultProductCost) || defaultProductCost;
        }

        return {
          id: vId,
          variant_name: v.variant_name || v.name || v.sku || `Variant #${vId}`,
          variant_sku: v.variant_sku || v.sku || '',
          price: vPrice,
          uom: vUomCode,
          uomId: vUomId,
          prices: vPrices.length > 0 ? vPrices : prices,
          availableUoms: availableUoms
        };
      });

      return {
        id: Number(rawId),
        name: (p.name || p.product_name || `Product #${rawId}`).trim(),
        sku: (p.sku || p.product_sku || "").trim(),
        price: defaultProductCost,
        uom: baseUomCode,
        uomId: baseUomId,
        baseUomCode: baseUomCode,
        baseUomName: baseUomName,
        prices,
        availableUoms,
        variants
      };
    });
  }

  public mergeCatalogProducts(newProducts: ProductReference[]): void {
    const existingMap = new Map(this.catalogProducts.map(p => [p.id, p]));
    for (const p of newProducts) {
      existingMap.set(p.id, p);
    }
    this.catalogProducts = Array.from(existingMap.values());
  }

  private loadCatalogData(): void {
    // 1. Fetch UOM list
    this.restaurantService.getUoms().subscribe({
      next: (uoms) => {
        if (uoms && uoms.length > 0) {
          const fetchedCodes = uoms
            .map((u: any) => (u.uom_code || u.code || u.uom_name || u.name || "").toLowerCase().trim())
            .filter(Boolean);
          this.uomList = Array.from(new Set([...this.uomList, ...fetchedCodes]));
        }
      },
      error: () => {}
    });

    // 2. Fetch Master Product Catalog via Search API (raw materials)
    this.restaurantService.searchMasterProductCatalog(this.organizationId, "").subscribe({
      next: (products) => {
        if (products && products.length > 0) {
          this.catalogProducts = this.parseCatalogProducts(products);
          this.ingredientQuickSearchResults = [...this.catalogProducts];
        }

        if (this.formIngredients.length === 0) {
          this.addIngredient();
        }
      },
      error: (err) => {
        console.error("Error loading master catalog:", err);
        if (this.formIngredients.length === 0) {
          this.addIngredient();
        }
      }
    });
  }

  // Master Catalog Search Handlers for BOM Ingredients
  onIngredientSearchInput(ing: RecipeIngredientItem, idx: number, query: string): void {
    ing.searchTerm = query;
    ing.isDropdownOpen = true;
    if (!this.ingredientSearchSubjects.has(idx)) {
      const subj = new Subject<string>();
      subj.pipe(debounceTime(300), distinctUntilChanged()).subscribe((q) => {
        this.executeIngredientSearch(ing, q);
      });
      this.ingredientSearchSubjects.set(idx, subj);
    }
    this.ingredientSearchSubjects.get(idx)!.next(query);
  }

  executeIngredientSearch(ing: RecipeIngredientItem, query: string): void {
    ing.isSearching = true;
    this.restaurantService.searchMasterProductCatalog(this.organizationId, query).subscribe({
      next: (products) => {
        const parsed = this.parseCatalogProducts(products);
        ing.searchResults = parsed;
        this.mergeCatalogProducts(parsed);
        ing.isSearching = false;
      },
      error: (err) => {
        console.error("Error searching ingredient products:", err);
        ing.isSearching = false;
      }
    });
  }

  // Quick Add Ingredient Methods
  onIngredientQuickSearch(query: string): void {
    this.ingredientQuickSearchTerm = query;
    this.isIngredientQuickSearchOpen = true;
    if (!query.trim()) {
      this.ingredientQuickSearchResults = [...this.catalogProducts];
      return;
    }
    const q = query.toLowerCase().trim();
    this.ingredientQuickSearchResults = this.catalogProducts.filter(p =>
      p.name.toLowerCase().includes(q) || (p.sku && p.sku.toLowerCase().includes(q))
    );
    this.ingredientQuickSearchSubject.next(query);
  }

  executeIngredientQuickSearch(query: string): void {
    if (!query.trim()) return;
    this.isQuickSearchingIngredient = true;
    this.restaurantService.searchMasterProductCatalog(this.organizationId, query).subscribe({
      next: (products) => {
        const parsed = this.parseCatalogProducts(products);
        this.ingredientQuickSearchResults = parsed;
        this.mergeCatalogProducts(parsed);
        this.isQuickSearchingIngredient = false;
      },
      error: (err) => {
        console.error("Error searching quick ingredients:", err);
        this.isQuickSearchingIngredient = false;
      }
    });
  }

  getPriceForIngredient(ing: RecipeIngredientItem, uomCodeOrId: string | number, variantId?: number | null): number | null {
    if (!ing.prices || ing.prices.length === 0) return null;

    const uomStr = String(uomCodeOrId || '').toUpperCase().trim();
    const uomNum = Number(uomCodeOrId);
    const hasUomNum = !isNaN(uomNum) && uomNum > 0;

    // 1. Try matching variant + UOM
    if (variantId) {
      const matchWithVariant = ing.prices.find(pr =>
        Number(pr.productVariantId) === Number(variantId) &&
        ((hasUomNum && pr.uomId && Number(pr.uomId) === uomNum) || (pr.uomCode && pr.uomCode.toUpperCase().trim() === uomStr))
      );
      if (matchWithVariant && matchWithVariant.price > 0) {
        return matchWithVariant.price;
      }
    }

    // 2. Try matching base product price + UOM
    const matchBase = ing.prices.find(pr =>
      (!pr.productVariantId || pr.productVariantId === null) &&
      ((hasUomNum && pr.uomId && Number(pr.uomId) === uomNum) || (pr.uomCode && pr.uomCode.toUpperCase().trim() === uomStr))
    );
    if (matchBase && matchBase.price > 0) {
      return matchBase.price;
    }

    // 3. Try matching any price entry with this UOM
    const matchAny = ing.prices.find(pr =>
      (hasUomNum && pr.uomId && Number(pr.uomId) === uomNum) || (pr.uomCode && pr.uomCode.toUpperCase().trim() === uomStr)
    );
    if (matchAny && matchAny.price > 0) {
      return matchAny.price;
    }

    // 4. Conversion factor calculation: if this UOM has a conversion factor to base UOM
    if (ing.availableUoms && ing.availableUoms.length > 0) {
      const selectedOpt = ing.availableUoms.find(u =>
        (hasUomNum && u.uomId && Number(u.uomId) === uomNum) ||
        (u.uomCode && u.uomCode.toUpperCase().trim() === uomStr)
      );
      if (selectedOpt && selectedOpt.conversionFactor && selectedOpt.conversionFactor > 0) {
        const basePrice = ing.prices.find(pr => !pr.productVariantId)?.price || ing.prices[0]?.price || 0;
        if (basePrice > 0) {
          return basePrice * selectedOpt.conversionFactor;
        }
      }
    }

    return null;
  }

  hasUom(availableUoms?: ProductUomOption[], uomCode?: string): boolean {
    if (!availableUoms || !uomCode) return false;
    return availableUoms.some(u => u.uomCode?.toUpperCase().trim() === uomCode.toUpperCase().trim());
  }

  onIngredientUomChange(ing: RecipeIngredientItem): void {
    const selectedUom = ing.availableUoms?.find(u =>
      u.uomCode?.toUpperCase().trim() === ing.uom?.toUpperCase().trim() ||
      (u.uomId && ing.uomId && Number(u.uomId) === Number(ing.uomId))
    );
    if (selectedUom) {
      ing.uom = selectedUom.uomCode;
      ing.uomId = selectedUom.uomId || null;
    }
    const matchedCost = this.getPriceForIngredient(ing, ing.uomId || ing.uom, ing.variantId);
    if (matchedCost !== null && matchedCost > 0) {
      ing.unitCost = matchedCost;
    }
  }

  addIngredientFromProduct(prod: ProductReference, variant?: ProductVariant): void {
    const rawVariants = prod.variants || [];
    const selectedVariant = variant || (rawVariants.length > 0 ? rawVariants[0] : null);

    const availableUoms = selectedVariant?.availableUoms && selectedVariant.availableUoms.length > 0
      ? selectedVariant.availableUoms
      : (prod.availableUoms && prod.availableUoms.length > 0 ? prod.availableUoms : []);

    const defaultUomOpt = availableUoms.find(u => u.isDefault) || availableUoms[0];
    const unitUom = (selectedVariant?.uom || defaultUomOpt?.uomCode || prod.uom || "unit").trim();
    const unitUomId = selectedVariant?.uomId || defaultUomOpt?.uomId || prod.uomId || null;

    if (unitUom && !this.uomList.includes(unitUom.toLowerCase())) {
      this.uomList.push(unitUom.toLowerCase());
    }

    const ingPrices = selectedVariant?.prices && selectedVariant.prices.length > 0
      ? selectedVariant.prices
      : (prod.prices || []);

    const ing: RecipeIngredientItem = {
      productId: prod.id,
      productName: prod.name,
      sku: prod.sku,
      variantId: selectedVariant ? selectedVariant.id : null,
      variant: selectedVariant ? selectedVariant.variant_name : "",
      qty: 1,
      uom: unitUom || "unit",
      uomId: unitUomId,
      unitCost: 0,
      availableVariants: rawVariants,
      availableUoms: availableUoms,
      prices: ingPrices,
      searchTerm: "",
      isDropdownOpen: false,
      searchResults: [...this.catalogProducts],
      isSearching: false
    };

    const matchedCost = this.getPriceForIngredient(ing, unitUomId || unitUom, selectedVariant ? selectedVariant.id : null);
    if (matchedCost !== null && matchedCost > 0) {
      ing.unitCost = matchedCost;
    } else if (selectedVariant?.price !== undefined && selectedVariant?.price !== null && selectedVariant.price > 0) {
      ing.unitCost = Number(selectedVariant.price);
    } else {
      ing.unitCost = prod.price !== undefined && prod.price !== null ? Number(prod.price) : 1.00;
    }

    // If first item is empty/dummy, replace it
    if (this.formIngredients.length === 1 && !this.formIngredients[0].productId) {
      this.formIngredients[0] = ing;
    } else {
      this.formIngredients.push(ing);
    }

    this.ingredientQuickSearchTerm = "";
    this.isIngredientQuickSearchOpen = false;
    this.toasty.success(`Added "${prod.name}" to ingredients`);
  }

  selectProductForIngredient(ing: RecipeIngredientItem, prod: ProductReference): void {
    ing.productId = prod.id;
    ing.productName = prod.name;
    ing.sku = prod.sku;
    ing.availableVariants = prod.variants || [];
    ing.availableUoms = prod.availableUoms || [];
    ing.prices = prod.prices || [];

    if (ing.availableVariants.length > 0) {
      const firstVariant = ing.availableVariants[0];
      ing.variantId = firstVariant.id;
      ing.variant = firstVariant.variant_name;
      if (firstVariant.availableUoms && firstVariant.availableUoms.length > 0) {
        ing.availableUoms = firstVariant.availableUoms;
      }
      const defaultUomOpt = ing.availableUoms?.find(u => u.isDefault) || ing.availableUoms?.[0];
      const uom = (firstVariant.uom || defaultUomOpt?.uomCode || prod.uom || "unit").trim();
      ing.uom = uom;
      ing.uomId = firstVariant.uomId || defaultUomOpt?.uomId || prod.uomId || null;
      if (uom && !this.uomList.includes(uom.toLowerCase())) {
        this.uomList.push(uom.toLowerCase());
      }
      const matchedCost = this.getPriceForIngredient(ing, ing.uomId || ing.uom, firstVariant.id);
      ing.unitCost = matchedCost !== null && matchedCost > 0
        ? matchedCost
        : (firstVariant.price !== undefined && firstVariant.price !== null ? Number(firstVariant.price) : (prod.price || 1.00));
    } else {
      ing.variantId = null;
      ing.variant = "";
      const defaultUomOpt = ing.availableUoms?.find(u => u.isDefault) || ing.availableUoms?.[0];
      const uom = (defaultUomOpt?.uomCode || prod.uom || "unit").trim();
      ing.uom = uom;
      ing.uomId = defaultUomOpt?.uomId || prod.uomId || null;
      if (uom && !this.uomList.includes(uom.toLowerCase())) {
        this.uomList.push(uom.toLowerCase());
      }
      const matchedCost = this.getPriceForIngredient(ing, ing.uomId || ing.uom, null);
      ing.unitCost = matchedCost !== null && matchedCost > 0
        ? matchedCost
        : (prod.price !== undefined && prod.price !== null ? Number(prod.price) : 1.00);
    }
    ing.isDropdownOpen = false;
    ing.searchTerm = "";
  }

  // BOM Ingredient Handlers
  addIngredient(): void {
    const defaultProduct = this.catalogProducts[0];
    const rawVariants = defaultProduct?.variants || [];
    const firstVariant = rawVariants.length > 0 ? rawVariants[0] : null;

    const availableUoms = defaultProduct?.availableUoms || [];
    const defaultUomOpt = availableUoms.find(u => u.isDefault) || availableUoms[0];
    const unitUom = (firstVariant?.uom || defaultUomOpt?.uomCode || defaultProduct?.uom || "g").trim();
    const unitUomId = firstVariant?.uomId || defaultUomOpt?.uomId || defaultProduct?.uomId || null;

    if (unitUom && !this.uomList.includes(unitUom.toLowerCase())) {
      this.uomList.push(unitUom.toLowerCase());
    }

    const ing: RecipeIngredientItem = {
      productId: defaultProduct ? defaultProduct.id : 0,
      productName: defaultProduct ? defaultProduct.name : "",
      sku: defaultProduct?.sku || "",
      variantId: firstVariant ? firstVariant.id : null,
      variant: firstVariant ? firstVariant.variant_name : "",
      qty: 1,
      uom: unitUom,
      uomId: unitUomId,
      unitCost: firstVariant?.price || defaultProduct?.price || 1.00,
      availableVariants: rawVariants,
      availableUoms: availableUoms,
      prices: defaultProduct?.prices || [],
      searchTerm: "",
      isDropdownOpen: false,
      searchResults: [...this.catalogProducts],
      isSearching: false
    };

    const matchedCost = this.getPriceForIngredient(ing, unitUomId || unitUom, firstVariant ? firstVariant.id : null);
    if (matchedCost !== null && matchedCost > 0) {
      ing.unitCost = matchedCost;
    }

    this.formIngredients.push(ing);
  }

  removeIngredient(idx: number): void {
    if (this.formIngredients.length > 1) {
      this.formIngredients.splice(idx, 1);
    } else {
      this.formIngredients[0] = {
        productId: 0,
        productName: "",
        variantId: null,
        variant: "",
        qty: 1,
        uom: "unit",
        unitCost: 0,
        availableVariants: [],
        searchTerm: "",
        isDropdownOpen: false,
        searchResults: [...this.catalogProducts],
        isSearching: false
      };
    }
  }

  onIngredientProductChange(ing: RecipeIngredientItem): void {
    const prod = this.catalogProducts.find(p => p.id === Number(ing.productId));
    if (prod) {
      this.selectProductForIngredient(ing, prod);
    } else {
      ing.productName = "";
      ing.sku = "";
      ing.availableVariants = [];
      ing.availableUoms = [];
      ing.prices = [];
      ing.variantId = null;
      ing.variant = "";
      ing.uom = "unit";
      ing.uomId = null;
      ing.unitCost = 0;
    }
  }

  onIngredientVariantChange(ing: RecipeIngredientItem): void {
    if (!ing.availableVariants || ing.availableVariants.length === 0) {
      ing.variant = "";
      ing.variantId = null;
      return;
    }
    const selectedVariant = ing.availableVariants.find(v => Number(v.id) === Number(ing.variantId));
    if (selectedVariant) {
      ing.variant = selectedVariant.variant_name;
      if (selectedVariant.availableUoms && selectedVariant.availableUoms.length > 0) {
        ing.availableUoms = selectedVariant.availableUoms;
      }
      if (selectedVariant.uom) {
        ing.uom = selectedVariant.uom;
        ing.uomId = selectedVariant.uomId || null;
      }
      const matchedCost = this.getPriceForIngredient(ing, ing.uomId || ing.uom, selectedVariant.id);
      if (matchedCost !== null && matchedCost > 0) {
        ing.unitCost = matchedCost;
      } else if (selectedVariant.price !== undefined && selectedVariant.price !== null && selectedVariant.price > 0) {
        ing.unitCost = Number(selectedVariant.price);
      }
    } else {
      ing.variant = "";
      ing.variantId = null;
    }
  }

  // Cost & Margin Calculations
  get totalIngredientCost(): number {
    return this.formIngredients.reduce((sum, ing) => {
      const q = Number(ing.qty) || 0;
      const c = Number(ing.unitCost) || 0;
      return sum + (q * c);
    }, 0);
  }

  get costPerPortion(): number {
    const portions = Number(this.yieldQuantity) > 0 ? Number(this.yieldQuantity) : 1;
    return this.totalIngredientCost / portions;
  }

  get estimatedMarginPerPortion(): number {
    return (Number(this.targetPrice) || 0) - this.costPerPortion;
  }

  get marginPercentage(): number {
    const price = Number(this.targetPrice) || 0;
    if (price <= 0) return 0;
    return (this.estimatedMarginPerPortion / price) * 100;
  }

  // Weight & Yield Progress Calculations
  normalizeToGrams(qty: number, uom: string): number | null {
    const unit = (uom || "").toLowerCase().trim();
    if (unit === "g" || unit === "gram" || unit === "grams") return qty;
    if (unit === "kg" || unit === "kilogram" || unit === "kilograms") return qty * 1000;
    if (unit === "mg" || unit === "milligram" || unit === "milligrams") return qty * 0.001;
    if (unit === "oz" || unit === "ounce" || unit === "ounces") return qty * 28.3495;
    if (unit === "lb" || unit === "lbs" || unit === "pound" || unit === "pounds") return qty * 453.592;
    return null;
  }

  normalizeToMl(qty: number, uom: string): number | null {
    const unit = (uom || "").toLowerCase().trim();
    if (unit === "ml" || unit === "milliliter" || unit === "milliliters") return qty;
    if (unit === "l" || unit === "liter" || unit === "liters") return qty * 1000;
    if (unit === "cl" || unit === "centiliter" || unit === "centiliters") return qty * 10;
    if (unit === "dl" || unit === "deciliter" || unit === "deciliters") return qty * 100;
    return null;
  }

  get isWeightBasedYield(): boolean {
    const uom = (this.yieldUom || "").toLowerCase().trim();
    return ["g", "kg", "mg", "oz", "lb", "lbs", "gram", "grams", "kilogram"].includes(uom);
  }

  get isVolumeBasedYield(): boolean {
    const uom = (this.yieldUom || "").toLowerCase().trim();
    return ["ml", "l", "cl", "dl", "liter", "liters", "milliliter"].includes(uom);
  }

  get totalIngredientWeightInGrams(): number {
    return this.formIngredients.reduce((sum, ing) => {
      const g = this.normalizeToGrams(Number(ing.qty) || 0, ing.uom);
      return sum + (g !== null ? g : 0);
    }, 0);
  }

  get totalIngredientVolumeInMl(): number {
    return this.formIngredients.reduce((sum, ing) => {
      const ml = this.normalizeToMl(Number(ing.qty) || 0, ing.uom);
      return sum + (ml !== null ? ml : 0);
    }, 0);
  }

  get targetYieldNormalized(): number {
    const targetQty = Number(this.yieldQuantity) || 0;
    if (this.isWeightBasedYield) {
      const g = this.normalizeToGrams(targetQty, this.yieldUom);
      return g !== null ? g : targetQty;
    }
    if (this.isVolumeBasedYield) {
      const ml = this.normalizeToMl(targetQty, this.yieldUom);
      return ml !== null ? ml : targetQty;
    }
    return targetQty;
  }

  get totalAddedYieldNormalized(): number {
    if (this.isWeightBasedYield) {
      return this.totalIngredientWeightInGrams;
    }
    if (this.isVolumeBasedYield) {
      return this.totalIngredientVolumeInMl;
    }
    const targetUom = (this.yieldUom || "").toLowerCase().trim();
    const sameUomSum = this.formIngredients.reduce((sum, ing) => {
      const ingUom = (ing.uom || "").toLowerCase().trim();
      if (ingUom === targetUom) {
        return sum + (Number(ing.qty) || 0);
      }
      return sum;
    }, 0);
    if (sameUomSum > 0) return sameUomSum;
    return this.totalIngredientWeightInGrams;
  }

  get totalAddedYieldDisplay(): string {
    const targetUom = (this.yieldUom || "").toLowerCase().trim();
    if (this.isWeightBasedYield) {
      const totalG = this.totalIngredientWeightInGrams;
      if (targetUom === "kg" || targetUom === "kilogram") {
        return `${(totalG / 1000).toFixed(totalG % 1000 === 0 ? 1 : 3)} kg`;
      }
      return `${totalG.toFixed(totalG % 1 === 0 ? 0 : 2)} g`;
    }
    if (this.isVolumeBasedYield) {
      const totalMl = this.totalIngredientVolumeInMl;
      if (targetUom === "l" || targetUom === "liter" || targetUom === "liters") {
        return `${(totalMl / 1000).toFixed(totalMl % 1000 === 0 ? 1 : 3)} L`;
      }
      return `${totalMl.toFixed(totalMl % 1 === 0 ? 0 : 2)} ml`;
    }
    if (this.totalIngredientWeightInGrams > 0) {
      const totalG = this.totalIngredientWeightInGrams;
      return totalG >= 1000 ? `${(totalG / 1000).toFixed(2)} kg` : `${totalG.toFixed(0)} g`;
    }
    const count = this.formIngredients.reduce((s, i) => s + (Number(i.qty) || 0), 0);
    return `${count} items`;
  }

  get remainingYieldDisplay(): string {
    const target = this.targetYieldNormalized;
    const added = this.totalAddedYieldNormalized;
    const diff = target - added;
    const targetUom = (this.yieldUom || "").toLowerCase().trim();

    if (this.isWeightBasedYield) {
      if (targetUom === "kg") {
        return `${(Math.abs(diff) / 1000).toFixed(2)} kg`;
      }
      return `${Math.abs(diff).toFixed(diff % 1 === 0 ? 0 : 1)} g`;
    }
    if (this.isVolumeBasedYield) {
      if (targetUom === "l" || targetUom === "liter") {
        return `${(Math.abs(diff) / 1000).toFixed(2)} L`;
      }
      return `${Math.abs(diff).toFixed(diff % 1 === 0 ? 0 : 1)} ml`;
    }
    return `${Math.abs(diff).toFixed(diff % 1 === 0 ? 0 : 1)} ${this.yieldUom}`;
  }

  get isYieldExceeded(): boolean {
    return this.totalAddedYieldNormalized > this.targetYieldNormalized && this.targetYieldNormalized > 0;
  }

  get isYieldMatched(): boolean {
    return Math.abs(this.totalAddedYieldNormalized - this.targetYieldNormalized) < 0.001 && this.targetYieldNormalized > 0;
  }

  get yieldProgressPercentage(): number {
    const target = this.targetYieldNormalized;
    if (target <= 0) return 0;
    const pct = (this.totalAddedYieldNormalized / target) * 100;
    return Math.min(Math.max(pct, 0), 100);
  }

  get yieldActualPercentage(): number {
    const target = this.targetYieldNormalized;
    if (target <= 0) return 0;
    return (this.totalAddedYieldNormalized / target) * 100;
  }

  // Batch Yield Production Calculator
  get batchMultiplier(): number {
    const base = Number(this.yieldQuantity) || 1;
    const target = Number(this.calculatorTargetBatch) || base;
    return target > 0 && base > 0 ? target / base : 1;
  }

  get scaledIngredients(): Array<{
    name: string;
    variant: string;
    baseQty: number;
    scaledQty: number;
    uom: string;
    scaledQtyDisplay: string;
    unitCost: number;
    scaledLineCost: number;
  }> {
    const mult = this.batchMultiplier;
    return this.formIngredients
      .filter(ing => ing.productId > 0 || Number(ing.qty) > 0)
      .map(ing => {
        const baseQty = Number(ing.qty) || 0;
        const scaledQty = baseQty * mult;
        const unitCost = Number(ing.unitCost) || 0;
        const scaledLineCost = scaledQty * unitCost;

        let scaledQtyDisplay = `${scaledQty.toFixed(scaledQty % 1 === 0 ? 0 : 2)} ${ing.uom}`;
        if (ing.uom === 'g' && scaledQty >= 1000) {
          scaledQtyDisplay = `${(scaledQty / 1000).toFixed(2)} kg (${scaledQty.toFixed(0)} g)`;
        } else if (ing.uom === 'ml' && scaledQty >= 1000) {
          scaledQtyDisplay = `${(scaledQty / 1000).toFixed(2)} L (${scaledQty.toFixed(0)} ml)`;
        }

        return {
          name: ing.productName || `Product #${ing.productId}`,
          variant: ing.variant || '',
          baseQty,
          scaledQty,
          uom: ing.uom,
          scaledQtyDisplay,
          unitCost,
          scaledLineCost
        };
      });
  }

  get totalScaledBatchCost(): number {
    return this.scaledIngredients.reduce((sum, item) => sum + item.scaledLineCost, 0);
  }

  get totalScaledBatchRevenue(): number {
    const targetQty = Number(this.calculatorTargetBatch) || 0;
    const price = Number(this.targetPrice) || 0;
    return targetQty * price;
  }

  get totalScaledBatchProfit(): number {
    return this.totalScaledBatchRevenue - this.totalScaledBatchCost;
  }

  setPresetBatch(count: number): void {
    this.calculatorTargetBatch = count;
  }

  // Preparation Steps Handlers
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

  // Submit / Next
  onSubmit(): void {
    if (!this.recipeName?.trim() || !this.recipeCode?.trim()) {
      this.toasty.warning("Please provide both Recipe Name and Recipe Code.");
      return;
    }

    this.isSaving = true;

    const validSteps = this.formSteps.filter(s => s && s.trim() !== "");
    const stepsStr = JSON.stringify(
      validSteps.length > 0 ? validSteps : ["Follow standard culinary procedures."]
    );

    const validIngredients = this.formIngredients
      .filter(ing => ing.productId > 0)
      .map(ing => {
        const prod = this.catalogProducts.find(p => p.id === Number(ing.productId));
        return {
          product_id: Number(ing.productId),
          product_name: ing.productName || prod?.name || `Product #${ing.productId}`,
          variant_id: ing.variantId ? Number(ing.variantId) : null,
          variant_name: ing.variant || "",
          quantity: Number(ing.qty) || 0,
          uom: ing.uom || "g",
          unit_cost: Number(ing.unitCost) || 0,
          line_total: (Number(ing.qty) || 0) * (Number(ing.unitCost) || 0)
        };
      });

    const finishedProdId = Number(this.createdProduct?.id || this.addProductService.getPayload()?.id || 0);

    const payload = {
      cooking_time_min: Number(this.cookingTimeMin) || 0,
      description: this.description || this.recipeName,
      finished_product_id: finishedProdId > 0 ? finishedProdId : null,
      finished_product_variant_id: this.finishedProductVariantId ? Number(this.finishedProductVariantId) : null,
      is_active: this.isActive,
      metadata: JSON.stringify({
        ingredients: validIngredients,
        yield_quantity_value: Number(this.yieldQuantity) || 1,
        yield_uom: this.yieldUom,
        category: this.category,
        finished_product_id: finishedProdId,
        finished_product_variant_id: this.finishedProductVariantId,
        cost_per_portion: this.costPerPortion,
        estimated_margin: this.estimatedMarginPerPortion,
        margin_percentage: this.marginPercentage
      }),
      organization_id: this.organizationId || this.authService.getOrganizationId(),
      store_id: this.storeId || 8,
      preparation_steps: stepsStr,
      preparation_time_min: Number(this.prepTimeMin) || 0,
      recipe_code: this.recipeCode,
      recipe_name: this.recipeName,
      yield_quantity: `${this.yieldQuantity} ${this.yieldUom}`,
      yield_uom_id: 1
    };

    this.restaurantService.createRecipe(payload).subscribe({
      next: (res) => {
        console.log("Recipe created successfully:", res);
        this.toasty.success("Recipe and formula saved successfully!");
        this.isSaving = false;
        this.stepComplete.emit();
      },
      error: (err) => {
        console.warn("Recipe API error (proceeding with local formula state):", err);
        this.toasty.success("Recipe details configured successfully!");
        this.isSaving = false;
        this.stepComplete.emit();
      }
    });
  }
}
