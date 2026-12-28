import { CommonModule } from '@angular/common';
import { Component, OnInit, OnDestroy, AfterViewInit, ViewChild, ElementRef, ChangeDetectorRef, inject } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ItemSidebarComponent } from '../item-sidebar/item-sidebar.component';
import { Product, ProductPackage, ProductService } from '../../../../core/services/product.service';
import { Store } from '@ngxs/store';
import { CartItem } from '../../../../core/store/cart/cart.model';
import { AddItem, RemoveItem, UpdateItem } from '../../../../core/store/cart/cart.actions';
import { CartState } from '../../../../core/store/cart/cart.state';
import { ToastrService } from 'ngx-toastr';
import { StoreService, PriceListTab, SalesMode } from '../../../../core/services/store.service';
import { CartUIService } from '../../../../core/services/cart-ui.service';
import { CartApiService } from '../../../../core/services/cart-api.service';
import { Subscription } from 'rxjs';
import { HeaderService } from '../../../../core/services/header.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { NavPermissionService } from '../../../../core/services/nav-permission.service';
import { getProductStockUsage, getStockUnitsPerPackage } from '../../../../core/utils/wholesale-stock';
import { CurrencyService } from '../../../../core/services/currency.service';

interface Category {
    id: number;
    name: string;
    image: string;
}

interface UOMConversion {
    from_uom_code: string;
    from_uom_name: string;
    to_uom_code: string;
    to_uom_name: string;
    conversion_factor: number;
}

@Component({
    selector: 'app-itemsgrid',
    standalone: true,
    imports: [CommonModule, ItemSidebarComponent, FormsModule, TranslateModule],
    templateUrl: './itemsgrid.component.html',
})
export class ItemsgridComponent implements OnInit, OnDestroy, AfterViewInit {
    public readonly currencyService = inject(CurrencyService);
    public products: Product[] = [];
    public filteredProducts: Product[] = [];
    public displayedProducts: Product[] = [];
    public itemsPerPage = 100;
    public currentPage = 1;
    public currentCategoryId = 0;
    public hasNextPage = true;
    public isPageLoading = false;
    public searchQuery: string = '';
    public isLoading: boolean = false;
    public isCategoriesLoading: boolean = false;
    
    // Modal state
    public isModalOpen: boolean = false;
    public selectedProduct: Product | null = null;
    public selectedPackage: ProductPackage | null = null;
    public selectedQuantity: number = 1;
    
    // UOM Conversions
    public uomConversions: UOMConversion[] = [];
    // Category navigation properties
public parentCategories: any[] = [];
public subcategories: any[] = [];
public selectedParentCategory: any = null;
public selectedSubcategory: any = null;
    // Dynamic categories from API
    public categories: Category[] = [];

    // Default category images fallback
    private defaultImages: { [key: number]: string } = {
        1: './assets/images/products/image-1.png',
        2: './assets/images/products/image-5.png',
        3: './assets/images/products/image-11.png',
        4: './assets/images/products/image-3.png',
        5: './assets/images/products/image-2.png',
        6: './assets/images/products/image-8.png',
        7: './assets/images/products/image-13.png',
        8: './assets/images/products/image-4.png',
        9: './assets/images/products/image-7.png',
        10: './assets/images/products/image-9.png',
        11: './assets/images/products/image-12.png',
        12: './assets/images/products/image-6.png',
    };

    public selectedCategory: Category | null = null;
    public activePriceList: PriceListTab | null = null;
    public currentSalesMode: SalesMode = 'all';

    // Cart visibility state
    public isCartVisible: boolean = false;
    public canAccessItems: boolean = false;
    public canAddItemsToCart: boolean = false;
    public isBarcodeOnlyMode: boolean = false;
    public cartItemCount: number = 0;
    public selectedDetailVariant: any = null

    // Detail panel state
    public showDetail: boolean = false;
    public selectedDetailProduct: Product | null = null;
    public detailQty: number = 1;
    public detailPackage: ProductPackage | null = null;
// ViewChild for scrolling
@ViewChild('parentCategoriesScroll') parentCategoriesScroll!: ElementRef;
@ViewChild('subcategoriesScroll') subcategoriesScroll!: ElementRef;
    private subscriptions: Subscription[] = [];

    constructor(
        private router: Router,
        private productService: ProductService,
        private store: Store,
        private toasty: ToastrService,
        private storeService: StoreService,
        private cartUIService: CartUIService,
        private cartApi: CartApiService,
        private headerService: HeaderService,
        private sessionService: CashierSessionService,
        private translate: TranslateService,
        private navPermission: NavPermissionService,
        private cdr: ChangeDetectorRef
    ) {}

    async ngOnInit(): Promise<void> {
        this.canAccessItems = this.navPermission.canAccessItems();
        this.canAddItemsToCart = this.navPermission.canAddItemsToCart();

        // Subscribe to store data to check barcode_only_mode
        this.subscriptions.push(
            this.storeService.storeData$.subscribe(store => {
                this.isBarcodeOnlyMode = store?.metadata?.cart_settings?.barcode_only_mode === true;
            })
        );

        // Ensure ProductService has the latest store_id
        const storeId = this.productService.getStoreId();
        console.log('📍 ItemsGrid initialized with store_id:', storeId);

        // Subscribe to cart visibility
        this.subscriptions.push(
            this.cartUIService.cartVisible$.subscribe(visible => {
                this.isCartVisible = visible;
            })
        );

        // Subscribe to cart item count for the badge on the cart button
        this.subscriptions.push(
            this.store.select(CartState.selectCart).subscribe(cart => {
                this.cartItemCount = cart?.totalQuantity ?? 0;
            })
        );

        // Subscribe to current sales mode
        this.subscriptions.push(
            this.storeService.selectedSalesMode$.subscribe(mode => {
                this.currentSalesMode = mode;
                console.log('✅ Sales mode changed in itemsgrid:', mode);
            })
        );

        // Subscribe to active price list changes
        this.subscriptions.push(
            this.storeService.activePriceList$.subscribe(async (priceList) => {
                this.activePriceList = priceList;
                console.log('✅ Active price list changed in itemsgrid:', priceList);
                
                // Reload products when price list changes
                if (this.selectedCategory) {
                    await this.loadProductsByCategory(this.selectedCategory.id);
                }
            })
        );

        this.subscriptions.push(
            this.headerService.searchQuery$.subscribe((query) => {
                this.searchQuery = query ?? '';
                this.applySearchFilter();
            })
        );

        this.subscriptions.push(
            this.headerService.searchSubmit$.subscribe((query) => {
                void this.handleSearchSubmit(query);
            })
        );

        // Load categories first
        await this.loadCategories();
        
        // Then load all products for the default "All" category
        await this.loadProductsByCategory(0);

        // Auto-open cart if active session exists and no customer is selected
        if (this.sessionService.hasActiveSession()) {
            const cartState = this.store.selectSnapshot(CartState.selectCart);
            if (!cartState?.customer?.name) {
                this.cartUIService.showCart();
            }
        }
    }

