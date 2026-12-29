import { CommonModule } from "@angular/common";
import { Component, EventEmitter, Input, OnDestroy, OnInit, Output } from "@angular/core";
import { TranslateModule } from "@ngx-translate/core";
import { environment } from "../../../../../../../environments/environment";
import { HttpClient } from "@angular/common/http";
import { FormsModule } from "@angular/forms";
import { AddProductService } from "../../../../../../core/services/add-product.service";
import { ToastyService } from "../../../../../../core/services/toasty.service";
import { forkJoin, Subscription, tap } from "rxjs";

interface VariantStockRow {
  stockId?: number;
  variantId: number;
  variantName: string;
  sku: string;
  onHand: string;
  reorderLevel: string;
  reorderQuantity: string;
  maxStockLevel: string;
}

interface StockAdjustmentRow {
  stockId: number | null;
  variantId: number | null;
  variantName: string;
  sku: string;
  storeId: number;
  storageLocationId: number | null;
  quantityOnHand: string;
  quantityAvailable: string;
  quantityAllocated: string;
  countedOnHand: string | number;
  reorderLevel: string | number;
  reorderQuantity: string | number;
  maxStockLevel: string | number;
  originalReorderLevel: string;
  originalReorderQuantity: string;
  originalMaxStockLevel: string;
  isAdjusting: boolean;
  isSavingSettings: boolean;
  errorMessage: string;
}

interface ProductVariantOption {
  id: number;
  variant_name: string;
  variant_sku: string;
  is_active: boolean;
  variant_attributes: Record<string, string>;
  image_url: string;
}

@Component({
  selector: "add-inventory-detail",
  imports: [TranslateModule, CommonModule, FormsModule],
  templateUrl: "./inventory-detail.component.html",
})
export class InventoryDetailComponent implements OnInit, OnDestroy {
  @Output() stepComplete = new EventEmitter<void>();
  @Output() backStep = new EventEmitter<void>();
  @Input() isEditMode = false;
  @Input() previousStepLabel = "Variants";
  apiUrl = environment.baseUrl;
  stores: { id: number; name: string }[] = [];
  storageLocations: { id: number; name: string }[] = [];
  isSubmitting = false;
  errorMessage = "";
  successMessage = "";
  hasVariants = false;
  defaultVariantImage = "assets/images/products/image-1.png";
  productVariants: ProductVariantOption[] = [];
  variantStockRows: VariantStockRow[] = [];
  stockAdjustmentRows: StockAdjustmentRow[] = [];
  selectedEditVariantId: number | null = null;
  selectedVariantCards: ProductVariantOption[] = [];
  private readonly locationNames = new Map<number, string>();
  private inventoryStockId: number | null = null;
  private originalInventorySignature: string | null = null;
  private originalSharedInventorySignature: string | null = null;
  private originalVariantStockSignatures = new Map<number, string>();
  private variantsSub?: Subscription;
  inventoryPayload: {
    max_stock_level: string;
    metadata: { [key: string]: any };
    product_id: number;
    product_variant_id: number | null;
    quantity_allocated: string;
    quantity_available: string;
    quantity_in_transit: string;
    quantity_on_hand: string;
    quantity_on_order: string;
    reorder_level: string;
    reorder_quantity: string;
    storage_location_id: number | null;
    store_id: number | null;
  } = {
      max_stock_level: "0",
      metadata: {},
      product_id: 0,
      product_variant_id: null,
      quantity_allocated: "0",
      quantity_available: "0",
      quantity_in_transit: "0",
      quantity_on_hand: "0",
      quantity_on_order: "0",
      reorder_level: "0",
      reorder_quantity: "0",
      storage_location_id: null,
      store_id: null,
    };

  constructor(
    private http: HttpClient,
    public addProductService: AddProductService,
    private toasty: ToastyService
  ) { }

  ngOnInit(): void {
    this.fetchStores();
    const product = this.addProductService.getCreatedProduct();
    this.hasVariants = !!this.addProductService.getPayload()?.has_variants;
    this.loadCreatedVariants();

    this.variantsSub = this.addProductService
      .getCreatedProductVariants$()
      .subscribe(() => this.loadCreatedVariants());

    if (product) {
      this.inventoryPayload.product_id = product.id ?? product.product_id ?? 0;
      this.loadExistingInventory(product.inventory);
    }
  }

