import { Component, ElementRef, EventEmitter, HostListener, Input, OnChanges, OnInit, Output, SimpleChanges, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Product, ProductService } from '../../../../core/services/product.service';
import { CurrencyService } from '../../../../core/services/currency.service';

@Component({
  selector: 'app-check-pricing-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './check-pricing-modal.component.html',
})
export class CheckPricingModalComponent implements OnInit, OnChanges {
  public readonly currencyService = inject(CurrencyService);
  @Input() isVisible: boolean = false;
  @Output() closed = new EventEmitter<void>();

  @ViewChild('barcodeSearchInput') private searchInputRef?: ElementRef<HTMLInputElement>;

  public searchQuery: string = '';
  public isLoading: boolean = false;
  public notFound: boolean = false;
  public scannedProduct: Product | null = null;
  public searchResults: Product[] = [];
  
  private productsList: Product[] = [];

  constructor(
    private productService: ProductService,
    private translate: TranslateService
  ) {}

  ngOnInit(): void {
    if (this.isVisible) {
      this.loadAllProducts();
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['isVisible'] && this.isVisible) {
      this.resetModal();
      if (this.productsList.length === 0) {
        this.loadAllProducts();
      }
      this.focusAndSelectInput();
    }
  }

  private loadAllProducts() {
    this.productService.getProducts().then((prods) => {
      this.productsList = prods || [];
    }).catch(err => {
      console.error('Failed to load products list for price checker:', err);
    });
  }

  private resetModal() {
    this.searchQuery = '';
    this.scannedProduct = null;
    this.searchResults = [];
    this.notFound = false;
    this.isLoading = false;
  }

  public closeModal() {
    this.closed.emit();
  }

  @HostListener('document:keydown', ['$event'])
  handleKeyDown(event: KeyboardEvent) {
    if (!this.isVisible) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeModal();
    }
  }

  public async performSearch() {
    const query = (this.searchQuery || '').trim().toLowerCase();
    if (!query) {
      this.focusAndSelectInput();
      return;
    }

    this.isLoading = true;
    this.notFound = false;
    this.scannedProduct = null;
    this.searchResults = [];

    try {
      // 1. Local fast search in preloaded list
      const localMatches = this.productsList.filter(p => 
        String(p.barcode || '').toLowerCase() === query ||
        String(p.sku || '').toLowerCase() === query ||
        String(p.name || '').toLowerCase().includes(query) ||
        (p.packages || []).some(pkg => (pkg.barcodes || []).some((b: any) => String(b).toLowerCase() === query))
      );

      // If there is an exact barcode / SKU match, select it immediately
      const exactMatch = localMatches.find(p => 
        String(p.barcode || '').toLowerCase() === query ||
        String(p.sku || '').toLowerCase() === query ||
        (p.packages || []).some(pkg => (pkg.barcodes || []).some((b: any) => String(b).toLowerCase() === query))
      );

      if (exactMatch) {
        this.selectProduct(exactMatch);
      } else if (localMatches.length > 0 && isNaN(Number(query))) {
        this.searchResults = localMatches;
      } else {
        // 2. Single backend search across all 16,000+ products in the database
        const fullProduct = await this.productService.getFullProductByBarcode(this.searchQuery.trim());
        if (fullProduct) {
          this.selectProduct(fullProduct);
        } else if (localMatches.length > 0) {
          this.searchResults = localMatches;
        } else {
          this.notFound = true;
        }
      }
    } catch (e) {
      console.error('Search pricing error:', e);
      this.notFound = true;
    } finally {
      this.isLoading = false;
      this.focusAndSelectInput();
    }
  }

  public selectProduct(product: Product) {
    this.scannedProduct = product;
    this.searchResults = [];
    this.notFound = false;
    this.focusAndSelectInput();
  }

  public getPriceIncludingTax(product: Product | null | undefined, price: number | null | undefined): number | null {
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

  private focusAndSelectInput() {
    setTimeout(() => {
      if (this.searchInputRef?.nativeElement) {
        this.searchInputRef.nativeElement.focus();
        this.searchInputRef.nativeElement.select();
      }
    }, 50);
  }

  private transformBackendProduct(prod: any): Product {
    const packages = (() => {
      const raw = prod.package_n_price;
      if (!raw) return [];
      if (Array.isArray(raw)) return [...raw];
      if (typeof raw === 'string') {
        try {
          const decoded = atob(raw);
          const parsed = JSON.parse(decoded);
          if (Array.isArray(parsed)) return [...parsed];
        } catch (e) {
          console.error('Failed to decode backend packages in transform:', e);
        }
      }
      return [];
    })();

    const hasPromo = !!(prod.promo_price && prod.promo_price > 0 && prod.promotion_name);

    const defaultPackage = packages.find(p => (p.price_list_type ?? '') === 'retail')
      || packages.find(p => p.price_list_id === 1)
      || packages[0];
    const defaultPrice = defaultPackage?.price ?? prod.price ?? 0;
    const defaultBarcode = prod.barcode 
      || (defaultPackage?.barcodes && defaultPackage.barcodes[0]) 
      || (packages[0]?.barcodes && packages[0].barcodes[0]) 
      || '';

    const resolvedPrice = hasPromo
      ? (prod.promo_price ?? defaultPrice)
      : (prod.effective_price != null ? prod.effective_price : (prod.retail_price != null ? prod.retail_price : defaultPrice));

    const resolvedRetailPrice = prod.retail_price != null
      ? prod.retail_price
      : (packages.find(p => (p.price_list_type ?? '') === 'retail')?.price ?? defaultPrice);

    return {
      id: prod.product_id || prod.id,
      barcode: defaultBarcode,
      itemNo: prod.sku || '',
      size: prod.uom_code || defaultPackage?.uom_code || '',
      name: prod.product_name || prod.name || 'Product Details',
      category: prod.category_name || 'Other',
      categoryId: prod.category_id,
      price: resolvedPrice,
      retail_price: resolvedRetailPrice,
      discount_percent: hasPromo ? prod.discount_percent : undefined,
      image: './assets/images/products/image-1.png',
      stockQuantity: prod.quantity_available ?? 0,
      stockOnHand: prod.quantity_on_hand ?? 0,
      stockAllocated: prod.quantity_allocated ?? 0,
      sku: prod.sku || '',
      brandName: prod.brand_name || '',
      description: prod.description || '',
      packages: packages,
      taxRate: prod.tax_rate ?? 0,
      taxIsInclusive: prod.tax_is_inclusive ?? false
    };
  }
}
