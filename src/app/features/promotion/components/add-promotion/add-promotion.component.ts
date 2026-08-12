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

  public appliesTo: 'product' | 'category' = 'product';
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

    if (!storeId) {
      console.error('Store ID not found');
      return;
    }

    this.http
      .get<any>(`${this.baseUrl}/api/pos/stores/${storeId}/products`)
      .subscribe({
        next: (res) => {
          this.products = res.data;
        },
        error: (err) => {
          console.error(err);
        },
      });
  }

  createPromotion(): void {
    const storeId = Number(localStorage.getItem('store_id'));

    const payload: any = {
      organization_id: 1,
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

      min_order_amount: this.minOrderAmount,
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
      product.product_name?.toLowerCase().includes(value)
    );
  } else {
    this.filteredOptions = this.categories.filter((category: any) =>
      category.category_name?.toLowerCase().includes(value)
    );
  }
}

selectOption(item: any): void {
  if (this.appliesTo === 'product') {
    const exists = this.selectedProducts.some(
      (product: any) => product.product_id === item.product_id
    );

    if (!exists) {
      this.selectedProducts.push(item);
    }
  } else {
    const exists = this.selectedCategories.some(
      (category: any) => category.category_id === item.category_id
    );

    if (!exists) {
      this.selectedCategories.push(item);
    }
  }

  this.searchText = '';
  this.filteredOptions = [];
}

removeOption(item: any): void {
  if (this.appliesTo === 'product') {
    this.selectedProducts = this.selectedProducts.filter(
      (product: any) => product.product_id !== item.product_id
    );
  } else {
    this.selectedCategories = this.selectedCategories.filter(
      (category: any) => category.category_id !== item.category_id
    );
  }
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