  ngOnDestroy(): void {
    this.variantsSub?.unsubscribe();
  }

  fetchStores(): void {
    this.http.get<any>(`${this.apiUrl}/api/stores`).subscribe({
      next: (res) => {
        this.stores = res.data.map((store: any) => ({
          id: store.id,
          name: store.name,
        }));
        if (!this.inventoryPayload.store_id && this.stores.length === 1) {
          this.inventoryPayload.store_id = this.stores[0].id;
          this.onStoreChange(this.stores[0].id);
        }
      },
      error: (err) => {
        console.error("Failed to fetch stores:", err);
      },
    });
  }

  onStoreChange(storeId: number | null): void {
    this.storageLocations = [];
    this.inventoryPayload.storage_location_id = null;

    if (!storeId) return;

    this.http
      .get<any>(`${this.apiUrl}/api/stores/${storeId}/storage-locations`)
      .subscribe({
        next: (res) => {
          this.storageLocations = res.data.map((loc: any) => ({
            id: loc.id,
            name: loc.name,
          }));
          if (!this.inventoryPayload.storage_location_id && this.storageLocations.length === 1) {
            this.inventoryPayload.storage_location_id = this.storageLocations[0].id;
          }
        },
        error: (err) => {
          console.error("Failed to fetch storage locations:", err);
        },
      });
  }

  onOnHandChange(value: string | number): void {
    const onHand = Number(value || 0);
    const allocated = Number(this.inventoryPayload.quantity_allocated || 0);
    this.inventoryPayload.quantity_available = String(Math.max(0, onHand - allocated));
  }

  onVariantSelectionChange(variantId: number | null): void {
    this.addVariantCardById(variantId);
  }

  onVariantImageError(event: Event): void {
    const element = event.target as HTMLImageElement;
    if (element.src.includes(this.defaultVariantImage)) {
      return;
    }

    element.src = this.defaultVariantImage;
  }

  trackByVariantCard(_: number, variant: ProductVariantOption): number {
    return variant.id;
  }

  get hasInventoryChanges(): boolean {
    if (!this.isEditMode) return true;
    if (!this.hasVariants) {
      return !this.inventoryStockId ||
        this.originalInventorySignature === null ||
        this.getSingleInventorySignature() !== this.originalInventorySignature;
    }

    return this.hasSharedInventoryChanges() ||
      this.variantStockRows.some(row =>
        !row.stockId ||
        this.getVariantStockSignature(row) !== this.originalVariantStockSignatures.get(row.variantId)
      );
  }

