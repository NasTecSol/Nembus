import { CommonModule, Location } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { AccordionComponent } from '../../../../shared/accordion/accordion.component';
import { TranslateModule } from '@ngx-translate/core';
import { Router } from '@angular/router';
import { AddModalComponent } from '../add-modal/add-modal.component';
import { HttpClient } from '@angular/common/http';
import { ToastyService } from '../../../../core/services/toasty.service';

import { CheckIconComponent } from '../../../../shared/icons/check.component';
import { environment } from '../../../../../environments/environment';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-add-promotion',
  imports: [CommonModule, TranslateModule, AddModalComponent, FormsModule],
  templateUrl: './add-promotion.component.html',
})
export class AddPromotionComponent implements OnInit {
  private baseUrl = environment.baseUrl;
  public showModal: boolean = false;
  public selectedProduct: any = null;
  selectedType = 'percentage_discount';

  public categories: any[] = [];
  public products: any[] = [];
  public uoms: any[] = [];

  code: string = '';
  name: string = '';
  description: string = '';

  discountValue: string = '';
  couponCode: string = '';

  validFrom: string = '';
  validTo: string = '';

  minOrderAmount: string = '';
  minQuantity: string = '';

  usageLimit: number | null = null;
  usagePerCustomer: number | null = null;

  isStackable: boolean = false;
  isActive: boolean = true;

  getQuantity: number = 1;
  discountOnY: number = 100;
  applyToSameProduct: boolean = true;
  buyProductId: number | null = null;
  getProductId: number | null = null;

  actionMetadata: any = {};
  scheduleJson: any = null;
  metadata: any = {};

  public appliesTo: 'product' | 'category' | 'order' = 'product';
  public selectedProducts: any[] = [];
  public selectedCategories: any[] = [];
  public searchText: string = '';
  public filteredOptions: any[] = [];

  public buySearchText: string = '';
  public buyFilteredProducts: any[] = [];
  public getSearchText: string = '';
  public getFilteredProducts: any[] = [];

  happyHourDays: string[] = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
  ];
  happyHourStartTime: string = '';
  happyHourEndTime: string = '';
  weekDays: string[] = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ];

  public storeId: number = 0;
  public organizationId: number = 0;

  constructor(
    private location: Location,
    private router: Router,
    private http: HttpClient,
    private toasty: ToastyService,
  ) {}

  ngOnInit(): void {
    this.storeId = Number(localStorage.getItem('store_id'));
    const storeData = JSON.parse(localStorage.getItem('store_data') || '{}');
    this.organizationId = Number(storeData.organization_id);

    this.getCategories();
    this.getProducts();
  }

  toggleHappyHourDay(day: string): void {
    const index = this.happyHourDays.indexOf(day);

    if (index >= 0) {
      this.happyHourDays.splice(index, 1);
    } else {
      this.happyHourDays.push(day);
    }
  }

  getCategories(): void {
    this.http.get<any>(`${this.baseUrl}/api/pos/categories`).subscribe({
      next: (res) => {
        this.categories = res.data;
        console.log(this.categories);
      },
      error: (err) => {
        console.error(err);
      },
    });
  }

  getProducts(): void {
    if (!this.storeId) {
      console.error('Store ID not found');
      return;
    }

    if (!this.organizationId) {
      console.error('Organization ID not found');
      return;
    }

    this.http
      .get<any>(`${this.baseUrl}/api/products/master-catalog?organization_id=${this.organizationId}`)
      .subscribe({
        next: (res) => {
          const productList = Array.isArray(res.data) ? res.data : (res.data?.data || []);
          this.products = productList.map((item: any) => ({
            ...item,
            id: item.product_id || item.id,
            variants: Array.isArray(item.variants ?? item.product_variants) ? (item.variants ?? item.product_variants) : []
          }));
        },
        error: (err) => {
          console.error(err);
        },
      });
  }

