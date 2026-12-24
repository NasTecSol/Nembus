import { AfterViewInit, Component, ElementRef, OnInit, ViewChild, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ItemSidebarComponent } from '../item-sidebar/item-sidebar.component';
import { DraftModalComponent } from '../draft-modal/draft-modal.component';
import { ProductService, Product, ProductPackage } from '../../../../core/services/product.service';
import { Store } from '@ngxs/store';
import { Inject } from '@angular/core';
import { Observable, Subject, Subscription, takeUntil } from 'rxjs';
import { CartState } from '../../../../core/store/cart/cart.state';
import {
  AddItem,
  DecrementItemQuantity,
  IncrementItemQuantity,
  RemoveItem,
  UpdateItem,
} from '../../../../core/store/cart/cart.actions';
import { CartItem, CartStateModel } from '../../../../core/store/cart/cart.model';
import { BarcodeService } from '../../../../core/services/barcode.service';
import { CartUIService } from '../../../../core/services/cart-ui.service';
import { HeaderService } from '../../../../core/services/header.service';
import { CartApiService } from '../../../../core/services/cart-api.service';
import { CashierSessionService } from '../../../../core/services/cashier-session.service';
import { TranslateService, TranslateModule } from '@ngx-translate/core';
import { NavPermissionService } from '../../../../core/services/nav-permission.service';
import { StoreService } from '../../../../core/services/store.service';
import { ToastrService } from 'ngx-toastr';
import { getCartLinePackage, getCartLineProductId, getCartLineStockFactor, getProductStockUsage, getStockUnitsPerPackage, getStockUnitsPerUom } from '../../../../core/utils/wholesale-stock';