  onSubmit(): void {
    this.errorMessage = "";
    this.successMessage = "";

    if (this.isEditMode && this.stockAdjustmentRows.length > 0) {
      this.errorMessage = "Use the row actions to save inventory changes.";
      return;
    }

    if (!this.inventoryPayload.store_id) {
      this.errorMessage = "Please select a store.";
      return;
    }

    if (!this.inventoryPayload.storage_location_id) {
      this.errorMessage = "Please select a storage location.";
      return;
    }

    if (!this.inventoryPayload.product_id) {
      this.errorMessage = "Product not found. Please complete the previous step.";
      return;
    }

    if (this.isEditMode && !this.hasInventoryChanges) {
      this.toasty.success("No inventory changes");
      return;
    }

    if (this.hasVariants) {
      if (this.variantStockRows.length === 0) {
        this.errorMessage = "Please save product variants first.";
        return;
      }

      this.isSubmitting = true;
      const allocated = Number(this.inventoryPayload.quantity_allocated || 0);
      const sharedFieldsChanged = this.hasSharedInventoryChanges();
      const rowsToSave = this.variantStockRows.filter(row =>
        !row.stockId ||
        sharedFieldsChanged ||
        this.getVariantStockSignature(row) !== this.originalVariantStockSignatures.get(row.variantId)
      );
      const requests = rowsToSave.map(row => {
        const onHand = Number(row.onHand || 0);
        const available = Math.max(0, onHand - allocated);
        const payload = {
          ...this.inventoryPayload,
          store_id: Number(this.inventoryPayload.store_id),
          storage_location_id: Number(this.inventoryPayload.storage_location_id),
          product_id: Number(this.inventoryPayload.product_id),
          product_variant_id: row.variantId,
          max_stock_level: String(row.maxStockLevel || this.inventoryPayload.max_stock_level || "0"),
          quantity_allocated: String(this.inventoryPayload.quantity_allocated || "0"),
          quantity_available: String(available),
          quantity_in_transit: String(this.inventoryPayload.quantity_in_transit || "0"),
          quantity_on_hand: String(row.onHand || "0"),
          quantity_on_order: String(this.inventoryPayload.quantity_on_order || "0"),
          reorder_level: String(row.reorderLevel || this.inventoryPayload.reorder_level || "0"),
          reorder_quantity: String(row.reorderQuantity || this.inventoryPayload.reorder_quantity || "0"),
        };
        const request = row.stockId
          ? this.addProductService.updateInventoryStock(row.stockId, payload)
          : this.addProductService.postInventory(payload);
        return request.pipe(tap((response: any) => {
          if (!row.stockId) {
            row.stockId = Number(response?.data?.stock_id ?? response?.data?.id ?? response?.stock_id ?? response?.id) || undefined;
          }
          this.originalVariantStockSignatures.set(row.variantId, this.getVariantStockSignature(row));
        }));
      });

      forkJoin(requests).subscribe({
        next: () => {
          this.originalSharedInventorySignature = this.getSharedInventorySignature();
          this.isSubmitting = false;
          this.successMessage = "Inventory details saved successfully.";
          this.toasty.success("Inventory details saved successfully.");
          this.stepComplete.emit();
        },
        error: (err) => {
          console.error("Failed to post variant inventory:", err);
          this.errorMessage = "Failed to save inventory. Please try again.";
          this.toasty.error("Failed to save inventory. Please try again.");
          this.isSubmitting = false;
        },
      });
      return;
    }

    this.isSubmitting = true;
    const payload = {
      ...this.inventoryPayload,
      store_id: Number(this.inventoryPayload.store_id),
      storage_location_id: Number(this.inventoryPayload.storage_location_id),
      product_id: Number(this.inventoryPayload.product_id),
      product_variant_id: this.hasVariants
        ? Number(this.inventoryPayload.product_variant_id)
        : null,
      max_stock_level: String(this.inventoryPayload.max_stock_level || "0"),
      quantity_allocated: String(this.inventoryPayload.quantity_allocated || "0"),
      quantity_available: String(this.inventoryPayload.quantity_available || "0"),
      quantity_in_transit: String(this.inventoryPayload.quantity_in_transit || "0"),
      quantity_on_hand: String(this.inventoryPayload.quantity_on_hand || "0"),
      quantity_on_order: String(this.inventoryPayload.quantity_on_order || "0"),
      reorder_level: String(this.inventoryPayload.reorder_level || "0"),
      reorder_quantity: String(this.inventoryPayload.reorder_quantity || "0"),
    };

    const saveRequest = this.inventoryStockId
      ? this.addProductService.updateInventoryStock(this.inventoryStockId, payload)
      : this.addProductService.postInventory(payload);
    saveRequest.subscribe({
      next: (res: any) => {
        if (!this.inventoryStockId) {
          this.inventoryStockId = Number(res?.data?.stock_id ?? res?.data?.id ?? res?.stock_id ?? res?.id) || null;
        }
        this.originalInventorySignature = this.getSingleInventorySignature();
        console.log("Inventory posted successfully:", res);
        this.successMessage = "Inventory details saved successfully.";
        this.stepComplete.emit();
        this.toasty.success('Inventory details saved successfully.');
        this.isSubmitting = false;
      },
      error: (err) => {
        console.error("Failed to post inventory:", err);
        this.errorMessage = "Failed to save inventory. Please try again.";
        this.toasty.error('Failed to save inventory. Please try again.');
        this.isSubmitting = false;
      },
    });
  }

