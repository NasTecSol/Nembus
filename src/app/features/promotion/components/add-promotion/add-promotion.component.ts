import { CommonModule, Location } from '@angular/common';
import { Component, ElementRef, HostListener, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { environment } from '../../../../../environments/environment';
import { AuthService } from '../../../../core/services/auth.service';
import { ToastyService } from '../../../../core/services/toasty.service';

type PromotionType =
  | 'percentage_discount'
  | 'fixed_discount'
  | 'buy_x_get_y'
  | 'happy_hour'
  | 'bucket_combo';

type AppliesTo = 'product' | 'category' | 'order';
type ComboType = 'fixed_price' | 'percentage' | 'fixed_discount';
type CustomerTier = 'gold' | 'silver' | 'bronze';
type CustomerType = 'retail' | 'wholesale';

interface Product {
  id: number;
  name: string;
  sku?: string;
  barcode?: string;
  category_name?: string;
  base_uom_name?: string;
  base_uom_code?: string;
  prices?: any[];
  variants?: any[];
  uoms?: Uom[];
  base_price?: number | string | null;
  basePrice?: number | string | null;
  price?: number | string | null;
  selling_price?: number | string | null;
  retail_price?: number | string | null;
  effective_price?: number | string | null;
  selectedUomId?: number | null;
  selectedVariantId?: number | null;
}

interface Uom {
  id: number;
  code?: string;
  name?: string;
}

interface BucketItem {
  product_id: number;
  product_name: string;
  base_uom_name: string;
  product_variant_id: number | null;
  variant_name: string;
  quantity: number;
  variants: any[];
  base_price?: number;
  product?: Product;
}

@Component({
  selector: 'app-add-promotion',
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './add-promotion.component.html',
})
export class AddPromotionComponent implements OnInit, OnDestroy {
  private readonly baseUrl = environment.baseUrl;
  private readonly authService = inject(AuthService);

  readonly promotionTypes: Array<{
    value: PromotionType;
    label: string;
    icon: string;
  }> = [
    { value: 'percentage_discount', label: 'CREATE_PROMOTION.PERCENTAGE', icon: 'percent' },
    { value: 'fixed_discount', label: 'CREATE_PROMOTION.FIXED_AMOUNT', icon: 'fa-money-bill-wave' },
    { value: 'buy_x_get_y', label: 'CREATE_PROMOTION.BUY_X_GET_Y', icon: 'fa-cart-plus' },
    { value: 'happy_hour', label: 'CREATE_PROMOTION.HAPPY_HOUR', icon: 'fa-clock' },
    { value: 'bucket_combo', label: 'CREATE_PROMOTION.BUCKET_COMBO', icon: 'fa-layer-group' },
  ];

  readonly comboOptions: Array<{
    value: ComboType;
    label: string;
    description: string;
    icon: string;
  }> = [
    {
      value: 'fixed_price',
      label: 'CREATE_PROMOTION.FIXED_COMBO_PRICE',
      description: 'CREATE_PROMOTION.FIXED_COMBO_DESC',
      icon: 'fa-money-bill-wave',
    },
    {
      value: 'percentage',
      label: 'CREATE_PROMOTION.PERCENTAGE_DISCOUNT',
      description: 'CREATE_PROMOTION.PERCENTAGE_COMBO_DESC',
      icon: 'fa-percent',
    },
    {
      value: 'fixed_discount',
      label: 'CREATE_PROMOTION.FIXED_DISCOUNT_AMOUNT',
      description: 'CREATE_PROMOTION.FIXED_DISCOUNT_COMBO_DESC',
      icon: 'fa-tags',
    },
  ];

  readonly weekDays = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ];

  readonly customerTierOptions = [
    { value: 'gold' as CustomerTier, label: 'CREATE_PROMOTION.TIER_GOLD' },
    { value: 'silver' as CustomerTier, label: 'CREATE_PROMOTION.TIER_SILVER' },
    { value: 'bronze' as CustomerTier, label: 'CREATE_PROMOTION.TIER_BRONZE' },
  ];

  readonly customerTypeOptions = [
    { value: 'retail' as CustomerType, label: 'CREATE_PROMOTION.TYPE_RETAIL' },
    { value: 'wholesale' as CustomerType, label: 'CREATE_PROMOTION.TYPE_WHOLESALE' },
  ];

  selectedCustomerTiers: CustomerTier[] = [];
  showCustomerTierDropdown = false;

  selectedCustomerTypes: CustomerType[] = [];
  showCustomerTypeDropdown = false;

  selectedType: PromotionType = 'percentage_discount';
  appliesTo: AppliesTo = 'product';
  comboType: ComboType = 'fixed_price';

  categories: any[] = [];
  products: Product[] = [];

  code = '';
  name = '';
  description = '';
  discountValue: string | number = '';
  couponCode = '';

  validFrom = '';
  validTo = '';
  minOrderAmount: string | number = '';
  minQuantity: string | number = '';

  usageLimit: number | null = null;
  usagePerCustomer: number | null = null;

  isStackable = false;
  isActive = true;

  getQuantity = 1;
  discountOnY = 100;
  buyProductId: number | null = null;
  selectedBuyProduct: Product | null = null;
  getProductId: number | null = null;
  selectedGetProduct: Product | null = null;

  selectedProducts: Product[] = [];
  selectedCategories: any[] = [];

  searchText = '';
  filteredOptions: any[] = [];
  isLoadingTargetSearch = false;
  private targetSearchDebounceTimer: any = null;

  buySearchText = '';
  buyFilteredProducts: Product[] = [];
  isLoadingBuySearch = false;
  activeBuyIndex = -1;
  private buySearchDebounceTimer: any = null;

  getSearchText = '';
  getFilteredProducts: Product[] = [];
  isLoadingGetSearch = false;
  activeGetIndex = -1;
  private getSearchDebounceTimer: any = null;

  comboPrice: number | string = '';
  comboDiscountValue: number | string = '';

  bucketItems: BucketItem[] = [];
  bucketSearchText = '';
  bucketFilteredProducts: Product[] = [];
  isLoadingBucketSearch = false;
  activeBucketIndex = -1;
  private bucketSearchDebounceTimer: any = null;
  selectedBucketProduct: Product | null = null;
  selectedBucketVariantId: number | null = null;
  bucketItemQuantity = 1;

  happyHourDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  happyHourStartTime = '';
  happyHourEndTime = '';

  storeId = 0;
  selectedStoreIds: number[] = [];
  availableStores: any[] = [];
  isLoadingStores = false;
  organizationId = 0;

  constructor(
    private readonly location: Location,
    private readonly router: Router,
    private readonly http: HttpClient,
    private readonly toasty: ToastyService,
    private readonly elementRef: ElementRef,
    private readonly translate: TranslateService,
  ) {}

  ngOnInit(): void {
    this.loadLocalStoreContext();
    this.getStores();
    this.getCategories();
    this.getProducts();
  }

  ngOnDestroy(): void {
    if (this.targetSearchDebounceTimer) clearTimeout(this.targetSearchDebounceTimer);
    if (this.buySearchDebounceTimer) clearTimeout(this.buySearchDebounceTimer);
    if (this.getSearchDebounceTimer) clearTimeout(this.getSearchDebounceTimer);
    if (this.bucketSearchDebounceTimer) clearTimeout(this.bucketSearchDebounceTimer);
  }

  private loadLocalStoreContext(): void {
    const storeId = Number(localStorage.getItem('store_id'));

    if (Number.isFinite(storeId) && storeId > 0) {
      this.storeId = storeId;
      this.selectedStoreIds = [storeId];
    }

    const storeData = JSON.parse(localStorage.getItem('store_data') || '{}');
    this.organizationId = Number(storeData.organization_id) || this.authService.getOrganizationId() || 1;
  }

  getStores(): void {
    this.isLoadingStores = true;

    this.http.get<any>(`${this.baseUrl}/api/stores`).subscribe({
      next: (res) => {
        const stores = Array.isArray(res?.data)
          ? res.data
          : Array.isArray(res)
            ? res
            : [];

        this.availableStores = stores
          .filter((store: any) => store?.id && store.is_active !== false)
          .map((store: any) => ({
            ...store,
            id: Number(store.id),
          }));

        if (this.storeId > 0 && !this.selectedStoreIds.includes(this.storeId)) {
          this.selectedStoreIds = [this.storeId];
        }

        this.isLoadingStores = false;
      },
      error: (err) => {
        console.error('Failed to load stores', err);
        this.isLoadingStores = false;
      },
    });
  }

  toggleStoreSelection(storeId: number): void {
    const id = Number(storeId);
    if (!Number.isFinite(id) || id <= 0) return;

    const index = this.selectedStoreIds.indexOf(id);

    if (index >= 0) {
      this.selectedStoreIds.splice(index, 1);
    } else {
      this.selectedStoreIds.push(id);
    }
  }

  isStoreSelected(storeId: number): boolean {
    return this.selectedStoreIds.includes(Number(storeId));
  }

  selectAllStores(): void {
    this.selectedStoreIds = this.availableStores
      .map((store) => Number(store.id))
      .filter((id) => Number.isFinite(id) && id > 0);
  }

  clearAllStores(): void {
    this.selectedStoreIds = [];
  }

  toggleCustomerTierDropdown(): void {
    this.showCustomerTierDropdown = !this.showCustomerTierDropdown;
  }

  toggleCustomerTier(tier: CustomerTier): void {
    this.toggleSelection(this.selectedCustomerTiers, tier);
  }

  isCustomerTierSelected(tier: CustomerTier): boolean {
    return this.selectedCustomerTiers.includes(tier);
  }

  clearAllCustomerTiers(): void {
    this.selectedCustomerTiers = [];
  }

  getCustomerTiersDisplayLabel(): string {
    return this.getSelectionLabel(
      this.selectedCustomerTiers,
      this.customerTierOptions,
      this.translate.instant('CREATE_PROMOTION.ALL_CUSTOMERS'),
    );
  }

  toggleCustomerTypeDropdown(): void {
    this.showCustomerTypeDropdown = !this.showCustomerTypeDropdown;
  }

  toggleCustomerType(type: CustomerType): void {
    this.toggleSelection(this.selectedCustomerTypes, type);
  }

  isCustomerTypeSelected(type: CustomerType): boolean {
    return this.selectedCustomerTypes.includes(type);
  }

  clearAllCustomerTypes(): void {
    this.selectedCustomerTypes = [];
  }

  getCustomerTypesDisplayLabel(): string {
    return this.getSelectionLabel(
      this.selectedCustomerTypes,
      this.customerTypeOptions,
      this.translate.instant('CREATE_PROMOTION.ALL_TYPES'),
    );
  }

  private toggleSelection<T>(items: T[], value: T): void {
    const index = items.indexOf(value);

    if (index >= 0) {
      items.splice(index, 1);
    } else {
      items.push(value);
    }
  }

  private getSelectionLabel<T extends string>(
    selected: T[],
    options: ReadonlyArray<{ value: T; label: string }>,
    emptyLabel: string,
  ): string {
    if (!selected.length) return emptyLabel;

    return selected
      .map((value) => {
        const option = options.find((opt) => opt.value === value);
        return option ? this.translate.instant(option.label) : value;
      })
      .join(', ');
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (
      this.showCustomerTierDropdown &&
      !this.elementRef.nativeElement.querySelector('.customer-tier-container')?.contains(target)
    ) {
      this.showCustomerTierDropdown = false;
    }

    if (
      this.showCustomerTypeDropdown &&
      !this.elementRef.nativeElement.querySelector('.customer-type-container')?.contains(target)
    ) {
      this.showCustomerTypeDropdown = false;
    }

    if (
      this.buyFilteredProducts.length &&
      !this.elementRef.nativeElement.querySelector('.buy-search-container')?.contains(target)
    ) {
      this.buyFilteredProducts = [];
      this.activeBuyIndex = -1;
    }

    if (
      this.getFilteredProducts.length &&
      !this.elementRef.nativeElement.querySelector('.get-search-container')?.contains(target)
    ) {
      this.getFilteredProducts = [];
      this.activeGetIndex = -1;
    }

    if (
      this.bucketFilteredProducts.length &&
      !this.elementRef.nativeElement.querySelector('.bucket-search-container')?.contains(target)
    ) {
      this.bucketFilteredProducts = [];
      this.activeBucketIndex = -1;
    }
  }

  @HostListener('document:keydown.escape')
  onEscapePress(): void {
    this.showCustomerTierDropdown = false;
    this.showCustomerTypeDropdown = false;
    this.buyFilteredProducts = [];
    this.getFilteredProducts = [];
    this.bucketFilteredProducts = [];
    this.activeBuyIndex = -1;
    this.activeGetIndex = -1;
    this.activeBucketIndex = -1;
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
        this.categories = Array.isArray(res?.data) ? res.data : [];
      },
      error: (err) => console.error('Failed to load categories', err),
    });
  }

  getProducts(): void {
    const orgId = this.organizationId || this.authService.getOrganizationId() || 1;
    if (!orgId) {
      console.error('Organization ID not found');
      this.products = [];
      return;
    }

    this.http
      .get<any>(
        `${this.baseUrl}/api/products/master-catalog?organization_id=${orgId}`,
      )
      .subscribe({
        next: (res) => {
          const productList = Array.isArray(res?.data)
            ? res.data
            : Array.isArray(res?.data?.data)
              ? res.data.data
              : [];

          const mapped = productList.map((item: any) => this.normalizeProduct(item));
          this.mergeProductsIntoCatalog(mapped);
        },
        error: (err) => {
          console.error('Failed to load products', err);
          this.products = [];
        },
      });
  }

  private getCleanStoreIds(): number[] {
    return [...new Set(
      this.selectedStoreIds
        .map(Number)
        .filter((id) => Number.isFinite(id) && id > 0),
    )];
  }

  extractProductUoms(product: Product): void {
    const uoms = new Map<number, Uom>();

    for (const price of product.prices ?? []) {
      if (!price.uom_id || uoms.has(Number(price.uom_id))) continue;

      uoms.set(Number(price.uom_id), {
        id: Number(price.uom_id),
        code: price.uom_code,
        name: price.uom_name || price.uom_code,
      });
    }

    if (uoms.size === 0 && (product.base_uom_name || product.base_uom_code || (product as any).base_uom_id)) {
      const uomId = Number((product as any).base_uom_id) || 1;
      uoms.set(uomId, {
        id: uomId,
        code: product.base_uom_code || product.base_uom_name,
        name: product.base_uom_name || product.base_uom_code || 'Default',
      });
    }

    product.uoms = [...uoms.values()];
    product.selectedUomId = product.uoms[0]?.id ?? null;
  }

  createPromotion(): void {
    if (!this.validatePromotion()) return;

    const payload = this.buildPayload();
    const url = `${this.baseUrl}/api/promotions`;

    this.http.post(url, payload).subscribe({
      next: () => this.router.navigate(['promotions-discount/promotion/list']),
      error: (err) => console.error('Failed to create promotion', err),
    });
  }

  private validatePromotion(): boolean {
    if (!this.name.trim()) {
      return this.showError('CREATE_PROMOTION.ERRORS.NAME_REQUIRED');
    }

    if (!this.code.trim()) {
      return this.showError('CREATE_PROMOTION.ERRORS.CODE_REQUIRED');
    }

    if (this.requiresDiscountValue() && this.toNumber(this.discountValue) <= 0) {
      return this.showError('CREATE_PROMOTION.ERRORS.VALID_DISCOUNT_VALUE');
    }

    if (this.selectedType === 'buy_x_get_y' && !this.validateBuyXGetY()) {
      return false;
    }

    if (this.selectedType === 'happy_hour' && !this.validateHappyHour()) {
      return false;
    }

    if (this.selectedType === 'bucket_combo' && !this.validateBucketCombo()) {
      return false;
    }

    if (this.validFrom && this.validTo && new Date(this.validFrom) > new Date(this.validTo)) {
      return this.showError('CREATE_PROMOTION.ERRORS.DATE_RANGE_INVALID');
    }

    if (!this.getCleanStoreIds().length) {
      return this.showError('CREATE_PROMOTION.ERRORS.SELECT_STORE');
    }

    return true;
  }

  private requiresDiscountValue(): boolean {
    return this.selectedType === 'percentage_discount' || this.selectedType === 'fixed_discount';
  }

  private validateBuyXGetY(): boolean {
    if (!this.buyProductId) {
      return this.showError('CREATE_PROMOTION.ERRORS.SELECT_BUY_PRODUCT');
    }

    if (!this.getProductId) {
      return this.showError('CREATE_PROMOTION.ERRORS.SELECT_GET_PRODUCT');
    }

    if (this.toNumber(this.minQuantity) <= 0) {
      return this.showError('CREATE_PROMOTION.ERRORS.SPECIFY_BUY_QUANTITY');
    }

    if (this.getQuantity <= 0) {
      return this.showError('CREATE_PROMOTION.ERRORS.SPECIFY_GET_QUANTITY');
    }

    return true;
  }

  private validateHappyHour(): boolean {
    if (!this.happyHourDays.length) {
      return this.showError('CREATE_PROMOTION.ERRORS.SELECT_ACTIVE_DAY');
    }

    if (!this.happyHourStartTime) {
      return this.showError('CREATE_PROMOTION.ERRORS.SPECIFY_START_TIME');
    }

    if (!this.happyHourEndTime) {
      return this.showError('CREATE_PROMOTION.ERRORS.SPECIFY_END_TIME');
    }

    return true;
  }

  private validateBucketCombo(): boolean {
    if (this.bucketItems.length < 2) {
      return this.showError('CREATE_PROMOTION.ERRORS.BUCKET_MIN_ITEMS');
    }

    for (const item of this.bucketItems) {
      if (item.quantity < 1) {
        return this.showError('CREATE_PROMOTION.ERRORS.ITEM_MIN_QUANTITY');
      }
    }

    if (this.comboType === 'fixed_price' && this.toNumber(this.comboPrice) <= 0) {
      return this.showError('CREATE_PROMOTION.ERRORS.VALID_COMBO_PRICE');
    }

    if (this.comboType === 'percentage') {
      const discount = this.toNumber(this.comboDiscountValue);

      if (discount < 1 || discount > 100) {
        return this.showError('CREATE_PROMOTION.ERRORS.DISCOUNT_PERCENT_RANGE');
      }
    }

    if (this.comboType === 'fixed_discount' && this.toNumber(this.comboDiscountValue) <= 0) {
      return this.showError('CREATE_PROMOTION.ERRORS.VALID_FIXED_DISCOUNT');
    }

    return true;
  }

  private showError(messageKey: string): false {
    this.toasty.error(this.translate.instant(messageKey));
    return false;
  }

  private toNumber(value: string | number | null | undefined): number {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  }

  private buildPayload(): any {
    const payload: any = {
      organization_id: this.organizationId,
      code: this.code.trim(),
      name: this.name.trim(),
      description: this.description,
      promotion_type: this.selectedType,
      discount_value: this.getDiscountValue(),
      applies_to: this.appliesTo,
      valid_from: this.validFrom ? new Date(this.validFrom).toISOString() : null,
      valid_to: this.validTo ? new Date(this.validTo).toISOString() : null,
      min_order_amount:
        this.selectedType === 'bucket_combo' ? null : this.minOrderAmount ? String(this.minOrderAmount) : null,
      min_quantity:
        this.selectedType === 'bucket_combo' ? null : this.minQuantity ? String(this.minQuantity) : null,
      coupon_code: this.couponCode || null,
      usage_limit: this.usageLimit,
      usage_per_customer: this.usagePerCustomer,
      is_stackable: this.isStackable,
      is_active: this.isActive,
      store_ids: this.getCleanStoreIds(),
      target_customer_tiers: [...this.selectedCustomerTiers],
      target_customer_types: [...this.selectedCustomerTypes],
      action_metadata: {},
      metadata: {},
    };

    this.addTargetMetadata(payload);

    if (this.selectedType === 'percentage_discount' || this.selectedType === 'fixed_discount') {
      if (this.appliesTo === 'product') {
        payload.target_product_ids = this.selectedProducts.map((product) => product.id);
      } else if (this.appliesTo === 'category') {
        payload.target_category_ids = this.selectedCategories.map(
          (category) => category.category_id,
        );
      }
    }

    switch (this.selectedType) {
      case 'buy_x_get_y':
        payload.applies_to = 'product';
        payload.target_product_ids = [this.buyProductId, this.getProductId].map(Number);
        payload.action_metadata = {
          buy_id: Number(this.buyProductId),
          buy_qty: this.toNumber(this.minQuantity),
          get_id: Number(this.getProductId),
          get_qty: this.getQuantity,
          discount_percent: this.discountOnY,
        };
        break;

      case 'happy_hour':
        payload.action_metadata = {
          days: this.happyHourDays,
          start_time: this.happyHourStartTime,
          end_time: this.happyHourEndTime,
        };
        break;

      case 'bucket_combo':
        delete payload.applies_to;
        payload.target_product_ids = [
          ...new Set(this.bucketItems.map((item) => Number(item.product_id))),
        ];
        payload.action_metadata = this.buildBucketMetadata();
        const bucketVariants: Record<string, number[]> = {};
        for (const bItem of this.bucketItems) {
          if (bItem.product_variant_id) {
            bucketVariants[bItem.product_id] = [Number(bItem.product_variant_id)];
          }
        }
        if (Object.keys(bucketVariants).length > 0) {
          payload.metadata = payload.metadata || {};
          payload.metadata.target_variants = bucketVariants;
        }
        break;
    }

    return payload;
  }

  private getDiscountValue(): string | null {
    if (
      this.selectedType === 'buy_x_get_y' ||
      (this.selectedType === 'bucket_combo' && this.comboType === 'fixed_price')
    ) {
      return null;
    }

    return this.selectedType === 'bucket_combo'
      ? String(this.comboDiscountValue)
      : String(this.discountValue);
  }

  private addTargetMetadata(payload: any): void {
    if (this.appliesTo !== 'product') {
      if (this.appliesTo === 'category') {
        payload.target_category_ids = this.selectedCategories.map(
          (category) => category.category_id,
        );
      }
      return;
    }

    payload.target_product_ids ??= this.selectedProducts.map((product) => product.id);

    const targetUoms: Record<string, number[]> = {};
    const targetVariants: Record<string, number[]> = {};

    for (const product of this.selectedProducts) {
      if (product.selectedUomId) {
        targetUoms[product.id] = [Number(product.selectedUomId)];
      }

      if (product.selectedVariantId) {
        targetVariants[product.id] = [Number(product.selectedVariantId)];
      }
    }

    if (Object.keys(targetUoms).length) {
      payload.metadata.target_uoms = targetUoms;
    }

    if (Object.keys(targetVariants).length) {
      payload.metadata.target_variants = targetVariants;
    }
  }

  private buildBucketMetadata(): any {
    const metadata: any = {
      combo_type: this.comboType,
      bucket_items: this.bucketItems.map((item) => ({
        product_id: Number(item.product_id),
        quantity: Number(item.quantity),
        ...(item.product_variant_id
          ? {
              product_variant_id: Number(item.product_variant_id),
              variant_name: item.variant_name || '',
            }
          : {}),
      })),
    };

    if (this.comboType === 'fixed_price') {
      metadata.combo_price = this.toNumber(this.comboPrice);
    } else {
      metadata.discount_value = this.toNumber(this.comboDiscountValue);
    }

    return metadata;
  }

  private normalizeProduct(item: any): Product {
    const id = Number(item.id ?? item.product_id);
    const name = String(item.name ?? item.product_name ?? `Product #${id}`).trim();
    const sku = String(item.sku ?? item.code ?? item.product_sku ?? '').trim();
    const barcode = String(item.barcode ?? item.barcode_symbology ?? '').trim();
    const baseUomName = item.base_uom_name || item.base_uom_code || item.uom_name || '';
    const baseUomCode = item.base_uom_code || '';

    const rawVariants = Array.isArray(item.variants)
      ? item.variants
      : (Array.isArray(item.product_variants)
        ? item.product_variants
        : (Array.isArray(item.productVariants) ? item.productVariants : []));

    const variants = rawVariants.map((v: any) => {
      const vId = Number(v.id ?? v.variant_id ?? v.product_variant_id ?? v.productVariantId);
      const vName = v.variant_name || v.name || v.variantName || v.sku || `Variant #${vId}`;
      const vSku = v.variant_sku || v.sku || v.variantSku || '';
      const vPrice = v.price ?? v.selling_price ?? v.retail_price ?? v.cost_price;
      return {
        ...v,
        id: vId,
        product_variant_id: vId,
        variant_id: vId,
        name: vName,
        variant_name: vName,
        sku: vSku,
        variant_sku: vSku,
        price: vPrice,
      };
    });

    const prices = Array.isArray(item.prices)
      ? item.prices
      : (Array.isArray(item.product_prices) ? item.product_prices : []);

    return {
      ...item,
      id,
      name,
      sku,
      barcode,
      base_uom_name: baseUomName,
      base_uom_code: baseUomCode,
      variants,
      prices,
      category_name: item.category_name || item.category?.name || '',
      base_price: item.base_price ?? item.price ?? item.selling_price ?? item.retail_price ?? null,
    };
  }

  private mergeProductsIntoCatalog(newProducts: Product[]): void {
    const existingMap = new Map<number, Product>(this.products.map((p) => [p.id, p]));
    for (const prod of newProducts) {
      if (!prod.id) continue;
      const existing = existingMap.get(prod.id);
      if (existing) {
        const variants = (prod.variants && prod.variants.length > 0) ? prod.variants : existing.variants;
        const prices = (prod.prices && prod.prices.length > 0) ? prod.prices : existing.prices;
        Object.assign(existing, prod);
        if (variants && variants.length > 0) existing.variants = variants;
        if (prices && prices.length > 0) existing.prices = prices;
      } else {
        existingMap.set(prod.id, prod);
      }
    }
    this.products = [...existingMap.values()];
  }

  searchMasterCatalog(term: string): Observable<Product[]> {
    const orgId = this.organizationId || this.authService.getOrganizationId() || 1;
    const trimmed = (term || '').trim();
    if (!trimmed) {
      return of([]);
    }

    const params = new HttpParams()
      .set('organization_id', orgId.toString())
      .set('q', trimmed)
      .set('query', trimmed)
      .set('search', trimmed)
      .set('search_term', trimmed)
      .set('limit', '100')
      .set('offset', '0');

    return this.http.get<any>(`${this.baseUrl}/api/products/master-catalog/search`, { params }).pipe(
      map((res) => {
        let items: any[] = [];
        if (Array.isArray(res?.data?.data)) {
          items = res.data.data;
        } else if (Array.isArray(res?.data)) {
          items = res.data;
        } else if (Array.isArray(res)) {
          items = res;
        }

        const normalized = items
          .map((item: any) => this.normalizeProduct(item))
          .filter((item: Product) => !!item.id);

        this.mergeProductsIntoCatalog(normalized);
        return normalized;
      }),
      catchError((err) => {
        console.warn('Failed to search master catalog in promotions:', err);
        return of([]);
      }),
    );
  }

  private filterLocalProducts(searchText: string): Product[] {
    const value = searchText.toLowerCase().trim();
    if (!value) return [];

    const tokens = value.split(/\s+/).filter(Boolean);

    return this.products.filter((p) => {
      const name = String(p.name ?? '').toLowerCase();
      const sku = String(p.sku ?? '').toLowerCase();
      const barcode = String(p.barcode ?? '').toLowerCase();
      const category = String(p.category_name ?? '').toLowerCase();
      const variantTexts = Array.isArray(p.variants)
        ? p.variants.map((v: any) =>
            `${v.variant_name || v.name || ''} ${v.variant_sku || v.sku || ''} ${v.barcode || ''}`.toLowerCase(),
          )
        : [];

      return tokens.every((token) =>
        name.includes(token) ||
        sku.includes(token) ||
        barcode.includes(token) ||
        category.includes(token) ||
        variantTexts.some((vt) => vt.includes(token)),
      );
    });
  }

  private filterItems<T extends Record<string, any>>(
    items: T[],
    searchText: string,
    key: string,
  ): T[] {
    const value = searchText.toLowerCase().trim();
    if (!value) return [];

    return items.filter((item) =>
      String(item[key] ?? '').toLowerCase().includes(value),
    );
  }

  filterOptions(): void {
    if (this.appliesTo === 'category') {
      this.filteredOptions = this.filterItems(this.categories, this.searchText, 'category_name');
      return;
    }

    const term = this.searchText.trim();
    if (!term) {
      if (this.targetSearchDebounceTimer) clearTimeout(this.targetSearchDebounceTimer);
      this.filteredOptions = [];
      this.isLoadingTargetSearch = false;
      return;
    }

    this.filteredOptions = this.filterLocalProducts(term);

    if (this.targetSearchDebounceTimer) {
      clearTimeout(this.targetSearchDebounceTimer);
    }

    this.isLoadingTargetSearch = true;
    this.targetSearchDebounceTimer = setTimeout(() => {
      this.searchMasterCatalog(term).subscribe({
        next: (remoteResults) => {
          if (this.searchText.trim() !== term) return;
          const map = new Map<number, Product>();
          for (const item of this.filteredOptions) {
            map.set(item.id, item);
          }
          for (const item of remoteResults) {
            map.set(item.id, item);
          }
          this.filteredOptions = [...map.values()];
          this.isLoadingTargetSearch = false;
        },
        error: () => {
          this.isLoadingTargetSearch = false;
        },
      });
    }, 300);
  }

  filterBuyProducts(): void {
    this.activeBuyIndex = -1;
    const term = this.buySearchText.trim();
    if (!term) {
      if (this.buySearchDebounceTimer) clearTimeout(this.buySearchDebounceTimer);
      this.buyFilteredProducts = this.products.slice(0, 15);
      this.isLoadingBuySearch = false;
      return;
    }

    this.buyFilteredProducts = this.filterLocalProducts(term);

    if (this.buySearchDebounceTimer) {
      clearTimeout(this.buySearchDebounceTimer);
    }

    this.isLoadingBuySearch = true;
    this.buySearchDebounceTimer = setTimeout(() => {
      this.searchMasterCatalog(term).subscribe({
        next: (remoteResults) => {
          if (this.buySearchText.trim() !== term) return;
          const map = new Map<number, Product>();
          for (const item of this.buyFilteredProducts) {
            map.set(item.id, item);
          }
          for (const item of remoteResults) {
            map.set(item.id, item);
          }
          this.buyFilteredProducts = [...map.values()];
          this.isLoadingBuySearch = false;
        },
        error: () => {
          this.isLoadingBuySearch = false;
        },
      });
    }, 300);
  }

  filterGetProducts(): void {
    this.activeGetIndex = -1;
    const term = this.getSearchText.trim();
    if (!term) {
      if (this.getSearchDebounceTimer) clearTimeout(this.getSearchDebounceTimer);
      this.getFilteredProducts = this.products.slice(0, 15);
      this.isLoadingGetSearch = false;
      return;
    }

    this.getFilteredProducts = this.filterLocalProducts(term);

    if (this.getSearchDebounceTimer) {
      clearTimeout(this.getSearchDebounceTimer);
    }

    this.isLoadingGetSearch = true;
    this.getSearchDebounceTimer = setTimeout(() => {
      this.searchMasterCatalog(term).subscribe({
        next: (remoteResults) => {
          if (this.getSearchText.trim() !== term) return;
          const map = new Map<number, Product>();
          for (const item of this.getFilteredProducts) {
            map.set(item.id, item);
          }
          for (const item of remoteResults) {
            map.set(item.id, item);
          }
          this.getFilteredProducts = [...map.values()];
          this.isLoadingGetSearch = false;
        },
        error: () => {
          this.isLoadingGetSearch = false;
        },
      });
    }, 300);
  }

  updateBuyGetSearch(search: 'buy' | 'get', value: string): void {
    if (search === 'buy') {
      this.buySearchText = value;
      if (this.selectedBuyProduct && this.buySearchText !== this.selectedBuyProduct.name) {
        this.selectedBuyProduct = null;
        this.buyProductId = null;
      }
      this.filterBuyProducts();
      return;
    }

    this.getSearchText = value;
    if (this.selectedGetProduct && this.getSearchText !== this.selectedGetProduct.name) {
      this.selectedGetProduct = null;
      this.getProductId = null;
    }
    this.filterGetProducts();
  }

  onFocusBuySearch(): void {
    if (!this.buySearchText.trim()) {
      this.buyFilteredProducts = this.products.slice(0, 15);
    } else {
      this.filterBuyProducts();
    }
  }

  onFocusGetSearch(): void {
    if (!this.getSearchText.trim()) {
      this.getFilteredProducts = this.products.slice(0, 15);
    } else {
      this.filterGetProducts();
    }
  }

  onFocusBucketSearch(): void {
    if (!this.bucketSearchText.trim()) {
      this.bucketFilteredProducts = this.products.slice(0, 15);
    } else {
      this.filterBucketProducts();
    }
  }

  clearBuyProduct(): void {
    if (this.buySearchDebounceTimer) clearTimeout(this.buySearchDebounceTimer);
    this.selectedBuyProduct = null;
    this.buyProductId = null;
    this.buySearchText = '';
    this.buyFilteredProducts = [];
    this.activeBuyIndex = -1;
    this.isLoadingBuySearch = false;
  }

  clearGetProduct(): void {
    if (this.getSearchDebounceTimer) clearTimeout(this.getSearchDebounceTimer);
    this.selectedGetProduct = null;
    this.getProductId = null;
    this.getSearchText = '';
    this.getFilteredProducts = [];
    this.activeGetIndex = -1;
    this.isLoadingGetSearch = false;
  }

  clearBucketProduct(): void {
    if (this.bucketSearchDebounceTimer) clearTimeout(this.bucketSearchDebounceTimer);
    this.selectedBucketProduct = null;
    this.bucketSearchText = '';
    this.bucketFilteredProducts = [];
    this.selectedBucketVariantId = null;
    this.activeBucketIndex = -1;
    this.isLoadingBucketSearch = false;
  }

  onSearchKeydown(event: KeyboardEvent, type: 'buy' | 'get' | 'bucket'): void {
    let list: Product[] = [];
    let activeIdx = -1;

    if (type === 'buy') {
      list = this.buyFilteredProducts;
      activeIdx = this.activeBuyIndex;
    } else if (type === 'get') {
      list = this.getFilteredProducts;
      activeIdx = this.activeGetIndex;
    } else {
      list = this.bucketFilteredProducts;
      activeIdx = this.activeBucketIndex;
    }

    if (!list.length) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      activeIdx = (activeIdx + 1) % list.length;
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      activeIdx = activeIdx <= 0 ? list.length - 1 : activeIdx - 1;
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (activeIdx >= 0 && activeIdx < list.length) {
        const item = list[activeIdx];
        if (type === 'buy') this.selectBuyProduct(item);
        else if (type === 'get') this.selectGetProduct(item);
        else this.selectBucketProduct(item);
      }
      return;
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (type === 'buy') { this.buyFilteredProducts = []; this.activeBuyIndex = -1; }
      else if (type === 'get') { this.getFilteredProducts = []; this.activeGetIndex = -1; }
      else { this.bucketFilteredProducts = []; this.activeBucketIndex = -1; }
      return;
    }

    if (type === 'buy') this.activeBuyIndex = activeIdx;
    else if (type === 'get') this.activeGetIndex = activeIdx;
    else this.activeBucketIndex = activeIdx;
  }

  filterBucketProducts(): void {
    this.activeBucketIndex = -1;
    if (this.selectedBucketProduct && this.bucketSearchText !== this.selectedBucketProduct.name) {
      this.selectedBucketProduct = null;
      this.selectedBucketVariantId = null;
    }

    const term = this.bucketSearchText.trim();
    if (!term) {
      if (this.bucketSearchDebounceTimer) clearTimeout(this.bucketSearchDebounceTimer);
      this.bucketFilteredProducts = this.products.slice(0, 15);
      this.isLoadingBucketSearch = false;
      return;
    }

    this.bucketFilteredProducts = this.filterLocalProducts(term);

    if (this.bucketSearchDebounceTimer) {
      clearTimeout(this.bucketSearchDebounceTimer);
    }

    this.isLoadingBucketSearch = true;
    this.bucketSearchDebounceTimer = setTimeout(() => {
      this.searchMasterCatalog(term).subscribe({
        next: (remoteResults) => {
          if (this.bucketSearchText.trim() !== term) return;
          const map = new Map<number, Product>();
          for (const item of this.bucketFilteredProducts) {
            map.set(item.id, item);
          }
          for (const item of remoteResults) {
            map.set(item.id, item);
          }
          this.bucketFilteredProducts = [...map.values()];
          this.isLoadingBucketSearch = false;
        },
        error: () => {
          this.isLoadingBucketSearch = false;
        },
      });
    }, 300);
  }

  selectOption(item: any): void {
    if (this.appliesTo === 'product') {
      if (this.selectedProducts.some((product) => product.id === item.id)) {
        this.clearTargetSearch();
        return;
      }

      const product: Product = {
        ...item,
        uoms: [],
        selectedUomId: null,
        selectedVariantId: null,
      };

      this.extractProductUoms(product);
      this.selectedProducts.push(product);
    } else if (
      this.appliesTo === 'category' &&
      !this.selectedCategories.some(
        (category) => category.category_id === item.category_id,
      )
    ) {
      this.selectedCategories.push(item);
    }

    this.clearTargetSearch();
  }

  removeOption(item: any): void {
    if (this.appliesTo === 'product') {
      this.selectedProducts = this.selectedProducts.filter(
        (product) => product.id !== item.id,
      );
    } else {
      this.selectedCategories = this.selectedCategories.filter(
        (category) => category.category_id !== item.category_id,
      );
    }
  }

  private clearTargetSearch(): void {
    if (this.targetSearchDebounceTimer) {
      clearTimeout(this.targetSearchDebounceTimer);
    }
    this.filteredOptions = [];
    this.searchText = '';
    this.isLoadingTargetSearch = false;
  }

  selectBuyProduct(product: Product): void {
    if (this.buySearchDebounceTimer) {
      clearTimeout(this.buySearchDebounceTimer);
    }
    this.selectedBuyProduct = product;
    this.buyProductId = product.id;
    this.buySearchText = product.name;
    this.buyFilteredProducts = [];
    this.activeBuyIndex = -1;
    this.isLoadingBuySearch = false;
  }

  selectGetProduct(product: Product): void {
    if (this.getSearchDebounceTimer) {
      clearTimeout(this.getSearchDebounceTimer);
    }
    this.selectedGetProduct = product;
    this.getProductId = product.id;
    this.getSearchText = product.name;
    this.getFilteredProducts = [];
    this.activeGetIndex = -1;
    this.isLoadingGetSearch = false;
  }

  selectBucketProduct(product: Product): void {
    if (this.bucketSearchDebounceTimer) {
      clearTimeout(this.bucketSearchDebounceTimer);
    }
    this.selectedBucketProduct = product;
    this.bucketSearchText = product.name;
    this.bucketFilteredProducts = [];
    this.selectedBucketVariantId = null;
    this.activeBucketIndex = -1;
    this.isLoadingBucketSearch = false;
  }

  isProductInBucket(productId: number): boolean {
    return this.bucketItems.some((item) => Number(item.product_id) === Number(productId));
  }

  addBucketItem(): void {
    if (!this.selectedBucketProduct) {
      this.toasty.error(
        this.translate.instant('CREATE_PROMOTION.ERRORS.SELECT_BUCKET_PRODUCT'),
      );
      return;
    }

    const quantity = this.toNumber(this.bucketItemQuantity);

    if (quantity < 1) {
      this.toasty.error(
        this.translate.instant('CREATE_PROMOTION.ERRORS.ITEM_MIN_QUANTITY'),
      );
      return;
    }

    const product = this.selectedBucketProduct;
    const variantId = this.selectedBucketVariantId
      ? Number(this.selectedBucketVariantId)
      : null;

    const variant = variantId
      ? product.variants?.find(
          (item: any) =>
            Number(item.id ?? item.product_variant_id ?? item.variant_id) === variantId,
        )
      : null;

    const basePrice = this.computeProductBasePrice(product, variantId);

    this.bucketItems.push({
      product_id: product.id,
      product_name: product.name,
      base_uom_name: product.base_uom_name || product.base_uom_code || '',
      product_variant_id: variantId,
      variant_name: variant?.variant_name || variant?.name || '',
      quantity,
      variants: product.variants ? [...product.variants] : [],
      base_price: basePrice,
      product: product,
    });

    this.resetBucketEntry();
  }

  removeBucketItem(index: number): void {
    this.bucketItems.splice(index, 1);
  }

  onBucketItemVariantChange(item: BucketItem): void {
    const variantId = item.product_variant_id
      ? Number(item.product_variant_id)
      : null;
    item.product_variant_id = variantId;

    if (!variantId) {
      item.variant_name = '';
    } else {
      const variant = item.variants?.find(
        (value: any) =>
          Number(value.id ?? value.product_variant_id ?? value.variant_id) ===
          variantId,
      );
      item.variant_name = variant?.variant_name || variant?.name || '';
    }

    const product = item.product || this.products.find((p) => p.id === item.product_id);
    item.base_price = this.computeProductBasePrice(product, variantId);
  }

  computeProductBasePrice(product?: Product, variantId?: number | null): number {
    if (!product) return 0;
    const targetVariantId = variantId ? Number(variantId) : null;

    if (product.prices?.length) {
      const matchingPrices = product.prices.filter((price: any) => {
        if (price.is_active === false) return false;
        if (targetVariantId) {
          return Number(price.product_variant_id ?? price.variant_id) === targetVariantId;
        }
        return !price.product_variant_id && !price.variant_id;
      });

      const retailPrice = matchingPrices.find((price: any) =>
        String(price.price_list_code || '').toUpperCase().includes('RETAIL'),
      );
      const price = retailPrice ?? matchingPrices[0];
      const val = this.toNumber(price?.price);
      if (val > 0) return val;
    }

    if (targetVariantId && product.variants?.length) {
      const variant = product.variants.find(
        (v: any) => Number(v.id ?? v.product_variant_id ?? v.variant_id) === targetVariantId,
      );
      if (variant) {
        for (const value of [variant.price, variant.selling_price, variant.retail_price, variant.base_price]) {
          const price = this.toNumber(value);
          if (price > 0) return price;
        }
      }
    }

    return this.getBasePrice(product);
  }

  getBucketItemBasePrice(item: BucketItem): number {
    const product = item.product || this.products.find((p) => p.id === item.product_id);
    const price = this.computeProductBasePrice(product, item.product_variant_id);
    if (price > 0) return price;
    return item.base_price || 0;
  }

  get selectedBucketProductBasePrice(): number {
    if (!this.selectedBucketProduct) return 0;
    const variantId = this.selectedBucketVariantId
      ? Number(this.selectedBucketVariantId)
      : null;
    return this.computeProductBasePrice(this.selectedBucketProduct, variantId);
  }

  private resetBucketEntry(): void {
    if (this.bucketSearchDebounceTimer) {
      clearTimeout(this.bucketSearchDebounceTimer);
    }
    this.selectedBucketProduct = null;
    this.selectedBucketVariantId = null;
    this.bucketSearchText = '';
    this.bucketFilteredProducts = [];
    this.bucketItemQuantity = 1;
    this.isLoadingBucketSearch = false;
  }

  getBasePrice(product: Product): number {
    if (product.prices?.length) {
      const matchingPrices = product.prices.filter((price: any) => {
        if (price.is_active === false) return false;

        if (
          product.selectedUomId &&
          Number(price.uom_id) !== Number(product.selectedUomId)
        ) {
          return false;
        }

        if (product.selectedVariantId) {
          return Number(price.product_variant_id) === Number(product.selectedVariantId);
        }

        return !price.product_variant_id;
      });

      const retailPrice = matchingPrices.find((price: any) =>
        String(price.price_list_code || '').toUpperCase().includes('RETAIL'),
      );

      const price = retailPrice ?? matchingPrices[0];
      const value = this.toNumber(price?.price);

      if (value > 0) return value;
    }

    for (const value of [
      product.base_price,
      product.basePrice,
      product.price,
      product.selling_price,
      product.retail_price,
      product.effective_price,
    ]) {
      const price = this.toNumber(value);
      if (price > 0) return price;
    }

    return 0;
  }

  getPromoPrice(product: Product): string {
    const basePrice = this.getBasePrice(product);
    if (!basePrice) return '-';

    const discount = this.toNumber(this.discountValue);
    if (!discount) return basePrice.toFixed(2);

    if (this.selectedType === 'percentage_discount') {
      return Math.max(0, basePrice * (1 - discount / 100)).toFixed(2);
    }

    if (this.selectedType === 'fixed_discount') {
      return Math.max(0, basePrice - discount).toFixed(2);
    }

    return '-';
  }

  changeAppliesTo(): void {
    this.selectedProducts = [];
    this.selectedCategories = [];
    this.clearTargetSearch();
  }

  onSelectPromotionType(type: PromotionType): void {
    if (this.selectedType === type) return;

    this.selectedType = type;

    // Reset standard targeting products & categories
    this.selectedProducts = [];
    this.selectedCategories = [];
    this.clearTargetSearch();

    // Reset Buy X Get Y products & settings
    this.clearBuyProduct();
    this.clearGetProduct();
    this.minQuantity = 2;
    this.getQuantity = 1;
    this.discountOnY = 100;

    // Reset Bucket Combo items & settings
    this.bucketItems = [];
    this.clearBucketProduct();
    this.comboPrice = '';
    this.comboDiscountValue = '';
    this.bucketItemQuantity = 1;

    // Reset general discount value
    this.discountValue = '';
  }

  goBack(): void {
    this.location.back();
  }

  formatTime(timeStr: string): string {
    if (!timeStr) return '';
    const parts = timeStr.split(':');
    if (parts.length < 2) return timeStr;

    let hour = parseInt(parts[0], 10);
    const minute = parts[1];
    if (isNaN(hour)) return timeStr;

    const ampm = hour >= 12 ? 'PM' : 'AM';
    hour = hour % 12;
    hour = hour ? hour : 12;

    return `${hour}:${minute} ${ampm}`;
  }

  get happyHourDaysFormatted(): string {
    if (!this.happyHourDays || !this.happyHourDays.length) {
      return this.translate.instant('CREATE_PROMOTION.EVERY_DAY');
    }

    const shortDays = this.happyHourDays.map((d) => d.slice(0, 3));
    return shortDays.join(' · ');
  }

  get buyProductNamePreview(): string {
    if (this.buySearchText) return this.buySearchText;
    if (this.buyProductId) {
      const found = this.products.find((p) => p.id === this.buyProductId);
      if (found?.name) return found.name;
    }
    return this.translate.instant('CREATE_PROMOTION.SELECTED_ITEM');
  }

  get getProductNamePreview(): string {
    if (this.getSearchText) return this.getSearchText;
    if (this.getProductId) {
      const found = this.products.find((p) => p.id === this.getProductId);
      if (found?.name) return found.name;
    }
    return this.translate.instant('CREATE_PROMOTION.FREE_DISCOUNTED_ITEM');
  }

  get hasMinOrderAmount(): boolean {
    return this.toNumber(this.minOrderAmount) > 0;
  }

  get previewStoreSummary(): string {
    if (!this.selectedStoreIds || !this.selectedStoreIds.length) {
      return this.translate.instant('CREATE_PROMOTION.ALL_STORES');
    }
    if (
      this.availableStores?.length &&
      this.selectedStoreIds.length === this.availableStores.length
    ) {
      return this.translate.instant('CREATE_PROMOTION.ALL_STORES');
    }
    if (this.selectedStoreIds.length === 1 && this.availableStores?.length) {
      const store = this.availableStores.find(
        (s: any) => Number(s.id) === Number(this.selectedStoreIds[0]),
      );
      if (store?.name) return store.name;
    }
    return `${this.selectedStoreIds.length} ${this.translate.instant('CREATE_PROMOTION.STORES_SELECTED')}`;
  }
}