extractProductUoms(product: any): void {
  const uomsMap = new Map<number, any>();

  if (Array.isArray(product.prices)) {
    product.prices.forEach((priceItem: any) => {
      // Extract UOM
      if (priceItem.uom_id && !uomsMap.has(priceItem.uom_id)) {
        uomsMap.set(priceItem.uom_id, {
          id: priceItem.uom_id,
          code: priceItem.uom_code,
          name: priceItem.uom_name || priceItem.uom_code
        });
      }
    });
  }

   product.uoms = Array.from(uomsMap.values());
  product.selectedUomId = product.uoms.length > 0 ? product.uoms[0].id : null;
}

  createPromotion(): void {

    if (!this.name || this.name.trim() === '') {
      this.toasty.error('Promotion name is required');
      return;
    }
    if (!this.code || this.code.trim() === '') {
      this.toasty.error('Promotion code is required');
      return;
    }
    
    if (this.selectedType === 'percentage_discount' || this.selectedType === 'fixed_discount') {
      if (this.discountValue === undefined || this.discountValue === null || Number(this.discountValue) <= 0) {
        this.toasty.error('Please enter a valid discount value');
        return;
      }
    }
    
    if (this.selectedType === 'buy_x_get_y') {
      if (!this.buyProductId) {
        this.toasty.error('Please select a product for the customer to buy');
        return;
      }
      if (!this.getProductId) {
        this.toasty.error('Please select a product for the customer to get');
        return;
      }
      if (!this.minQuantity || Number(this.minQuantity) <= 0) {
        this.toasty.error('Please specify the required quantity to buy');
        return;
      }
      if (!this.getQuantity || Number(this.getQuantity) <= 0) {
        this.toasty.error('Please specify the quantity given');
        return;
      }
    }
    
    if (this.selectedType === 'happy_hour') {
      if (!this.happyHourDays || this.happyHourDays.length === 0) {
        this.toasty.error('Please select at least one active day for happy hour');
        return;
      }
      if (!this.happyHourStartTime) {
        this.toasty.error('Please specify a start time for happy hour');
        return;
      }
      if (!this.happyHourEndTime) {
        this.toasty.error('Please specify an end time for happy hour');
        return;
      }
    }
    
    if (this.validFrom && this.validTo) {
      if (new Date(this.validFrom) > new Date(this.validTo)) {
        this.toasty.error('Start date cannot be after end date');
        return;
      }
    }

    const payload: any = {
      organization_id: this.organizationId,
      code: this.code,
      name: this.name,
      description: this.description,
      promotion_type: this.selectedType,
      discount_value:
        this.selectedType === 'buy_x_get_y' ? null : `${this.discountValue}`,

      applies_to: this.appliesTo,

      valid_from: this.validFrom
        ? new Date(this.validFrom).toISOString()
        : null,
      valid_to: this.validTo ? new Date(this.validTo).toISOString() : null,

      min_order_amount: `${this.minOrderAmount}`,
      min_quantity: this.minQuantity ? String(this.minQuantity) : null,

      coupon_code: this.couponCode || null,

      usage_limit: this.usageLimit,
      usage_per_customer: this.usagePerCustomer,

      is_stackable: this.isStackable,
      is_active: this.isActive,

      store_ids: [this.storeId],

      action_metadata: {},
      metadata: {},
    };

    // Build target_uoms and target_variants
    const targetUoms: { [key: string]: number[] } = {};
    const targetVariants: { [key: string]: number[] } = {};
    
    if (this.appliesTo === 'product') {
      payload.target_product_ids = [];
      this.selectedProducts.forEach(p => {
        if (p.selectedUomId) {
          targetUoms[p.id] = [Number(p.selectedUomId)];
        }
        if (p.selectedVariantId) {
          targetVariants[p.id] = [Number(p.selectedVariantId)];
        }
      });
      } else if (this.appliesTo === 'category') {
      payload.target_category_ids = [];
    }

    if (Object.keys(targetUoms).length > 0) {
      payload.metadata.target_uoms = targetUoms;
    }
    
    if (Object.keys(targetVariants).length > 0) {
      payload.metadata.target_variants = targetVariants;
    }

    // percentage_discount & fixed_discount
    if (this.selectedType === 'percentage_discount' || this.selectedType === 'fixed_discount') {
      if (this.appliesTo === 'product') {
        payload.target_product_ids = this.selectedProducts.map(p => p.id);
      } else if (this.appliesTo === 'category') {
        payload.target_category_ids = this.selectedCategories.map(c => c.category_id);
      }
    }

    // buy_x_get_y
    if (this.selectedType === 'buy_x_get_y') {
      payload.applies_to = 'product';
      const targetIds = [];
      if (this.buyProductId) targetIds.push(Number(this.buyProductId));
      if (this.getProductId) targetIds.push(Number(this.getProductId));
      payload.target_product_ids = targetIds;

      payload.action_metadata = {
        buy_id: Number(this.buyProductId),
        buy_qty: Number(this.minQuantity),
        get_id: Number(this.getProductId),
        get_qty: Number(this.getQuantity),
        discount_percent: Number(this.discountOnY),
      };
    }

    // HAPPY HOUR
    if (this.selectedType === 'happy_hour') {
      payload.action_metadata = {
        days: this.happyHourDays,
        start_time: this.happyHourStartTime,
        end_time: this.happyHourEndTime
      };
    }

    console.log(payload);

    this.http.post(`${this.baseUrl}/api/promotions`, payload).subscribe({
      next: () => {
        this.router.navigate(['promotions-discount/promotion/list']);
      },
      error: (err) => {
        console.error(err);
      },
    });
  }

  addProduct(product: any) {
    this.selectedProduct = product;
    this.showModal = true;
  }
  handlePromotionSubmit(event: { product: any; discount: string }) {
    console.log('Promotion submitted:', event);
    // Add your logic here to save it
    this.showModal = false;
  }

  private _filterItems(items: any[], searchText: string, key: string = 'name'): any[] {
    const value = searchText.toLowerCase().trim();
    if (!value) return [];
    return items.filter((item: any) => item[key]?.toLowerCase().includes(value));
  }

    
  filterOptions(): void {
    if (this.appliesTo === 'product') {
      this.filteredOptions = this._filterItems(this.products, this.searchText, 'name');
    } else {
      this.filteredOptions = this._filterItems(this.categories, this.searchText, 'category_name');
    }
  }

  filterBuyProducts(): void {
    this.buyFilteredProducts = this._filterItems(this.products, this.buySearchText, 'name');
  }

  filterGetProducts(): void {
    this.getFilteredProducts = this._filterItems(this.products, this.getSearchText, 'name');
  }

  selectBuyProduct(product: any): void {
    this.buyProductId = product.id;
    this.buySearchText = product.name;
    this.buyFilteredProducts = [];
  }

  selectGetProduct(product: any): void {
    this.getProductId = product.id;
    this.getSearchText = product.name;
    this.getFilteredProducts = [];
  }

  selectOption(item: any): void {
  if (this.appliesTo === 'product') {
    const exists = this.selectedProducts.some(
      (product: any) => product.id === item.id
    );

    if (!exists) {
      const selectedProduct = {
        ...item,
        uoms: [],
        selectedUomId: null,
        selectedVariantId: null
      };

      this.selectedProducts.push(selectedProduct);

      // Fetch UOMs and variants from prices
      this.extractProductUoms(selectedProduct);
    }
  } else {
    const exists = this.selectedCategories.some(
      (category: any) => category.category_id === item.category_id
    );

    if (!exists) {
      this.selectedCategories.push(item);
    }
  }

  this.filteredOptions = [];
  this.searchText = '';
}

  removeOption(item: any): void {
    if (this.appliesTo === 'product') {
      this.selectedProducts = this.selectedProducts.filter(
        (product: any) => product.id !== item.id
      );
    } else if (this.appliesTo === 'category') {
      this.selectedCategories = this.selectedCategories.filter(
        (c: any) => c.category_id !== item.category_id
      );
    }
  }

  getBasePrice(product: any): number {

    if (Array.isArray(product.prices) && product.prices.length > 0) {
      const matchingPrices = product.prices.filter((p: any) => {
        let match = p.is_active !== false; // If is_active is present, check it
        
        if (product.selectedUomId) {
           match = match && Number(p.uom_id) === Number(product.selectedUomId);
        }
        
        if (product.selectedVariantId) {
           match = match && Number(p.product_variant_id) === Number(product.selectedVariantId);
        } else if (p.product_variant_id) {
           // If variant is not selected, but price has a variant, don't match
           // (or maybe match if it's the base? Let's just strictly match)
           match = match && false;
        }

        return match;
      });

      let priceObj = matchingPrices.find((p: any) => String(p.price_list_code || '').toUpperCase().includes('RETAIL'));
      if (!priceObj && matchingPrices.length > 0) {
        priceObj = matchingPrices[0];
      }

      if (priceObj && Number.isFinite(Number(priceObj.price))) {
        return Number(priceObj.price);
      }
    }

    const candidates = [
      product["base_price"],
      product["basePrice"],
      product["price"],
      product["selling_price"],
      product["retail_price"],
      product["effective_price"],
    ];

    for (const candidate of candidates) {
      const parsed = Number(candidate);
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    }

    return 0;
  }

  getPromoPrice(product: any): string {
    const basePrice = this.getBasePrice(product);
    if (!basePrice) return '-';

    const discount = Number(this.discountValue);
    if (!discount || isNaN(discount)) return basePrice.toFixed(2);

    if (this.selectedType === 'percentage_discount') {
      const promo = basePrice - (basePrice * discount / 100);
      return Math.max(0, promo).toFixed(2);
    } else if (this.selectedType === 'fixed_discount') {
      const promo = basePrice - discount;
      return Math.max(0, promo).toFixed(2);
    }
    
    return '-';
  }

  changeAppliesTo(): void {
    this.selectedProducts = [];
    this.selectedCategories = [];

    this.searchText = '';
    this.filteredOptions = [];
  }

  goBack() {
    this.location.back();
  }
  submit() {
    this.router.navigate(['/promotions']);
  }
}