  skip(): void {
    this.stepComplete.emit();
  }

  adjustmentDelta(row: StockAdjustmentRow): string {
    const current = this.parseStockQuantity(row.quantityOnHand, true);
    const counted = this.parseStockQuantity(row.countedOnHand);
    if (current === null || counted === null) return "—";
    const delta = this.roundStockQuantity(counted - current);
    return delta > 0
      ? `+${this.formatStockQuantity(delta)}`
      : this.formatStockQuantity(delta);
  }

  availableAfterCount(row: StockAdjustmentRow): string {
    const counted = this.parseStockQuantity(row.countedOnHand);
    const allocated = this.parseStockQuantity(row.quantityAllocated);
    if (counted === null || allocated === null || counted < allocated) return "—";
    return this.formatStockQuantity(this.roundStockQuantity(counted - allocated));
  }

  hasStockSettingsChanges(row: StockAdjustmentRow): boolean {
    return (
      this.quantityHasChanged(row.reorderLevel, row.originalReorderLevel) ||
      this.quantityHasChanged(
        row.reorderQuantity,
        row.originalReorderQuantity,
      ) ||
      this.quantityHasChanged(row.maxStockLevel, row.originalMaxStockLevel)
    );
  }

  applyStockAdjustment(row: StockAdjustmentRow): void {
    row.errorMessage = "";
    if (row.isAdjusting) return;
    if (!row.stockId) {
      row.errorMessage = "This stock row cannot be adjusted because it has no ID.";
      return;
    }

    const currentOnHand = this.parseStockQuantity(row.quantityOnHand, true);
    const currentAvailable = this.parseStockQuantity(
      row.quantityAvailable,
      true,
    );
    const allocated = this.parseStockQuantity(row.quantityAllocated);
    const counted = this.parseStockQuantity(row.countedOnHand);
    if (
      currentOnHand === null ||
      currentAvailable === null ||
      allocated === null ||
      counted === null
    ) {
      row.errorMessage = "Enter valid quantities with no more than 3 decimal places.";
      return;
    }
    if (counted < allocated) {
      row.errorMessage = "Counted on-hand cannot be less than allocated stock.";
      return;
    }

    const newAvailable = this.roundStockQuantity(counted - allocated);
    const onHandDelta = this.roundStockQuantity(counted - currentOnHand);
    const availableDelta = this.roundStockQuantity(
      newAvailable - currentAvailable,
    );
    if (onHandDelta === 0) {
      row.countedOnHand = this.formatStockQuantity(currentOnHand);
      return;
    }

    row.isAdjusting = true;
    this.addProductService
      .adjustInventoryStock(row.stockId, {
        quantity_on_hand_delta: this.formatStockQuantity(onHandDelta),
        quantity_available_delta: this.formatStockQuantity(availableDelta),
      })
      .subscribe({
        next: (response: any) => {
          const updated = response?.data ?? response;
          row.quantityOnHand = this.responseQuantity(
            updated?.quantity_on_hand,
            counted,
          );
          row.quantityAvailable = this.responseQuantity(
            updated?.quantity_available,
            newAvailable,
          );
          row.quantityAllocated = this.responseQuantity(
            updated?.quantity_allocated,
            allocated,
          );
          row.countedOnHand = row.quantityOnHand;
          row.isAdjusting = false;
          this.toasty.success("Stock adjustment applied.");
        },
        error: (error) => {
          row.isAdjusting = false;
          row.errorMessage =
            error?.error?.message || "Failed to adjust stock. Please try again.";
          this.toasty.error(row.errorMessage);
        },
      });
  }

