import { AfterViewInit, Component, ElementRef, OnInit, ViewChild, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ItemSidebarComponent } from '../item-sidebar/item-sidebar.component';
import { DraftModalComponent } from '../draft-modal/draft-modal.component';
import { ProductService, Product } from '../../../../core/services/product.service';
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
import { ToastrService } from 'ngx-toastr';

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
    private navPermission: NavPermissionService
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

        await this.addScannedItemToCart(
          localMatch.id,
          localMatch.name,
          localMatch.price,
          localMatch.barcode || '',
          localMatch.sku || (localMatch as any).itemNo || '',
          categoryName
        );
      } else {
        // 2. Fallback to barcode API search
        const matchedProduct = await this.productService.searchProductByBarcode(rawBarcode);
        const prodData = matchedProduct?.data ?? matchedProduct;

        if (prodData && (prodData.product_id || prodData.id)) {
          const categoryName = prodData.category_name || (typeof prodData.category === 'string' ? prodData.category : prodData.category?.name) || '';
          await this.addScannedItemToCart(
            prodData.product_id || prodData.id,
            prodData.product_name || prodData.name || 'Scanned Item',
            Number(prodData.effective_price || prodData.price || 0),
            prodData.barcode || rawBarcode,
            prodData.sku || '',
            categoryName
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

  private async addScannedItemToCart(
    productId: number,
    name: string,
    price: number,
    barcode: string,
    sku: string,
    categoryName: string
  ): Promise<void> {
    if (!this.canAddItemsToCart) {
      this.toasty.warning('You do not have permission to add items to the cart.');
      return;
    }
    let cartState = this.store.selectSnapshot(CartState.selectCart);
    let cartId = cartState?.cartId;

    if (!cartId) {
      this.toasty.warning(this.translate.instant('POS.TOAST.ADD_CUSTOMER_FIRST'));
      return;
    }

    const cartItem: CartItem = {
      id: productId,
      name: name,
      quantity: 1,
      price: price,
      barcode: barcode,
      itemNo: sku,
      size: '',
      category: categoryName,
    };

    // 1. Optimistic local update
    this.store.dispatch(new AddItem(cartItem));
    this.toasty.success(this.translate.instant('POS.TOAST.ITEM_ADDED_NAME', { name }));

    // 2. Sync to backend cart API
    try {
      const currentCart = this.store.selectSnapshot(CartState.selectCart);
      const existingItem = currentCart.items.find((i: any) => i.id === productId);

      if (existingItem && existingItem.cartItemId) {
        // PATCH /api/cart-items/{id}/quantity expects a delta quantity (+1), NOT accumulated existingItem.quantity
        await this.cartApi.updateCartItemQuantity(existingItem.cartItemId, 1);
      } else {
        const backendItemId = await this.cartApi.addItemToCart(cartId, {
          product_id: productId,
          product_variant_id: 0,
          quantity: 1,
          uom_id: 1,
          price_list_id: 1,
        });

        if (backendItemId) {
          const updatedCart = this.store.selectSnapshot(CartState.selectCart);
          const existing = updatedCart.items.find((i: any) => i.id === productId);
          const finalQty = existing ? existing.quantity : 1;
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
    const product = this.productList.find((p) => p.id === cartItem.id);
    if (!product || product.stockQuantity > 0) {
      this.store.dispatch(new IncrementItemQuantity(cartItem.id));
      if (cartItem.cartItemId) {
        try {
          await this.cartApi.updateCartItemQuantity(cartItem.cartItemId, 1);
          const cartId = this.store.selectSnapshot(CartState.selectCart)?.cartId;
          if (cartId) this.cartApi.scheduleCartRefresh(cartId, this.store);
        } catch (e) {
          console.error('Failed to increase qty on server', e);
        }
      }
    }
  }

  async decreaseCartQuantity(cartItem: CartItem) {
    if (!this.canDeleteItemsFromCart) {
      this.toasty.warning('You do not have permission to delete items from the cart.');
      return;
    }
    if (cartItem.quantity > 1) {
      this.store.dispatch(new DecrementItemQuantity(cartItem.id));
      if (cartItem.cartItemId) {
        try {
          await this.cartApi.updateCartItemQuantity(cartItem.cartItemId, -1);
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

  async removeCartItem(productId: number) {
    if (!this.canDeleteItemsFromCart) {
      this.toasty.warning('You do not have permission to delete items from the cart.');
      return;
    }
    const removedItem = this.cartItems.find((i) => i.id === productId);
    if (removedItem) {
      this.store.dispatch(new RemoveItem(productId));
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
