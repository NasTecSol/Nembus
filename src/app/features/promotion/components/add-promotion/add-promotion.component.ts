import { CommonModule, Location } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { AccordionComponent } from '../../../../shared/accordion/accordion.component';
import { TranslateModule } from '@ngx-translate/core';
import { Router } from '@angular/router';
import { AddModalComponent } from '../add-modal/add-modal.component';
import { HttpClient } from '@angular/common/http';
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

  public categories = [];
  public products = [];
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

  public appliesTo: 'product' | 'category' | 'all' = 'product';
  public selectedProducts: any[] = [];
  public selectedCategories: any[] = [];
  public searchText: string = '';
  public filteredOptions: any[] = [];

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

  constructor(
    private location: Location,
    private router: Router,
    private http: HttpClient,
  ) {}

  ngOnInit(): void {
    this.getCategories();
    this.getProducts();
    this.getUoms();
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
    const storeId = localStorage.getItem('store_id');
    const storeData = JSON.parse(localStorage.getItem('store_data') || '{}');
    const organizationId = Number(storeData.organization_id);

    if (!storeId) {
      console.error('Store ID not found');
      return;
    }

    if (!organizationId) {
    console.error('Organization ID not found');
    return;
  }

    this.http
      .get<any>(`${this.baseUrl}/api/products/master-catalog?organization_id=${organizationId}`)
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


  getUoms(): void {
  this.http
    .get<any>(`${this.baseUrl}/api/uoms`)
    .subscribe({
      next: (res) => {
        this.uoms = res.data || [];

        console.log('UOMs:', this.uoms);
      },
      error: (err) => {
        console.error('Error fetching UOMs:', err);
      },
    });
}

getProductUoms(product: any): void {
  this.http
    .get<any>(
      `${this.baseUrl}/api/products/${product.id}/uom-conversions`
    )
    .subscribe({
      next: (res) => {
        const conversions = res.data || [];

        const uomIds = new Set<number>();

        conversions.forEach((conversion: any) => {
          uomIds.add(Number(conversion.from_uom_id));
          uomIds.add(Number(conversion.to_uom_id));
        });

        product.uoms = this.uoms.filter((uom: any) =>
          uomIds.has(Number(uom.id))
        );

        product.selectedUomId = null;

        console.log('Product:', product.name);
        console.log('Available UOMs:', product.uoms);
      },

      error: (err) => {
        console.error(
          `Error fetching UOM conversions for product ${product.id}:`,
          err
        );
      },
    });
}

  createPromotion(): void {
    const storeId = Number(localStorage.getItem('store_id'));
    const storeData = JSON.parse(localStorage.getItem('store_data') || '{}');
    const organizationId = Number(storeData.organization_id);

    const payload: any = {
      organization_id: organizationId,
      code: this.code,
      name: this.name,
      description: this.description,
      promotion_type: this.selectedType,
      discount_value:
        this.selectedType === 'buy_x_get_y' ? null : `${this.discountValue}`,

      applies_to: this.appliesTo,
      target_product_ids: [],
      target_category_ids: [],
      target_customer_types: [],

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

      store_ids: [storeId],

      action_metadata: {},
      metadata: {},
    };

    // Build target_uoms and target_variants
    const targetUoms: { [key: string]: number[] } = {};
    const targetVariants: { [key: string]: number[] } = {};
    
    if (this.appliesTo === 'product') {
      this.selectedProducts.forEach(p => {
        if (p.selectedUomId) {
          targetUoms[p.id] = [Number(p.selectedUomId)];
        }
        if (p.selectedVariantId) {
          targetVariants[p.id] = [Number(p.selectedVariantId)];
        }
      });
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
        buy_id: this.buyProductId,
        buy_qty: this.minQuantity,
        get_id: this.getProductId,
        get_qty: this.getQuantity,
        discount_percent: this.discountOnY,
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

  filterOptions(): void {
    const value = this.searchText.toLowerCase().trim();

    if (!value) {
      this.filteredOptions = [];
      return;
    }

    if (this.appliesTo === 'product') {
      this.filteredOptions = this.products.filter((product: any) =>
        product.name?.toLowerCase().includes(value),
      );
    } else {
      this.filteredOptions = this.categories.filter((category: any) =>
        category.category_name?.toLowerCase().includes(value),
      );
    }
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

      // Fetch UOMs for the selected product
      this.getProductUoms(selectedProduct);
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
    let uomCode: string | null = null;
    if (product.selectedUomId && Array.isArray(product.uoms)) {
      const selectedUom = product.uoms.find((u: any) => Number(u.id) === Number(product.selectedUomId));
      if (selectedUom) {
        uomCode = selectedUom.code;
      }
    }

    if (Array.isArray(product.prices) && product.prices.length > 0) {
      const matchingPrices = product.prices.filter((p: any) => {
        let match = p.is_active !== false; // If is_active is present, check it
        
        if (product.selectedUomId) {
           // Only match if uom_code matches
           match = match && p.uom_code === uomCode;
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