  saveStockSettings(row: StockAdjustmentRow): void {
    row.errorMessage = "";
    if (!row.stockId || row.isSavingSettings) return;

    const reorderLevel = this.parseStockQuantity(row.reorderLevel);
    const reorderQuantity = this.parseStockQuantity(row.reorderQuantity);
    const maxStockLevel = this.parseStockQuantity(row.maxStockLevel);
    if (
      reorderLevel === null ||
      reorderQuantity === null ||
      maxStockLevel === null
    ) {
      row.errorMessage = "Enter valid stock settings with no more than 3 decimal places.";
      return;
    }
    if (!this.hasStockSettingsChanges(row)) return;

    row.isSavingSettings = true;
    this.addProductService
      .updateInventoryStock(row.stockId, {
        reorder_level: this.formatStockQuantity(reorderLevel),
        reorder_quantity: this.formatStockQuantity(reorderQuantity),
        max_stock_level: this.formatStockQuantity(maxStockLevel),
      })
      .subscribe({
        next: () => {
          row.originalReorderLevel = row.reorderLevel =
            this.formatStockQuantity(reorderLevel);
          row.originalReorderQuantity = row.reorderQuantity =
            this.formatStockQuantity(reorderQuantity);
          row.originalMaxStockLevel = row.maxStockLevel =
            this.formatStockQuantity(maxStockLevel);
          row.isSavingSettings = false;
          this.toasty.success("Stock settings saved.");
        },
        error: (error) => {
          row.isSavingSettings = false;
          row.errorMessage =
            error?.error?.message || "Failed to save stock settings.";
          this.toasty.error(row.errorMessage);
        },
      });
  }

  get totalAvailableAfter(): string {
    if (this.isEditMode && this.stockAdjustmentRows.length > 0) {
      const total = this.stockAdjustmentRows.reduce(
        (sum, row) => sum + (Number(this.availableAfterCount(row)) || 0),
        0
      );
      return this.formatStockQuantity(total);
    }
    if (this.hasVariants && this.variantStockRows.length > 0) {
      const total = this.variantStockRows.reduce(
        (sum, row) => sum + (Number(row.onHand) || 0),
        0
      );
      return this.formatStockQuantity(total);
    }
    return String(this.inventoryPayload.quantity_on_hand || "0");
  }

  get hasAnyEditAdjustmentOrSettings(): boolean {
    return this.stockAdjustmentRows.some(
      row =>
        !!row.stockId &&
        (this.adjustmentDelta(row) !== "0" || this.hasStockSettingsChanges(row))
    );
  }

  get visibleStockAdjustmentRows(): StockAdjustmentRow[] {
    if (!this.hasVariants) return this.stockAdjustmentRows;
    if (this.selectedEditVariantId === null) return [];
    return this.stockAdjustmentRows.filter(
      row => row.variantId === this.selectedEditVariantId
    );
  }

  get isSavingAnyAdjustment(): boolean {
    return this.stockAdjustmentRows.some(row => row.isAdjusting || row.isSavingSettings);
  }

  saveAllAdjustments(): void {
    this.stockAdjustmentRows.forEach(row => {
      if (!row.stockId) return;
      if (this.adjustmentDelta(row) !== "0") {
        this.applyStockAdjustment(row);
      }
      if (this.hasStockSettingsChanges(row)) {
        this.saveStockSettings(row);
      }
    });
  }

  storeName(storeId: number): string {
    return this.stores.find((store) => store.id === storeId)?.name ??
      `Store ${storeId}`;
  }

  locationName(locationId: number | null): string {
    if (locationId === null) return "No location";
    return this.locationNames.get(locationId) ?? `Location ${locationId}`;
  }

  private parseStockQuantity(
    value: string | number,
    allowNegative = false,
  ): number | null {
    const raw = String(value).trim();
    const pattern = allowNegative
      ? /^-?\d+(?:\.\d{1,3})?$/
      : /^\d+(?:\.\d{1,3})?$/;
    if (!pattern.test(raw)) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }

  private quantityHasChanged(
    current: string | number,
    original: string,
  ): boolean {
    const currentQuantity = this.parseStockQuantity(current);
    const originalQuantity = this.parseStockQuantity(original);
    return (
      currentQuantity === null ||
      originalQuantity === null ||
      currentQuantity !== originalQuantity
    );
  }

  private roundStockQuantity(value: number): number {
    return Math.round((value + Number.EPSILON) * 1000) / 1000;
  }