@Component({
  selector: 'app-itemslist',
  standalone: true,
  imports: [CommonModule, FormsModule, DraftModalComponent, ItemSidebarComponent, TranslateModule],
  templateUrl: './itemslist.component.html',
})
export class ItemslistComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('barcodeInput') barcodeInputRef!: ElementRef;
  public showDraftModal = false;
  public loading = false;
  public scannedBarcode = '';
  public isKeyboardOpen: boolean = false;
  public productList: Product[] = [];
  public draftOrders: any[] = [];
  public cart!: CartStateModel;
  public cartItems!: CartItem[];
  public barcodeMode: 'manual' | 'scanner' = 'scanner';
  // Cart visibility state
  public isCartVisible: boolean = false;
  public canAccessItems: boolean = false;
  public canAccessCart: boolean = false;
  public canAddItemsToCart: boolean = false;
  public canDeleteItemsFromCart: boolean = false;
  private subscriptions: Subscription[] = [];
  private destroy$ = new Subject<void>();
  private isProcessingScan = false;
  private lastScannedBarcode = '';
  private lastScanTime = 0;

  constructor(
    @Inject(Store) private store: Store,
    private productService: ProductService,
    private barcodeService: BarcodeService,
    private cartUIService: CartUIService,
    private headerService: HeaderService,
    private cartApi: CartApiService,
    private sessionService: CashierSessionService,
    private toasty: ToastrService,
    private translate: TranslateService,
    private navPermission: NavPermissionService,
    private storeService: StoreService
  ) { }

  ngOnInit() {
    this.canAccessItems = this.navPermission.canAccessItems();
    this.canAccessCart = this.navPermission.canAccessCart();
    this.canAddItemsToCart = this.navPermission.canAddItemsToCart();
    this.canDeleteItemsFromCart = this.navPermission.canDeleteItemsFromCart();

    this.store
      .select(CartState.selectCart)
      .pipe(takeUntil(this.destroy$))
      .subscribe((cart: any) => {
        this.cart = cart;
        if (this.cart && this.cart.items) {
          this.cartItems = cart.items;
          console.log(this.cart);
        }
      });
    // Subscribe to cart visibility
    this.subscriptions.push(
      this.cartUIService.cartVisible$.subscribe((visible: boolean) => {
        this.isCartVisible = visible;
        console.log('✅ Cart visibility changed:', visible);
      })
    );

    // Subscribe to Header search query & submit
    this.subscriptions.push(
      this.headerService.searchQuery$.subscribe((query) => {
        this.scannedBarcode = query ?? '';
      })
    );

    this.subscriptions.push(
      this.headerService.searchSubmit$.subscribe((query) => {
        if (query) {
          this.scannedBarcode = query;
          void this.scanBarcode();
        }
      })
    );

    this.barcodeService.barcode$.subscribe((barcode) => {
      if (barcode) {
        this.scannedBarcode = barcode;
        void this.scanBarcode();
      }
    });

    this.queryProducts();
  }

  queryProducts() {
    this.productService.getProducts().then((data) => {
      this.productList = data;
    });

    this.productService.getDraftProducts().then((data) => {
      this.draftOrders = data;
    });
  }

  ngAfterViewInit() {
    this.headerService.requestSearchFocus();
    if (this.barcodeInputRef?.nativeElement) {
      this.barcodeInputRef.nativeElement.focus();
    }
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  focusBarcodeInput() {
    if (this.barcodeInputRef?.nativeElement) {
      setTimeout(() => {
        this.barcodeInputRef.nativeElement.focus();
      }, 0);
    }
  }

  toggleBarcodeMode() {
    this.barcodeMode = this.barcodeMode === 'scanner' ? 'manual' : 'scanner';
    if (this.barcodeMode === 'scanner') {
      this.scannedBarcode = '';
      this.focusBarcodeInput();
    }
  }

  scanBarcode = async () => {
    const rawBarcode = this.scannedBarcode.trim();
    if (!rawBarcode) return;

    const now = Date.now();
    if (this.isProcessingScan) {
      console.warn('⚠️ Scan already in progress, ignoring concurrent call');
      return;
    }
    if (rawBarcode === this.lastScannedBarcode && (now - this.lastScanTime) < 600) {
      console.warn('⚠️ Duplicate barcode scan within 600ms, ignoring duplicate call');
      this.scannedBarcode = '';
      return;
    }

    if (!this.sessionService.hasActiveSession()) {
      this.toasty.warning(this.translate.instant('POS.TOAST.START_SESSION_FIRST'));
      this.headerService.requestOpenSessionModal();
      return;
    }

    this.isProcessingScan = true;
    this.lastScannedBarcode = rawBarcode;
    this.lastScanTime = now;
    this.loading = true;

    try {
      this.scannedBarcode = '';

      // 1. Check loaded productList first (local fast match by barcode or SKU)
      const queryLower = rawBarcode.toLowerCase();
      let localMatch = this.productList.find(p => 
        String(p.barcode || '').toLowerCase() === queryLower ||
        String(p.sku || '').toLowerCase() === queryLower ||
        (p.packages || []).some(pkg => (pkg.barcodes || []).some((b: any) => String(b).toLowerCase() === queryLower))
      );

      if (localMatch) {
        const categoryName = typeof localMatch.category === 'string' 
          ? localMatch.category 
          : ((localMatch.category as any)?.name || '');

        const matchedPkg = this.resolveScannedPackage(localMatch, queryLower);

        const uomIdVal = matchedPkg?.uom_id;
        const priceListIdVal = matchedPkg?.price_list_id;
        const priceVal = matchedPkg ? matchedPkg.price : (localMatch.price ?? 0);
        const sizeVal = matchedPkg ? `${matchedPkg.uom_name} (${matchedPkg.uom_code})` : '';

        await this.addScannedItemToCart(
          localMatch.id,
          localMatch.name,
          priceVal,
          localMatch.barcode || '',
          localMatch.sku || (localMatch as any).itemNo || '',
          categoryName,
          uomIdVal,
          priceListIdVal,
          sizeVal,
          localMatch.stockQuantity,
          localMatch,
          matchedPkg
        );
      } else {
        // 2. Search product across all 16,000+ products via backend
        const fullProduct = await this.productService.getFullProductByBarcode(rawBarcode);
        if (fullProduct) {
          const categoryName = fullProduct.category || '';
          const matchedPkg = this.resolveScannedPackage(fullProduct, queryLower);
          const uomIdVal = matchedPkg?.uom_id;
          const priceListIdVal = matchedPkg?.price_list_id;
          const sizeVal = matchedPkg ? `${matchedPkg.uom_name} (${matchedPkg.uom_code})` : (fullProduct.size || '');
          const priceVal = matchedPkg ? matchedPkg.price : (fullProduct.price ?? 0);

          await this.addScannedItemToCart(
            fullProduct.id,
            fullProduct.name,
            priceVal,
            fullProduct.barcode || rawBarcode,
            fullProduct.sku || fullProduct.itemNo || '',
            categoryName,
            uomIdVal,
            priceListIdVal,
            sizeVal,
            fullProduct.stockQuantity,
            fullProduct,
            matchedPkg
          );
        } else {
          this.toasty.error(this.translate.instant('POS.TOAST.PRODUCT_NOT_FOUND'));
        }
      }
    } catch (err: any) {
      console.error("Error scanning barcode:", err);
      this.toasty.error(this.translate.instant('POS.TOAST.SCAN_FAILED'));
    } finally {
      this.loading = false;
      this.isProcessingScan = false;
      this.headerService.setSearchQuery('');
      this.headerService.requestSearchFocus();
    }
  };

  private resolveScannedPackage(product: Product, queryLower: string): ProductPackage | undefined {
    const packages = product.packages || [];
    if (packages.length === 0) return undefined;

    const barcodeMatches = packages.filter((pkg: any) =>
      (pkg.barcodes || []).some((b: any) => String(b).toLowerCase() === queryLower)
    );
    if (barcodeMatches.length === 1) {
      return barcodeMatches[0];
    }

    const backendUomCode = String((product as any).__backend_data?.uom_code || '').trim().toLowerCase();
    if (backendUomCode) {
      const candidates = barcodeMatches.length > 0 ? barcodeMatches : packages;
      const uomMatches = candidates.filter((pkg: any) =>
        String(pkg.uom_code || pkg.uom || '').trim().toLowerCase() === backendUomCode
      );
      if (uomMatches.length > 0) {
        return uomMatches.find((pkg: any) => (pkg.price_list_type ?? '') === 'promotional')
          || uomMatches.find((pkg: any) => (pkg.price_list_type ?? '') === 'retail')
          || uomMatches[0];
      }
    }

    if (barcodeMatches.length > 0) {
      return barcodeMatches.find((pkg: any) => (pkg.price_list_type ?? '') === 'promotional')
        || barcodeMatches[0];
    }

    return packages.find((pkg: any) => (pkg.price_list_type ?? '') === 'promotional') || packages[0];
  }

  private async addScannedItemToCart(
    productId: number,
    name: string,
    price: number,
    barcode: string,
    sku: string,
    categoryName: string,
    uomId?: number,
    priceListId?: number,
    size: string = '',
    availableStock?: number,
    product?: Product,
    pkg?: ProductPackage
  ): Promise<void> {
    if (!this.canAddItemsToCart) {
      this.toasty.warning('You do not have permission to add items to the cart.');
      return;
    }

    // Check for expired draft orders before allowing creating a new cart/adding items
    const draftSettings = this.storeService.getDraftSettings();
    if (draftSettings?.enabled) {
      try {
        const cartState = this.store.selectSnapshot(CartState.selectCart);
        const activeCartId = cartState?.cartId;
        if (!activeCartId) {
          const draftsResponse = await this.cartApi.getDraftsByCashier();
          const existingDrafts: any[] = (Array.isArray(draftsResponse?.data) ? draftsResponse.data : Array.isArray(draftsResponse) ? draftsResponse : []);
          const expiredDraft = existingDrafts.find(cart => this.storeService.isCartExpired(cart.created_at || cart.converted_at));
          if (expiredDraft) {
            this.toasty.warning(this.translate.instant('POS.TOAST.EXPIRED_DRAFT_BLOCK') || 'Expired draft order found. Please clear expired draft orders with Supervisor Authorization before proceeding.');
            this.cartUIService.openCart();
            return;
          }
        }
      } catch (err) {
        console.warn('⚠️ Error checking draft expiration before item add:', err);
      }
    }

    if (!priceListId) {
      this.toasty.warning(this.translate.instant('POS.TOAST.NO_PRICE_LIST_ID'));
      return;
    }
    let cartState = this.store.selectSnapshot(CartState.selectCart);
    let cartId = cartState?.cartId;

    if (!cartId) {
      this.toasty.warning(this.translate.instant('POS.TOAST.ADD_CUSTOMER_FIRST'));
      return;
    }

    const targetId = `${productId}_${priceListId ?? 0}_${uomId ?? 0}_0`;
    const wholesale = this.storeService.getCurrentSalesMode() === 'wholesale';
    const configuredStep = Number(pkg?.min_quantity);
    const quantityStep = wholesale && Number.isFinite(configuredStep) && configuredStep > 0 ? configuredStep : 1;
    const quantityToAdd = quantityStep;
    const stockFactor = pkg && product
      ? getStockUnitsPerPackage(product, pkg)
      : product ? getStockUnitsPerUom(product, product.size || undefined) : (uomId ? null : 1);
    if (wholesale) {
      const usedStock = getProductStockUsage(cartState?.items ?? [], productId, product);
      if (!product || stockFactor === null || usedStock === null || (pkg?.max_quantity != null && quantityToAdd > pkg.max_quantity) || usedStock + quantityToAdd * stockFactor > (availableStock ?? product.stockQuantity)) {
        this.toasty.warning(product ? `Available stock is ${product.stockQuantity} ${product.size || 'units'}.` : 'Unable to verify available wholesale stock.');
        return;
      }
    }
    const cartItem: CartItem = {
      id: targetId,
      productId,
      name: name,
      quantity: quantityToAdd,
      price: price,
      barcode: barcode,
      itemNo: sku,
      size: size,
      category: categoryName,
      ...(availableStock !== undefined ? { availableStock } : {}),
      ...(stockFactor !== null ? { stockUnitsPerQuantity: stockFactor } : {}),
      ...(wholesale ? { wholesaleQuantityStep: quantityStep } : {}),
      ...(wholesale ? { wholesaleMaxQuantity: pkg?.max_quantity } : {}),
      stockUomCode: product?.size || undefined,
    };

    // 1. Optimistic local update
    this.store.dispatch(new AddItem(cartItem));
    this.toasty.success(this.translate.instant('POS.TOAST.ITEM_ADDED_NAME', { name }));

    // 2. Sync to backend cart API
    try {
      const currentCart = this.store.selectSnapshot(CartState.selectCart);
      const existingItem = currentCart.items.find((i: any) => i.id === targetId);

      if (existingItem && existingItem.cartItemId) {
        // PATCH /api/cart-items/{id}/quantity expects a delta quantity (+1), NOT accumulated existingItem.quantity
        await this.cartApi.updateCartItemQuantity(existingItem.cartItemId, quantityToAdd);
      } else {
        const backendItemId = await this.cartApi.addItemToCart(cartId, {
          product_id: productId,
          product_variant_id: 0,
          quantity: quantityToAdd,
          uom_id: uomId ?? 1,
          price_list_id: priceListId,
        });

        if (backendItemId) {
          const updatedCart = this.store.selectSnapshot(CartState.selectCart);
          const existing = updatedCart.items.find((i: any) => i.id === targetId);
          const finalQty = existing ? existing.quantity : quantityToAdd;
          this.store.dispatch(new UpdateItem({
            ...cartItem,
            quantity: finalQty,
            cartItemId: backendItemId
          }));
        }
      }

      this.cartApi.scheduleCartRefresh(cartId, this.store);
    } catch (err: any) {
      console.error('❌ Failed to sync cart item to API:', err);
      this.toasty.error(this.translate.instant('POS.TOAST.FAIL_SYNC'));
    }
  }


  async increaseCartQuantity(cartItem: CartItem) {
    if (!this.canAddItemsToCart) {
      this.toasty.warning('You do not have permission to add items to the cart.');
      return;
    }
    const wholesale = this.storeService.getCurrentSalesMode() === 'wholesale';
    if (wholesale) {
      cartItem = await this.ensureWholesaleCartItem(cartItem);
      const productId = getCartLineProductId(cartItem);
      const usedStock = productId != null ? getProductStockUsage(this.cartItems ?? [], productId) : null;
      const factor = cartItem.stockUnitsPerQuantity;
      const step = this.getWholesaleStep(cartItem);
      if (cartItem.availableStock === undefined || factor === undefined || usedStock === null || (cartItem.wholesaleMaxQuantity != null && cartItem.quantity + step > cartItem.wholesaleMaxQuantity) || usedStock + factor * step > cartItem.availableStock) {
        this.toasty.warning(cartItem.availableStock === undefined ? 'Unable to verify available wholesale stock.' : `Available stock is ${cartItem.availableStock} ${cartItem.stockUomCode || 'units'}.`);
        return;
      }
    }
    const step = wholesale ? this.getWholesaleStep(cartItem) : 1;
    this.store.dispatch(new UpdateItem({ ...cartItem, quantity: cartItem.quantity + step }));
    if (cartItem.cartItemId) {
      try {
        await this.cartApi.updateCartItemQuantity(cartItem.cartItemId, step);
        const cartId = this.store.selectSnapshot(CartState.selectCart)?.cartId;
        if (cartId) this.cartApi.scheduleCartRefresh(cartId, this.store);
      } catch (e) {
        console.error('Failed to increase qty on server', e);
      }
    }
  }

  async decreaseCartQuantity(cartItem: CartItem) {
    if (!this.canDeleteItemsFromCart) {
      this.toasty.warning('You do not have permission to delete items from the cart.');
      return;
    }
    const wholesale = this.storeService.getCurrentSalesMode() === 'wholesale';
    if (wholesale) cartItem = await this.ensureWholesaleCartItem(cartItem);
    const step = wholesale ? this.getWholesaleStep(cartItem) : 1;
    if (cartItem.quantity > step) {
      this.store.dispatch(new UpdateItem({ ...cartItem, quantity: cartItem.quantity - step }));
      if (cartItem.cartItemId) {
        try {
          await this.cartApi.updateCartItemQuantity(cartItem.cartItemId, -step);
          const cartId = this.store.selectSnapshot(CartState.selectCart)?.cartId;
          if (cartId) this.cartApi.scheduleCartRefresh(cartId, this.store);
        } catch (e) {
          console.error('Failed to decrease qty on server', e);
        }
      }
    } else {
      await this.removeCartItem(cartItem.id);
    }
  }

  private getWholesaleStep(item: CartItem): number {
    const step = Number(item.wholesaleQuantityStep);
    return Number.isFinite(step) && step > 0 ? step : 1;
  }

  private async ensureWholesaleCartItem(item: CartItem): Promise<CartItem> {
    if (item.availableStock !== undefined && item.stockUnitsPerQuantity !== undefined && item.wholesaleQuantityStep !== undefined) return item;
    const productId = getCartLineProductId(item);
    if (productId == null) return item;
    const product = this.productList.find(p => p.id === productId)
      || (item.barcode ? await this.productService.getFullProductByBarcode(String(item.barcode)) : null);
    if (!product) return item;

    const relatedLines = (this.cartItems ?? []).filter(line => getCartLineProductId(line) === productId);
    for (const line of relatedLines) {
      const factor = getCartLineStockFactor(line, product);
      if (factor === null) continue;
      const pkg = getCartLinePackage(line, product);
      this.store.dispatch(new UpdateItem({
        ...line,
        productId,
        availableStock: product.stockQuantity,
        stockUnitsPerQuantity: factor,
        stockUomCode: product.size || undefined,
        wholesaleQuantityStep: pkg?.min_quantity || 1,
        wholesaleMaxQuantity: pkg?.max_quantity,
      }));
      if (line.id === item.id) {
        item = {
          ...line,
          productId,
          availableStock: product.stockQuantity,
          stockUnitsPerQuantity: factor,
          stockUomCode: product.size || undefined,
          wholesaleQuantityStep: pkg?.min_quantity || 1,
          wholesaleMaxQuantity: pkg?.max_quantity,
        };
      }
    }
    return item;
  }

  async removeCartItem(itemId: any) {
    if (!this.canDeleteItemsFromCart) {
      this.toasty.warning('You do not have permission to delete items from the cart.');
      return;
    }
    const removedItem = this.cartItems.find((i) => i.id === itemId);
    if (removedItem) {
      this.store.dispatch(new RemoveItem(itemId));
      if (removedItem.cartItemId) {
        try {
          await this.cartApi.deleteCartItem(removedItem.cartItemId);
          const cartId = this.store.selectSnapshot(CartState.selectCart)?.cartId;
          if (cartId) this.cartApi.scheduleCartRefresh(cartId, this.store);
        } catch (e) {
          console.error('Failed to delete item on server', e);
        }
      }
    }
  }
}