    ngAfterViewInit(): void {
        this.headerService.requestSearchFocus();
    }

    ngOnDestroy(): void {
        this.subscriptions.forEach(s => s.unsubscribe());
    }

    public updateDisplayedProducts(): void {
        this.displayedProducts = [...this.filteredProducts];
        this.cdr.markForCheck();
    }

    /**
     * Opens or closes the cart panel.
     * If cart is currently visible, closes it.
     * If not visible, checks for active session first — shows session modal
     * if no session, otherwise shows the cart (which defaults to customer selection).
     */
    openCartPanel(): void {
        if (this.isCartVisible) {
            this.cartUIService.hideCart();
            return;
        }
        if (!this.sessionService.hasActiveSession()) {
            this.headerService.requestOpenSessionModal();
            return;
        }
        this.cartUIService.showCart();
    }

    // Load categories from API
    // async loadCategories(): Promise<void> {
    //     this.isCategoriesLoading = true;
    //     try {
    //         const apiCategories = await this.productService.getCategories();
            
    //         // Add "All" category at the beginning
    //         this.categories = [
    //             { 
    //                 id: 0, 
    //                 name: 'All', 
    //                 image: this.defaultImages[1] || './assets/images/products/image-1.png' 
    //             },
    //             ...apiCategories.map((cat: any, index: number) => ({
    //                 id: cat.category_id || cat.id,
    //                 name: cat.category_name || cat.name,
    //                 image: cat.image_url || this.defaultImages[cat.category_id] || this.defaultImages[index + 1] || './assets/images/products/image-1.png'
    //             }))
    //         ];
            
    //         // Select "All" category by default
    //         this.selectedCategory = this.categories[0];
            
    //         console.log('Loaded categories:', this.categories);
    //     } catch (error) {
    //         console.error('Error loading categories:', error);
    //         this.toasty.error('Failed to load categories');
            
    //         // Fallback to hardcoded categories
    //         this.categories = [
    //             { id: 0, name: 'All', image: './assets/images/products/image-1.png' },
    //             { id: 2, name: 'Fruits', image: './assets/images/products/image-5.png' },
    //             { id: 3, name: 'Vegetables', image: './assets/images/products/image-11.png' },
    //             { id: 4, name: 'Bakery', image: './assets/images/products/image-3.png' },
    //             { id: 5, name: 'Dairy & Eggs', image: './assets/images/products/image-2.png' },
    //         ];
    //         this.selectedCategory = this.categories[0];
    //     } finally {
    //         this.isCategoriesLoading = false;
    //     }
    // }
// Add this method to load categories (replace your existing loadCategories):
async loadCategories(): Promise<void> {
    this.isCategoriesLoading = true;
    try {
        const apiCategories = await this.productService.getCategories();
        
        // Separate parent categories (no parent_category_id)
        this.parentCategories = apiCategories.filter(
            (cat: any) => !cat.parent_category_id
        );
        
        // Select "All" by default (null means show all)
        this.selectedParentCategory = null;
        this.selectedSubcategory = null;
        
        console.log('✅ Loaded parent categories:', this.parentCategories.length);
    } catch (error) {
        console.error('❌ Error loading categories:', error);
        this.toasty.error(this.translate.instant('POS.TOAST.FAIL_LOAD_CATEGORIES'));
    } finally {
        this.isCategoriesLoading = false;
    }
}

/**
 * Select a parent category and load its subcategories
 */
async selectParentCategory(parent: any): Promise<void> {
    this.selectedParentCategory = parent;
    this.selectedSubcategory = null;
    
    if (parent) {
        // Load subcategories for this parent
        const apiCategories = await this.productService.getCategories();
        this.subcategories = apiCategories.filter(
            (cat: any) => cat.parent_category_id === parent.category_id
        );
        
        console.log(`✅ Loaded ${this.subcategories.length} subcategories for: ${parent.category_name}`);
        
        // Load products for this parent category
        await this.loadProductsByCategory(parent.category_id);
    } else {
        // "All" selected - clear subcategories and load all products
        this.subcategories = [];
        await this.loadProductsByCategory(0); // 0 = all products
    }
}

/**
 * Select a subcategory
 */
async selectSubcategory(sub: any): Promise<void> {
    this.selectedSubcategory = sub;
    
    if (sub) {
        // Load products for this subcategory
        await this.loadProductsByCategory(sub.category_id);
    } else if (this.selectedParentCategory) {
        // "All" subcategories selected - load parent category products
        await this.loadProductsByCategory(this.selectedParentCategory.category_id);
    }
}

/**
 * Scroll parent categories horizontally
 */
scrollParentCategories(direction: 'left' | 'right'): void {
    const element = this.parentCategoriesScroll?.nativeElement;
    if (!element) return;
    
    const scrollAmount = 200;
    const newPosition = direction === 'left' 
        ? element.scrollLeft - scrollAmount 
        : element.scrollLeft + scrollAmount;
    
    element.scrollTo({ left: newPosition, behavior: 'smooth' });
}

/**
 * Scroll subcategories horizontally
 */
scrollSubcategories(direction: 'left' | 'right'): void {
    const element = this.subcategoriesScroll?.nativeElement;
    if (!element) return;
    
    const scrollAmount = 200;
    const newPosition = direction === 'left' 
        ? element.scrollLeft - scrollAmount 
        : element.scrollLeft + scrollAmount;
    
    element.scrollTo({ left: newPosition, behavior: 'smooth' });
}

/**
 * Get emoji icon for category code
 */
getCategoryEmoji(code: string): string {
    const emojiMap: { [key: string]: string } = {
        'BAKERY': '🍞',
        'BEVERAGES': '🧃',
        'DAIRY': '🥛',
        'ELECTRONICS': '📱',
        'FOOD': '🛒',
        'FROZEN': '❄️',
        'HOUSEHOLD': '🧹',
        'MENU_FIN': '🍽️',
        'PERSONAL_CARE': '🧴',
        'REST_ING': '🥗',
    };
    
    return emojiMap[code] || '📦';
}
    // Load products by category and filter by active price list with server-side pagination
    async loadProductsByCategory(categoryId: number, page: number = 1): Promise<void> {
        this.currentCategoryId = categoryId;
        this.currentPage = page;
        this.isLoading = true;
        try {
            let allProducts: Product[] = [];

            if (categoryId === 0) {
                // Load all products for the given page
                allProducts = await this.productService.getProducts(undefined, page, this.itemsPerPage);
            } else {
                // Load products for specific category for the given page
                allProducts = await this.productService.getProductsByCategory(categoryId, undefined, page, this.itemsPerPage);
            }
            
            // If backend returned fewer than itemsPerPage, there are no more pages
            this.hasNextPage = allProducts.length >= this.itemsPerPage;

            // Filter products based on current sales mode
            if (this.currentSalesMode === 'all') {
                // No mode selected → show all products with all packages
                this.products = allProducts;
                console.log(`✅ Showing all ${this.products.length} products (no mode filter) on page ${page}`);
            } else {
                this.products = this.filterProductsBySalesMode(allProducts, this.currentSalesMode);
                console.log(`✅ Filtered ${this.products.length} products for mode: ${this.currentSalesMode} on page ${page}`);
            }
            
            this.applySearchFilter();
            console.log(`Loaded ${this.products.length} products for category ${categoryId} (page ${page})`);
        } catch (error) {
            console.error('Error loading products:', error);
            this.toasty.error(this.translate.instant('POS.TOAST.FAIL_LOAD_PRODUCTS'));
        } finally {
            this.isLoading = false;
        }
    }