  private formatStockQuantity(value: number): string {
    const rounded = this.roundStockQuantity(value);
    return String(Object.is(rounded, -0) ? 0 : rounded);
  }

  private responseQuantity(value: unknown, fallback: number): string {
    const parsed = Number(value);
    return this.formatStockQuantity(
      Number.isFinite(parsed) ? parsed : fallback,
    );
  }

  private loadStockLocationNames(rows: any[]): void {
    const storeIds = Array.from(
      new Set(rows.map((row) => Number(row.store_id)).filter((id) => id > 0)),
    );
    for (const storeId of storeIds) {
      this.http
        .get<any>(`${this.apiUrl}/api/stores/${storeId}/storage-locations`)
        .subscribe({
          next: (response) => {
            for (const location of response?.data ?? []) {
              const locationId = Number(location.id);
              if (locationId > 0) {
                this.locationNames.set(locationId, location.name);
              }
            }
          },
          error: (error) => {
            console.error(
              `Failed to load storage locations for store ${storeId}:`,
              error,
            );
          },
        });
    }
  }

  private loadCreatedVariants(): void {
    const variants = this.addProductService.getCreatedProductVariants() || [];
    this.productVariants = variants
      .map((variant: any) => ({
        id: Number(variant?.id || 0),
        variant_name: variant?.variant_name || "",
        variant_sku: variant?.variant_sku || "",
        is_active: variant?.is_active ?? true,
        variant_attributes: this.normalizeVariantAttributes(
          variant?.variant_attributes || variant?.metadata?.variant_attributes
        ),
        image_url: this.resolveVariantImage(variant),
      }))
      .filter(variant => variant.id > 0 && !!variant.variant_name);

    if (!this.hasVariants) {
      this.inventoryPayload.product_variant_id = null;
      this.selectedEditVariantId = null;
      this.variantStockRows = [];
      return;
    }

    const existingRows = new Map(
      this.variantStockRows.map(row => [row.variantId, row])
    );
    this.variantStockRows = this.productVariants.map(variant => {
      const existing = existingRows.get(variant.id);
      return {
        stockId: existing?.stockId,
        variantId: variant.id,
        variantName: variant.variant_name,
        sku: variant.variant_sku,
        onHand: existing?.onHand ?? "0",
        reorderLevel: existing?.reorderLevel ?? "0",
        reorderQuantity: existing?.reorderQuantity ?? "0",
        maxStockLevel: existing?.maxStockLevel ?? "0",
      };
    });

    const selectedVariantId = Number(this.inventoryPayload.product_variant_id || 0);
    const stillExists = this.productVariants.some(v => v.id === selectedVariantId);
    if (!stillExists) {
      this.inventoryPayload.product_variant_id = null;
    }

    this.ensureSelectedEditVariant();
    this.syncSelectedVariantCards();

    if (stillExists) {
      this.addVariantCardById(selectedVariantId);
    }
  }

