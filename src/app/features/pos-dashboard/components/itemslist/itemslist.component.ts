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
} from '../../../../core/store/cart/cart.actions';
import { CartItem, CartStateModel } from '../../../../core/store/cart/cart.model';
import { GetProductByBarcode } from '../../../../../../wailsjs/go/controllers/Controller';
import { BarcodeService } from '../../../../core/services/barcode.service';
import { CartUIService } from '../../../../core/services/cart-ui.service';

@Component({
  selector: 'app-itemslist',
  standalone: true,
  imports: [CommonModule, FormsModule, DraftModalComponent, ItemSidebarComponent],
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
      private subscriptions: Subscription[] = [];
  private destroy$ = new Subject<void>();

  constructor(
     @Inject(Store) private store: Store,
    private productService: ProductService,
    private barcodeService: BarcodeService,
    private cartUIService: CartUIService
  ) {}

  ngOnInit() {
    this.store
      .select(CartState.selectCart)
      .pipe(takeUntil(this.destroy$))
      .subscribe((cart:any) => {
        this.cart = cart;
        if (this.cart && this.cart.items) {
          this.cartItems = cart.items;
          console.log(this.cart);
        }
      });
        // Subscribe to cart visibility
        this.subscriptions.push(
            this.cartUIService.cartVisible$.subscribe(visible => {
                this.isCartVisible = visible;
                console.log('✅ Cart visibility changed:', visible);
            })
        );

    this.barcodeService.barcode$.subscribe((barcode) => {
      if (barcode && this.barcodeMode === 'manual') {
        this.scannedBarcode = barcode;
        this.scanBarcode();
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
    this.focusBarcodeInput();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  focusBarcodeInput() {
    setTimeout(() => {
      this.barcodeInputRef.nativeElement.focus();
    }, 0);
  }

  toggleBarcodeMode() {
    console.log('this function is called');
    this.barcodeMode = this.barcodeMode === 'scanner' ? 'manual' : 'scanner';
    if (this.barcodeMode === 'scanner') {
      this.scannedBarcode = '';
      this.focusBarcodeInput();
    }
  }

  scanBarcode = async () => {
    this.loading = true;
    try {
        const scannedValue = this.scannedBarcode.trim();
        if (!scannedValue) return;

        if (this.barcodeMode === 'scanner') {
        this.scannedBarcode = '';
        }

        // fetch product with saved value
        const matchedProduct = await GetProductByBarcode(scannedValue);

        if (matchedProduct && matchedProduct.data.stockQuantity > 0) {
        const cartItem: CartItem = {
            id: matchedProduct.data.id,
            name: matchedProduct.data.name,
            quantity: 1,
            price: matchedProduct.data.price,
            barcode: matchedProduct.data.barcode,
            itemNo: matchedProduct.data.itemNo,
            size: '',
            category: matchedProduct.data.category,
        };
        this.store.dispatch(new AddItem(cartItem));
        }

        this.focusBarcodeInput();
    } catch (err) {
        console.error("Error scanning barcode:", err);
    } finally {
        this.loading = false;
    }
  };


  increaseCartQuantity(cartItem: CartItem) {
    const product = this.productList.find((p) => p.id === cartItem.id);
    if (product && product.stockQuantity > 0) {
      this.store.dispatch(new IncrementItemQuantity(cartItem.id));
    }
  }

  decreaseCartQuantity(cartItem: CartItem) {
    if (cartItem.quantity > 1) {
      this.store.dispatch(new DecrementItemQuantity(cartItem.id));
    } else {
      this.removeCartItem(cartItem.id);
    }
  }

  removeCartItem(productId: number) {
    const removedItem = this.cartItems.find((i) => i.id === productId);
    if (removedItem) {
      this.store.dispatch(new RemoveItem(productId));
    }
  }
}