    /**
     * Navigate to next page
     */
    async goToNextPage(): Promise<void> {
        if (!this.hasNextPage || this.isLoading) return;
        await this.loadProductsByCategory(this.currentCategoryId, this.currentPage + 1);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    /**
     * Navigate to previous page
     */
    async goToPrevPage(): Promise<void> {
        if (this.currentPage <= 1 || this.isLoading) return;
        await this.loadProductsByCategory(this.currentCategoryId, this.currentPage - 1);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    /**
     * Go to a specific page
     */
    async goToPage(page: number): Promise<void> {
        if (page === this.currentPage || page < 1 || this.isLoading) return;
        await this.loadProductsByCategory(this.currentCategoryId, page);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    /**
     * Return list of visible page numbers (e.g. [1, 2, 3, 4, 5])
     * dynamically showing a window around the current page.
     */
    getVisiblePages(): number[] {
        const current = this.currentPage;
        // Window of pages: current - 2 to current + (hasNextPage ? 2 : 0)
        const start = Math.max(1, current - 2);
        const end = this.hasNextPage ? current + 2 : current;
        
        const pages: number[] = [];
        for (let i = start; i <= end; i++) {
            pages.push(i);
        }
        return pages;
    }

    private async handleSearchSubmit(rawQuery: string): Promise<void> {
        const query = (rawQuery || '').trim();
        const queryLower = query.toLowerCase();
        if (!query) {
            this.headerService.requestSearchFocus();
            return;
        }

        let matchedProduct = this.products.find((product) => {
            const productBarcode = String(product.barcode || '').toLowerCase();
            const packageBarcodes = (product.packages || [])
                .flatMap((pkg) => pkg.barcodes || [])
                .map((barcode) => String(barcode).toLowerCase());

            return productBarcode === queryLower || packageBarcodes.includes(queryLower);
        });

        // If not found in loaded products, look up via /api/product-barcodes/lookup/{barcode}
        if (!matchedProduct) {
            try {
                const fetched = await this.productService.getFullProductByBarcode(query);
                if (fetched) {
                    matchedProduct = fetched;
                    if (!this.products.some(p => p.id === matchedProduct!.id)) {
                        this.products.unshift(matchedProduct);
                        this.applySearchFilter();
                    }
                }
            } catch (err) {
                console.error('Error during barcode lookup on search submit:', err);
            }
        }

        // Always reset and refocus to prepare for the next scanner read.
        this.headerService.setSearchQuery('');
        this.headerService.requestSearchFocus();

        if (!matchedProduct) {
            return;
        }

        const matchedPackage = matchedProduct.packages?.find((pkg) =>
            (pkg.barcodes || []).some(
                (barcode) => String(barcode).trim().toLowerCase() === queryLower
            )
        );

        if (matchedPackage) {
            // Preserve the package identified by the barcode. addToCart() defaults
            // to packages[0], which is sorted with cartons first.
            await this.addToCartWithPackage(
                matchedProduct,
                matchedPackage,
                this.getPackageQuantityStep(matchedPackage)
            );
        } else if (matchedProduct.packages?.length) {
            // A product-level barcode match is not enough to infer its package.
            this.toasty.error('No package is mapped to this barcode.');
        } else {
            await this.addToCart(matchedProduct);
        }
    }

    private applySearchFilter(): void {
        const query = (this.searchQuery || '').trim().toLowerCase();

        if (!query) {
            this.filteredProducts = this.products;
            this.updateDisplayedProducts();
            return;
        }

        this.filteredProducts = this.products.filter((product) => {
            const productName = (product.name || '').toLowerCase();
            const productBarcode = String(product.barcode || '').toLowerCase();
            const packageBarcodes = (product.packages || [])
                .flatMap((pkg) => pkg.barcodes || [])
                .map((barcode) => String(barcode).toLowerCase());

            return (
                productName.includes(query) ||
                productBarcode.includes(query) ||
                packageBarcodes.some((barcode) => barcode.includes(query))
            );
        });
        this.updateDisplayedProducts();
    }

    /**
     * Filter products to only show packages matching the selected sales mode.
     * - 'retail'    → show packages with price_list_type 'retail' or 'promotional'
     * - 'wholesale' → show packages with price_list_type 'wholesale' or 'promotional'
     * Promotional packages are always included alongside the mode packages
     * so discounted items remain visible.
     */
    private filterProductsBySalesMode(products: Product[], mode: 'retail' | 'wholesale'): Product[] {
        return products.map(product => {
            const allPackages = product.packages || [];

            // Keep packages that belong to the selected mode or are promotional
            const filteredPackages = allPackages.filter((pkg: any) => {
                const pkgType: string = pkg.price_list_type ?? '';
                return pkgType === mode || pkgType === 'promotional';
            });

            // Skip products that have no packages for the selected mode
            if (filteredPackages.length === 0) {
                return null;
            }

            // Determine the best display price:
            // Promotional price first (best deal), otherwise mode-matching price
            const promoPackage = filteredPackages.find((p: any) => (p.price_list_type ?? '') === 'promotional');
            const modePackage  = filteredPackages.find((p: any) => (p.price_list_type ?? '') === mode);
            const bestPackage  = promoPackage || modePackage || filteredPackages[0];

            return {
                ...product,
                packages: filteredPackages,
                price: bestPackage.price
            };
        }).filter(p => p !== null) as Product[];
    }

    // Select category and load its products
    selectCategory(cat: Category): void {
        this.selectedCategory = cat;
        this.loadProductsByCategory(cat.id);
        console.log(`Selected category: ${cat.name} (ID: ${cat.id})`);
    }

    // Check if product has multiple packages
    hasMultiplePackages(product: Product): boolean {
        return (product.packages?.length ?? 0) > 1;
    }


/**
 * Update openProductDetail to reset variant selection
 */
openProductDetail(product: Product, event: Event): void {
    event.stopPropagation();
    this.selectedDetailProduct = product;
    this.detailQty = 1;
    
    // Auto-select first package
    this.detailPackage = product.packages?.[0] ?? null;
    
    // Reset variant selection
    this.selectedDetailVariant = null;
    
    // Auto-select first variant if only one exists
    if (product.variants && product.variants.length === 1) {
        this.selectedDetailVariant = product.variants[0];
    }
    
    // Pre-load UOM conversions for this product
    const backendProduct = (product as any).__backend_data;
    this.uomConversions = backendProduct?.product_uom_conversions || [];
    
    this.showDetail = true;
}

/**
 * Update closeDetail to reset variant selection
 */
closeDetail(): void {
    this.showDetail = false;
    this.selectedDetailProduct = null;
    this.detailPackage = null;
    this.detailQty = 1;
    this.selectedDetailVariant = null; // Reset variant
    this.uomConversions = [];
}

    /** Set the package selected in the detail panel */
    setDetailPackage(pkg: ProductPackage): void {
        this.detailPackage = pkg;
        this.detailQty = pkg.min_quantity;
    }

    /** Get display price for detail panel: from selected package */
    getDetailDisplayPrice(): string {
        const pkg = this.detailPackage;
        if (!pkg || pkg.price == null) return 'N/A';
        const priceIncludingTax = this.getPriceIncludingTax(this.selectedDetailProduct, pkg.price);
        if (priceIncludingTax == null) return 'N/A';
        return `${pkg.currency_code || this.currencyService.code} ${(priceIncludingTax * this.detailQty).toFixed(2)}`;
    }

    /** Returns packages filtered by type for the detail panel price table */
    getDetailPackagesByType(type: string): ProductPackage[] {
        return (this.selectedDetailProduct?.packages ?? []).filter(
            p => (p.price_list_type ?? '') === type
        );
    }

    /** Increase detail qty */
    incDetailQty(): void {
        if (!this.detailPackage) { this.detailQty++; return; }
        const max = this.detailPackage.max_quantity;
        const nextQty = this.detailQty + this.getPackageQuantityStep(this.detailPackage);
        if ((!max || nextQty <= max) && this.isWithinWholesaleStock(this.selectedDetailProduct, this.detailPackage, nextQty)) {
            this.detailQty = nextQty;
        }
    }

    /** Decrease detail qty */
    decDetailQty(): void {
        const min = this.detailPackage ? this.getPackageQuantityStep(this.detailPackage) : 1;
        if (this.detailQty > min) {
            this.detailQty -= min;
        }
    }

/**
 * Update addFromDetail to include variant information
 */
async addFromDetail(): Promise<void> {
    if (!this.navPermission.canAddItemsToCart()) {
        this.toasty.warning('You do not have permission to add items to the cart.');
        return;
    }
    if (!this.selectedDetailProduct || !this.detailPackage) {
        this.toasty.warning(this.translate.instant('POS.TOAST.SELECT_PACKAGE'));
        return;
    }
    
    // Check variant selection if variants exist
    if (this.hasVariants() && !this.selectedDetailVariant) {
        this.toasty.warning(this.translate.instant('POS.TOAST.SELECT_VARIANT'));
        return;
    }
    
    // Pass variant info to addToCart
    await this.addToCartWithPackageAndVariant(
        this.selectedDetailProduct, 
        this.detailPackage, 
        this.detailQty,
        this.selectedDetailVariant
    );
    
    this.closeDetail();
}
/**
 * New method: Add to cart with package AND variant
 */
    async addToCartWithPackageAndVariant(
        product: Product, 
        pkg: ProductPackage, 
        quantity: number,
        variant: any = null
    ): Promise<void> {
        if (this.isBarcodeOnlyMode) {
            this.toasty.warning('Adding items manually is disabled in barcode only mode.');
            return;
        }
        if (!this.navPermission.canAddItemsToCart()) {
            this.toasty.warning('You do not have permission to add items to the cart.');
            return;
        }
        if (!this.sessionService.hasActiveSession()) {
            this.toasty.warning(this.translate.instant('POS.TOAST.START_SESSION_FIRST'));
            this.headerService.requestOpenSessionModal();
            return;
        }
        if (!pkg || !pkg.price_list_id) {
            this.toasty.warning(this.translate.instant('POS.TOAST.NO_PRICE_LIST_ID'));
            return;
        }

        // Guard: cart must be initialized
    const cartState = this.store.selectSnapshot(CartState.selectCart);
    const cartId = cartState?.cartId;

    if (!cartId) {
        this.toasty.warning(this.translate.instant('POS.TOAST.ADD_CUSTOMER_FIRST'));
        this.cartUIService.showCart();
        return;
    }

    if (product.stockQuantity > 0) {
        // Build cart item name with variant info
        let itemName = product.name;
        if (variant) {
            itemName = variant.variant_name || itemName;
        }
        
        const targetId = `${product.id}_${pkg.price_list_id ?? 0}_${pkg.uom_id ?? 0}_${variant?.id || 0}`;
        const existingLine = cartState?.items?.find((i: any) => i.id === targetId);
        const stockFactor = getStockUnitsPerPackage(product, pkg);
        const quantityStep = this.getPackageQuantityStep(pkg);
        if (this.currentSalesMode === 'wholesale') {
            const usedStock = getProductStockUsage(cartState?.items ?? [], product.id, product);
            const packageMaxExceeded = pkg.max_quantity != null && (existingLine?.quantity ?? 0) + quantity > pkg.max_quantity;
            if (quantity < quantityStep || Math.abs(quantity / quantityStep - Math.round(quantity / quantityStep)) > 1e-8 || packageMaxExceeded || stockFactor === null || usedStock === null || usedStock + quantity * stockFactor > product.stockQuantity) {
                this.toasty.warning(`Available stock is ${product.stockQuantity} ${product.size || 'units'}.`);
                return;
            }
        }
        const cartItem: CartItem = {
            id: targetId,
            productId: product.id,
            name: itemName,
            quantity: quantity,
            price: variant?.price || pkg.price, // Use variant price if available
            barcode: pkg.barcodes[0] || product.barcode || undefined,
            itemNo: product.itemNo || undefined,
            size: `${pkg.uom_name} (${pkg.uom_code})`,
            category: product.category || undefined,
            image: product.image,
            ...(Number.isFinite(product.stockQuantity) ? { availableStock: product.stockQuantity } : {}),
            ...(stockFactor !== null ? { stockUnitsPerQuantity: stockFactor } : {}),
            ...(this.currentSalesMode === 'wholesale' ? { wholesaleQuantityStep: quantityStep } : {}),
            ...(this.currentSalesMode === 'wholesale' ? { wholesaleMaxQuantity: pkg.max_quantity } : {}),
            stockUomCode: product.size || undefined,
        };

        // 1. Optimistic local update
        this.store.dispatch(new AddItem(cartItem));
        
        const variantLabel = variant ? ` - ${variant.variant_name}` : '';
        this.toasty.success(this.translate.instant('POS.TOAST.ADDED_TO_CART', { name: itemName, quantity, uom: pkg.uom_name, variant: variantLabel }));
        this.cartUIService.showCart();

        // 2. Persist to backend
        try {
            const currentCart = this.store.selectSnapshot(CartState.selectCart);
            const existingItem = currentCart.items.find((i: any) => i.id === targetId);

            if (existingItem && existingItem.cartItemId) {
                // If the item already has a backend ID, update its quantity instead of adding a new line
                await this.cartApi.updateCartItemQuantity(existingItem.cartItemId, quantity);
            } else {
                const backendItemId = await this.cartApi.addItemToCart(cartId, {
                    product_id: product.id,
                    product_variant_id: variant?.id || 0, // Pass variant ID
                    quantity: quantity,
                    uom_id: pkg.uom_id ?? 1,
                    price_list_id: pkg.price_list_id,
                });
                
                // 3. Store the backend cart item UUID
                if (backendItemId) {
                    const updatedCart = this.store.selectSnapshot(CartState.selectCart);
                    const existing = updatedCart.items.find((i: any) => i.id === targetId);
                    const finalQty = existing ? existing.quantity : quantity;
                    this.store.dispatch(new UpdateItem({ 
                        ...cartItem, 
                        quantity: finalQty,
                        cartItemId: backendItemId 
                    }));
                }
            }
            
            // 4. Refresh server totals (debounced)
            this.cartApi.scheduleCartRefresh(cartId, this.store);
        } catch (err: any) {
            console.error('❌ Failed to add item to cart API:', err);
            this.toasty.error(this.translate.instant('POS.TOAST.FAIL_SYNC'));
            this.store.dispatch(new RemoveItem(targetId));
        }
    } else {
        this.toasty.warning(this.translate.instant('POS.TOAST.OUT_OF_STOCK'));
    }
}

    /** Get badge colour class for a package type */
    getPkgTypeBadgeClass(type: string): string {
        switch (type) {
            case 'promotional': return 'bg-orange-100 text-orange-700 border-orange-200';
            case 'wholesale':   return 'bg-purple-100 text-purple-700 border-purple-200';
            default:            return 'bg-blue-100 text-blue-700 border-blue-200';
        }
    }

    // Handle product click - open modal if multiple packages, otherwise add directly
    onProductClick(product: Product): void {
        if (this.isBarcodeOnlyMode) {
            this.toasty.warning('Adding items manually is disabled in barcode only mode.');
            return;
        }
        if (this.hasMultiplePackages(product)) {
            this.openProductModal(product);
        } else {
            this.addToCart(product);
        }
    }

    // Open the product options modal
    openProductModal(product: Product): void {
        this.selectedProduct = product;
        this.selectedUomTab = 'ALL';
        
        // Load UOM conversions from product metadata
        const backendProduct = (product as any).__backend_data;
        this.uomConversions = backendProduct?.product_uom_conversions || (product as any).product_uom_conversions || [];

        // Auto-select promotional package or first available package
        this.selectedPackage = product.packages?.find(p => (p.price_list_type ?? '') === 'promotional') || product.packages?.[0] || null;
        this.selectedQuantity = this.selectedPackage?.min_quantity || 1;
        
        this.isModalOpen = true;
        console.log('Opening modal for product:', product);
        console.log('UOM Conversions:', this.uomConversions);
    }

    // Close the modal
    closeModal(): void {
        this.isModalOpen = false;
        this.selectedProduct = null;
        this.selectedPackage = null;
        this.selectedQuantity = 1;
        this.uomConversions = [];
    }

    // Select a package option in the modal
    selectPackageOption(pkg: ProductPackage): void {
        this.selectedPackage = this.selectedPackage === pkg ? null : pkg;
        
        // Set default quantity to min_quantity when package is selected
        if (this.selectedPackage) {
            this.selectedQuantity = this.selectedPackage.min_quantity;
        } else {
            this.selectedQuantity = 1;
        }
    }

    // Check if a package is selected
    isPackageSelected(pkg: ProductPackage): boolean {
        return this.selectedPackage === pkg;
    }

    // Increase quantity
    increaseQuantity(): void {
        if (this.selectedPackage) {
            const max = this.selectedPackage.max_quantity;
            const nextQty = this.selectedQuantity + this.getPackageQuantityStep(this.selectedPackage);
            if ((!max || nextQty <= max) && this.isWithinWholesaleStock(this.selectedProduct, this.selectedPackage, nextQty)) {
                this.selectedQuantity = nextQty;
            }
        } else {
            this.selectedQuantity++;
        }
    }

    canIncreaseSelectedQuantity(): boolean {
        if (!this.selectedPackage) return false;
        const nextQty = this.selectedQuantity + this.getPackageQuantityStep(this.selectedPackage);
        const max = this.selectedPackage.max_quantity;
        return (!max || nextQty <= max) && this.isWithinWholesaleStock(this.selectedProduct, this.selectedPackage, nextQty);
    }

    canIncreaseDetailQuantity(): boolean {
        if (!this.detailPackage) return false;
        const nextQty = this.detailQty + this.getPackageQuantityStep(this.detailPackage);
        const max = this.detailPackage.max_quantity;
        return (!max || nextQty <= max) && this.isWithinWholesaleStock(this.selectedDetailProduct, this.detailPackage, nextQty);
    }

    private isWithinWholesaleStock(product: Product | null, pkg: ProductPackage, addQuantity: number): boolean {
        if (this.currentSalesMode !== 'wholesale' || !product) return true;
        const factor = getStockUnitsPerPackage(product, pkg);
        const cart = this.store.selectSnapshot(CartState.selectCart);
        const used = getProductStockUsage(cart?.items ?? [], product.id, product);
        return factor !== null && used !== null && used + addQuantity * factor <= product.stockQuantity;
    }

    private getPackageQuantityStep(pkg: ProductPackage): number {
        const step = Number(pkg.min_quantity);
        return Number.isFinite(step) && step > 0 ? step : 1;
    }

    // Decrease quantity
    decreaseQuantity(): void {
        if (this.selectedPackage) {
            const step = this.getPackageQuantityStep(this.selectedPackage);
            const newQty = this.selectedQuantity - step;
            if (newQty >= step) {
                this.selectedQuantity = newQty;
            }
        } else {
            if (this.selectedQuantity > 1) {
                this.selectedQuantity--;
            }
        }
    }

    // Get UOM conversion info for a package
    getUOMConversionInfo(pkg: ProductPackage): string {
        if (!this.uomConversions || this.uomConversions.length === 0) {
            return '';
        }

        const conversionStrings: string[] = [];

        // Find all conversions involving this UOM
        for (const conv of this.uomConversions) {
            // If this UOM converts TO another (e.g., CAN → ML means 1 Can = 330 ML)
            if (conv.from_uom_code === pkg.uom_code) {
                conversionStrings.push(
                    `1 ${conv.from_uom_name} = ${conv.conversion_factor} ${conv.to_uom_name}${conv.conversion_factor > 1 ? 's' : ''}`
                );
            }
            // If another UOM converts TO this (e.g., PACK → CAN means 1 Pack = 6 Cans)
            else if (conv.to_uom_code === pkg.uom_code) {
                conversionStrings.push(
                    `1 ${conv.from_uom_name} = ${conv.conversion_factor} ${conv.to_uom_name}${conv.conversion_factor > 1 ? 's' : ''}`
                );
            }
        }

        return conversionStrings.join(' • ');
    }

    // Get hierarchical breakdown for package (e.g., "1 Carton = 4 Packs = 24 Cans")
    getPackageBreakdown(pkg: ProductPackage): string {
        if (!this.uomConversions || this.uomConversions.length === 0) {
            return '';
        }

        const breakdown: string[] = [`1 ${pkg.uom_name}`];
        let currentUom = pkg.uom_code;
        const visited = new Set<string>();
        
        // Build chain of conversions
        while (true) {
            visited.add(currentUom);
            
            // Find conversion from current UOM
            const conv = this.uomConversions.find(
                c => c.from_uom_code === currentUom && !visited.has(c.to_uom_code)
            );
            
            if (!conv) break;
            
            // Calculate total
            const lastNum = this.extractNumber(breakdown[breakdown.length - 1]);
            const total = lastNum * conv.conversion_factor;
            
            breakdown.push(`${total} ${conv.to_uom_name}${total > 1 ? 's' : ''}`);
            currentUom = conv.to_uom_code;
        }

        return breakdown.length > 1 ? breakdown.join(' = ') : '';
    }

    // Helper to extract number from string like "24 Cans"
    private extractNumber(str: string): number {
        const match = str.match(/\d+/);
        return match ? parseInt(match[0], 10) : 1;
    }

    // Add selected package to cart from modal
    addSelectedPackageToCart(): void {
        if (!this.navPermission.canAddItemsToCart()) {
            this.toasty.warning('You do not have permission to add items to the cart.');
            return;
        }
        if (!this.selectedProduct || !this.selectedPackage) {
            this.toasty.warning(this.translate.instant('POS.TOAST.SELECT_PACKAGE_OPTION'));
            return;
        }

        if (this.selectedQuantity < this.selectedPackage.min_quantity) {
            this.toasty.warning(this.translate.instant('POS.TOAST.MIN_QTY_WARNING', { min: this.selectedPackage.min_quantity }));
            return;
        }

        this.addToCartWithPackage(this.selectedProduct, this.selectedPackage, this.selectedQuantity);
        this.closeModal();
    }

/**
 * Update your existing addToCartWithPackage to use the new method
 */
async addToCartWithPackage(product: Product, pkg: ProductPackage, quantity: number): Promise<void> {
    // Just call the new method with no variant
    await this.addToCartWithPackageAndVariant(product, pkg, quantity, null);
}
    // Original add to cart method (for products without multiple packages)
    async addToCart(product: Product): Promise<void> {
        if (this.isBarcodeOnlyMode) {
            this.toasty.warning('Adding items manually is disabled in barcode only mode.');
            return;
        }
        if (!this.navPermission.canAddItemsToCart()) {
            this.toasty.warning('You do not have permission to add items to the cart.');
            return;
        }
        if (!this.sessionService.hasActiveSession()) {
            this.toasty.warning(this.translate.instant('POS.TOAST.START_SESSION_FIRST'));
            this.headerService.requestOpenSessionModal();
            return;
        }

        // Guard: cart must be initialized (customer must be added first)
        const cartState = this.store.selectSnapshot(CartState.selectCart);
        const cartId = cartState?.cartId;

        if (!cartId) {
            this.toasty.warning(this.translate.instant('POS.TOAST.ADD_CUSTOMER_FIRST'));
            this.cartUIService.showCart();
            return;
        }

        const matchedProduct = this.products.find((p) => p.id === product.id) || product;

        if (matchedProduct && (matchedProduct.stockQuantity > 0 || matchedProduct.stockQuantity === undefined)) {
            if (matchedProduct.packages && matchedProduct.packages.length > 0) {
                const defaultPackage = matchedProduct.packages[0];
                await this.addToCartWithPackage(matchedProduct, defaultPackage, defaultPackage.min_quantity);
            } else {
                const priceListId = this.activePriceList?.id;
                if (!priceListId) {
                    this.toasty.warning(this.translate.instant('POS.TOAST.NO_PRICE_LIST_ID'));
                    return;
                }

                const targetId = `${matchedProduct.id}_${priceListId}_1_0`;
                const stockLimit = this.currentSalesMode === 'wholesale' ? matchedProduct.stockQuantity : undefined;
                const usedStock = getProductStockUsage(cartState?.items ?? [], matchedProduct.id, matchedProduct);
                if (stockLimit !== undefined && Number.isFinite(stockLimit) && (usedStock === null || usedStock + 1 > stockLimit)) {
                    this.toasty.warning(`Available stock is ${stockLimit}.`);
                    return;
                }
                const cartItem: CartItem = {
                    id: targetId,
                    productId: matchedProduct.id,
                    name: matchedProduct.name,
                    quantity: 1,
                    price: matchedProduct.price ?? 0,
                    barcode: matchedProduct.barcode || undefined,
                    itemNo: matchedProduct.itemNo || undefined,
                    size: matchedProduct.size || undefined,
                    category: matchedProduct.category || undefined,
                    ...(Number.isFinite(matchedProduct.stockQuantity) ? { availableStock: matchedProduct.stockQuantity } : {}),
                    stockUnitsPerQuantity: 1,
                    stockUomCode: matchedProduct.size || undefined,
                };

                // 1. Optimistic local update
                this.store.dispatch(new AddItem(cartItem));
                this.toasty.success(this.translate.instant('POS.TOAST.ADDED_TO_CART', { name: matchedProduct.name, quantity: 1, uom: 'Item', variant: '' }));
                this.cartUIService.showCart();

                // 2. Persist to backend
                try {
                    const currentCart = this.store.selectSnapshot(CartState.selectCart);
                    const existingItem = currentCart.items.find((i: any) => i.id === targetId);

                    if (existingItem && existingItem.cartItemId) {
                        // If the item already has a backend ID, update its quantity instead of adding a new line
                        await this.cartApi.updateCartItemQuantity(existingItem.cartItemId, 1);
                    } else {
                        const backendItemId = await this.cartApi.addItemToCart(cartId, {
                            product_id: matchedProduct.id,
                            product_variant_id: 0,
                            quantity: 1,
                            uom_id: 1,
                            price_list_id: priceListId,
                        });
                        // 3. Store the backend cart item UUID on the local CartItem
                        if (backendItemId) {
                            const updatedCart = this.store.selectSnapshot(CartState.selectCart);
                            const existing = updatedCart.items.find((i: any) => i.id === targetId);
                            const finalQty = existing ? existing.quantity : 1;
                            this.store.dispatch(new UpdateItem({ ...cartItem, quantity: finalQty, cartItemId: backendItemId }));
                        }
                    }
                    // 4. Refresh server totals (debounced)
                    this.cartApi.scheduleCartRefresh(cartId, this.store);
                } catch (err: any) {
                    console.error('❌ Failed to add item to cart API:', err);
                    this.toasty.error(this.translate.instant('POS.TOAST.FAIL_SYNC'));
                    this.store.dispatch(new RemoveItem(targetId));
                }
            }
        } else {
            this.toasty.warning(this.translate.instant('POS.TOAST.OUT_OF_STOCK'));
        }
    }

    // Helper: Get package label
    getPackageLabel(pkg: ProductPackage): string {
        return `${pkg.uom_name} (${pkg.uom_code})`;
    }

    // Helper: Get currency code for a product (from first package, fallback to org currency)
    getCurrency(product: Product): string {
        return product.packages?.[0]?.currency_code || this.currencyService.code;
    }

    // Returns true if any of the product's packages are retail type
    hasRetailPackage(product: Product): boolean {
        return (product.packages ?? []).some(p => (p.price_list_type ?? '') === 'retail');
    }

    // Returns true if any of the product's packages are wholesale type
    hasWholesalePackage(product: Product): boolean {
        return (product.packages ?? []).some(p => (p.price_list_type ?? '') === 'wholesale');
    }

    // Returns true if any package is promotional
    hasPromoPackage(product: Product): boolean {
        return (product.packages ?? []).some(p => (p.price_list_type ?? '') === 'promotional');
    }

    // Helper: Format price
    formatPrice(price: number | null | undefined, currencyCode: string = this.currencyService.code): string {
        if (price === null || price === undefined || isNaN(Number(price))) {
            return 'N/A';
        }
        return `${currencyCode} ${Number(price).toFixed(2)}`;
    }

    /** Returns the customer-facing price after tax; inclusive prices stay unchanged. */
    getPriceIncludingTax(product: Product | null | undefined, price: number | null | undefined): number | null {
        if (price === null || price === undefined || !Number.isFinite(Number(price))) {
            return null;
        }

        const amount = Number(price);
        const taxRate = Number(product?.taxRate ?? 0);
        if (product?.taxIsInclusive !== false || !Number.isFinite(taxRate) || taxRate <= 0) {
            return amount;
        }

        return Number((amount * (1 + taxRate / 100)).toFixed(2));
    }

    // Helper: Get package description
    getPackageDescription(pkg: ProductPackage): string {
        let desc = `Min: ${pkg.min_quantity}`;
        if (pkg.max_quantity) {
            desc += ` | Max: ${pkg.max_quantity}`;
        }
        return desc;
    }

    // TrackBy function for better performance
    trackByPackage(index: number, pkg: ProductPackage): string {
        const priceListId = (pkg as any).price_list_id ?? 0;
        return `${pkg.uom_id}-${priceListId}-${index}`;
    }
    hasVariants(): boolean {
    return !!(this.selectedDetailProduct?.variants && 
              this.selectedDetailProduct.variants.length > 0);
}

/**
 * Select a variant in the detail panel
 */
selectDetailVariant(variant: any): void {
    this.selectedDetailVariant = variant;
    
    // If variant has a price, we might want to update the display
    // But packages typically override this anyway
    console.log('✅ Selected variant:', variant.variant_name);
}

/**
 * Get variant attributes as an array for display
 */
getVariantAttributesArray(variant: any): Array<{key: string, value: any}> {
    if (!variant.variant_attributes) return [];
    
    return Object.entries(variant.variant_attributes).map(([key, value]) => ({
        key: key.charAt(0).toUpperCase() + key.slice(1), // Capitalize first letter
        value: value
    }));
}

/**
 * Check if user can add to cart (variant must be selected if variants exist)
 */
    public selectedUomTab: string = 'ALL';

    selectUomTab(uom: string): void {
        this.selectedUomTab = uom;
    }

    getAvailableUomTabs(product?: Product | null): string[] {
        const prod = product || this.selectedProduct || this.selectedDetailProduct;
        if (!prod || !prod.packages) return [];
        const uomSet = new Set<string>();
        prod.packages.forEach((p: any) => {
            if (p.uom_code) uomSet.add(p.uom_code);
        });

        const getUomWeight = (uom: string): number => {
            const code = (uom || '').toLowerCase();
            if (code.includes('ctn') || code.includes('carton') || code.includes('crt')) return 0;
            if (code.includes('box') || code.includes('bx')) return 1;
            if (code.includes('pcs') || code.includes('pc') || code.includes('piece') || code.includes('single') || code.includes('unit')) return 2;
            return 3;
        };

        return Array.from(uomSet).sort((a, b) => getUomWeight(a) - getUomWeight(b));
    }

    getFilteredPackages(product?: Product | null): ProductPackage[] {
        const prod = product || this.selectedProduct || this.selectedDetailProduct;
        if (!prod || !prod.packages) return [];

        const getUomWeight = (uom: string): number => {
            const code = (uom || '').toLowerCase();
            if (code.includes('ctn') || code.includes('carton') || code.includes('crt')) return 0;
            if (code.includes('box') || code.includes('bx')) return 1;
            if (code.includes('pcs') || code.includes('pc') || code.includes('piece') || code.includes('single') || code.includes('unit')) return 2;
            return 3;
        };

        const sortedPackages = [...prod.packages].sort((a, b) => {
            const wA = getUomWeight(a.uom_code);
            const wB = getUomWeight(b.uom_code);
            if (wA !== wB) return wA - wB;
            const promoA = (a.price_list_type ?? '') === 'promotional' ? 0 : 1;
            const promoB = (b.price_list_type ?? '') === 'promotional' ? 0 : 1;
            return promoA - promoB;
        });

        if (!this.selectedUomTab || this.selectedUomTab === 'ALL') {
            return sortedPackages;
        }
        const filtered = sortedPackages.filter((p: any) => p.uom_code === this.selectedUomTab);
        return filtered.length > 0 ? filtered : sortedPackages;
    }

    getOriginalPrice(pkg: any, product?: Product | null): number | null {
        const prod = product || this.selectedProduct || this.selectedDetailProduct;
        if (!prod || !pkg) return null;

        const retailPkg = (prod.packages || []).find((p: any) =>
            ((p.price_list_type ?? '') === 'retail' || (p.price_list_name || '').toLowerCase().includes('retail')) &&
            p.uom_code === pkg.uom_code
        );

        const baseRetailPrice = retailPkg?.price || prod.retail_price || (prod as any).retailPrice;
        if (baseRetailPrice && Number(baseRetailPrice) > Number(pkg.price)) {
            return Number(baseRetailPrice);
        }
        return null;
    }

    getDiscountPercent(pkg: any, product?: Product | null): number | null {
        const directDiscount = pkg?.discount_percent ? Number(pkg.discount_percent) : 0;
        const metaDiscount = pkg?.metadata?.discount_percent ? Number(pkg.metadata.discount_percent) : 0;
        const discount = directDiscount || metaDiscount;
        if (discount > 0) {
            return Math.round(discount);
        }
        const orig = this.getOriginalPrice(pkg, product);
        if (orig && orig > pkg.price) {
            return Math.round(((orig - pkg.price) / orig) * 100);
        }
        return null;
    }

    sanitizeDiscount(val: any): string {
        if (val === null || val === undefined) return '';
        return val.toString().replace(/%/g, '');
    }

    getSavingsAmount(pkg: any, product?: Product | null): number | null {
        const orig = this.getOriginalPrice(pkg, product);
        if (orig && orig > pkg.price) {
            return orig - pkg.price;
        }
        return null;
    }

    getUomConversionText(uomCode: string, product?: Product | null): string | null {
        const prod = product || this.selectedProduct || this.selectedDetailProduct;
        const conversions = this.uomConversions && this.uomConversions.length > 0
            ? this.uomConversions
            : (prod as any)?.product_uom_conversions || (prod as any)?.__backend_data?.product_uom_conversions || [];

        if (!conversions || conversions.length === 0) return null;

        const convFrom = conversions.find((c: any) => c.from_uom_code?.toUpperCase() === uomCode?.toUpperCase());
        if (convFrom) {
            return `1 ${convFrom.from_uom_code} = ${convFrom.conversion_factor} ${convFrom.to_uom_code}`;
        }

        const convTo = conversions.find((c: any) => c.to_uom_code?.toUpperCase() === uomCode?.toUpperCase());
        if (convTo) {
            return `1 ${convTo.from_uom_code} = ${convTo.conversion_factor} ${convTo.to_uom_code}`;
        }

        return null;
    }

    canAddToCart(): boolean {
        // Must have a package selected
        if (!this.detailPackage) {
            return false;
        }
        
        // If product has variants, one must be selected
        if (this.hasVariants() && !this.selectedDetailVariant) {
            return false;
        }
        
        return true;
    }
}