  private loadExistingInventory(inventory: any): void {
    const rows = Array.isArray(inventory) ? inventory : [];
    if (!rows.length) {
      return;
    }

    this.stockAdjustmentRows = rows.map((row: any) => {
      const variantId =
        row.product_variant_id == null ? null : Number(row.product_variant_id);
      const variant = this.productVariants.find(
        (item) => item.id === variantId,
      );
      const reorderLevel = String(row.reorder_level ?? 0);
      const reorderQuantity = String(row.reorder_quantity ?? 0);
      const maxStockLevel = String(row.max_stock_level ?? 0);
      return {
        stockId: Number(row.stock_id ?? row.id) || null,
        variantId,
        variantName: variant?.variant_name ?? "Product",
        sku: variant?.variant_sku ?? "",
        storeId: Number(row.store_id) || 0,
        storageLocationId:
          row.storage_location_id == null
            ? null
            : Number(row.storage_location_id),
        quantityOnHand: String(row.quantity_on_hand ?? 0),
        quantityAvailable: String(row.quantity_available ?? 0),
        quantityAllocated: String(row.quantity_allocated ?? 0),
        countedOnHand: String(row.quantity_on_hand ?? 0),
        reorderLevel,
        reorderQuantity,
        maxStockLevel,
        originalReorderLevel: reorderLevel,
        originalReorderQuantity: reorderQuantity,
        originalMaxStockLevel: maxStockLevel,
        isAdjusting: false,
        isSavingSettings: false,
        errorMessage: "",
      };
    });
    const firstStockVariantId = this.stockAdjustmentRows.find(
      row => row.variantId !== null
    )?.variantId;
    if (firstStockVariantId !== undefined) {
      this.selectedEditVariantId = firstStockVariantId;
    }
    this.ensureSelectedEditVariant();
    if (this.isEditMode) {
      this.loadStockLocationNames(rows);
    }

    const first = rows[0];
    this.inventoryStockId = Number(first.stock_id ?? first.id) || null;
    this.inventoryPayload = {
      ...this.inventoryPayload,
      store_id: Number(first.store_id) || null,
      storage_location_id: Number(first.storage_location_id) || null,
      product_variant_id: first.product_variant_id == null ? null : Number(first.product_variant_id),
      quantity_on_hand: String(first.quantity_on_hand ?? 0),
      quantity_available: String(first.quantity_available ?? 0),
      quantity_allocated: String(first.quantity_allocated ?? 0),
      quantity_on_order: String(first.quantity_on_order ?? 0),
      quantity_in_transit: String(first.quantity_in_transit ?? 0),
      reorder_level: String(first.reorder_level ?? 0),
      reorder_quantity: String(first.reorder_quantity ?? 0),
      max_stock_level: String(first.max_stock_level ?? 0),
    };

    const byVariant = new Map(rows.map((row: any) => [Number(row.product_variant_id), row]));
    this.variantStockRows = this.productVariants.map(variant => {
      const row = byVariant.get(variant.id);
      return {
        stockId: Number(row?.stock_id ?? row?.id) || undefined,
        variantId: variant.id,
        variantName: variant.variant_name,
        sku: variant.variant_sku,
        onHand: String(row?.quantity_on_hand ?? 0),
        reorderLevel: String(row?.reorder_level ?? 0),
        reorderQuantity: String(row?.reorder_quantity ?? 0),
        maxStockLevel: String(row?.max_stock_level ?? 0),
      };
    });
    this.originalInventorySignature = this.getSingleInventorySignature();
    this.originalSharedInventorySignature = this.getSharedInventorySignature();
    this.originalVariantStockSignatures.clear();
    this.variantStockRows.forEach(row => {
      if (row.stockId) {
        this.originalVariantStockSignatures.set(row.variantId, this.getVariantStockSignature(row));
      }
    });

    if (
      (!this.isEditMode || !this.stockAdjustmentRows.length) &&
      this.inventoryPayload.store_id
    ) {
      this.loadExistingStorageLocations(this.inventoryPayload.store_id, this.inventoryPayload.storage_location_id);
    }
  }

  private ensureSelectedEditVariant(): void {
    if (!this.hasVariants) {
      this.selectedEditVariantId = null;
      return;
    }

    const selectedExists = this.productVariants.some(
      variant => variant.id === this.selectedEditVariantId
    );
    if (selectedExists) return;

    const firstStockVariant = this.stockAdjustmentRows.find(
      row => row.variantId !== null &&
        this.productVariants.some(variant => variant.id === row.variantId)
    )?.variantId;
    this.selectedEditVariantId = firstStockVariant ??
      this.productVariants[0]?.id ??
      null;
  }

  private hasSharedInventoryChanges(): boolean {
    return this.originalSharedInventorySignature === null ||
      this.getSharedInventorySignature() !== this.originalSharedInventorySignature;
  }

  private getSingleInventorySignature(): string {
    return this.inventorySignature([
      this.inventoryPayload.store_id,
      this.inventoryPayload.storage_location_id,
      this.inventoryPayload.quantity_on_hand,
      this.inventoryPayload.quantity_available,
      this.inventoryPayload.quantity_allocated,
      this.inventoryPayload.quantity_on_order,
      this.inventoryPayload.quantity_in_transit,
      this.inventoryPayload.reorder_level,
      this.inventoryPayload.reorder_quantity,
      this.inventoryPayload.max_stock_level,
    ]);
  }

  private getSharedInventorySignature(): string {
    return this.inventorySignature([
      this.inventoryPayload.store_id,
      this.inventoryPayload.storage_location_id,
      this.inventoryPayload.quantity_allocated,
      this.inventoryPayload.quantity_on_order,
      this.inventoryPayload.quantity_in_transit,
      this.inventoryPayload.reorder_quantity,
      this.inventoryPayload.max_stock_level,
    ]);
  }

  private getVariantStockSignature(row: VariantStockRow): string {
    return this.inventorySignature([row.onHand, row.reorderLevel]);
  }

  private inventorySignature(values: unknown[]): string {
    return JSON.stringify(values.map(value => {
      if (value === null || value === undefined || value === "") return "";
      const numericValue = Number(value);
      return Number.isNaN(numericValue) ? String(value) : String(numericValue);
    }));
  }

  private loadExistingStorageLocations(storeId: number, locationId: number | null): void {
    this.http.get<any>(`${this.apiUrl}/api/stores/${storeId}/storage-locations`).subscribe({
      next: res => {
        this.storageLocations = (res?.data || []).map((loc: any) => ({ id: loc.id, name: loc.name }));
        this.inventoryPayload.storage_location_id = locationId;
      },
      error: err => console.error("Failed to fetch storage locations:", err),
    });
  }

  private addVariantCardById(variantId: number | null): void {
    const id = Number(variantId || 0);
    if (!id) {
      return;
    }

    const selected = this.productVariants.find(variant => variant.id === id);
    if (!selected) {
      return;
    }

    const exists = this.selectedVariantCards.some(variant => variant.id === id);
    if (exists) {
      return;
    }

    this.selectedVariantCards = [...this.selectedVariantCards, selected];
  }

  private syncSelectedVariantCards(): void {
    if (this.selectedVariantCards.length === 0) {
      return;
    }

    const variantMap = new Map(this.productVariants.map(variant => [variant.id, variant]));
    this.selectedVariantCards = this.selectedVariantCards.map(card => {
      return variantMap.get(card.id) || card;
    });
  }

  private resolveVariantImage(variant: any): string {
    const metadata = this.parseMetadata(variant?.metadata);
    const product = this.addProductService.getCreatedProduct() || {};
    const productMetadata = this.parseMetadata(product?.metadata);

    const candidates = [
      variant?.image_url,
      variant?.image,
      variant?.thumbnail_url,
      variant?.thumbnail,
      variant?.photo_url,
      metadata?.["image_url"],
      metadata?.["image"],
      metadata?.["thumbnail_url"],
      metadata?.["thumbnail"],
      product?.image_url,
      product?.image,
      productMetadata?.["image_url"],
      productMetadata?.["image"],
    ];

    const firstValid = candidates.find(
      candidate => typeof candidate === "string" && candidate.trim().length > 0
    );

    return firstValid || this.defaultVariantImage;
  }

  private parseMetadata(metadata: any): Record<string, any> {
    if (!metadata) {
      return {};
    }

    if (typeof metadata === "object") {
      return metadata;
    }

    if (typeof metadata === "string") {
      try {
        return JSON.parse(metadata);
      } catch {
        return {};
      }
    }

    return {};
  }

  private normalizeVariantAttributes(
    variantAttributes: any
  ): Record<string, string> {
    if (!variantAttributes) {
      return {};
    }

    if (typeof variantAttributes === "string") {
      try {
        const parsed = JSON.parse(variantAttributes);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return Object.entries(parsed).reduce((acc, [key, value]) => {
            acc[String(key)] = String(value ?? "");
            return acc;
          }, {} as Record<string, string>);
        }
      } catch {
        return {};
      }
      return {};
    }

    if (typeof variantAttributes === "object" && !Array.isArray(variantAttributes)) {
      return Object.entries(variantAttributes).reduce((acc, [key, value]) => {
        acc[String(key)] = String(value ?? "");
        return acc;
      }, {} as Record<string, string>);
    }

    return {};
  }
}
