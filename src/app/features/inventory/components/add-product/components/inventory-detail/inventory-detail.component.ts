import { CommonModule } from "@angular/common";
import { Component, EventEmitter, OnInit, Output } from "@angular/core";
import { TranslateModule } from "@ngx-translate/core";
import { environment } from "../../../../../../../environments/environment";
import { HttpClient } from "@angular/common/http";
import { FormsModule } from "@angular/forms";
import { AddProductService } from "../../../../../../core/services/add-product.service";
import { ToastyService } from "../../../../../../core/services/toasty.service";

@Component({
  selector: "add-inventory-detail",
  imports: [TranslateModule, CommonModule, FormsModule],
  templateUrl: "./inventory-detail.component.html",
})
export class InventoryDetailComponent implements OnInit {
  @Output() stepComplete = new EventEmitter<void>();
  apiUrl = environment.baseUrl;
  stores: { id: number; name: string }[] = [];
  storageLocations: { id: number; name: string }[] = [];
  isSubmitting = false;
  errorMessage = "";
  successMessage = "";
  inventoryPayload: {
    max_stock_level: string;
    metadata: { [key: string]: any };
    product_id: number;
    product_variant_id: null;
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
    max_stock_level: "",
    metadata: {},
    product_id: 0,
    product_variant_id: null,   
    quantity_allocated: "",
    quantity_available: "",
    quantity_in_transit: "",
    quantity_on_hand: "",
    quantity_on_order: "",
    reorder_level: "",
    reorder_quantity: "",
    storage_location_id: null,
    store_id: null,
  };

  constructor(
    private http: HttpClient,
    public addProductService: AddProductService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    this.fetchStores();
    const product = this.addProductService.getCreatedProduct();
    if (product) {
      this.inventoryPayload.product_id = product.id ?? product.product_id ?? 0;
    }
  }

  fetchStores(): void {
    this.http.get<any>(`${this.apiUrl}/api/stores`).subscribe({
      next: (res) => {
        this.stores = res.data.map((store: any) => ({
          id: store.id,
          name: store.name,
        }));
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
        },
        error: (err) => {
          console.error("Failed to fetch storage locations:", err);
        },
      });
  }

  onSubmit(): void {
    this.errorMessage = "";
    this.successMessage = "";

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

    this.isSubmitting = true;
    const payload = {
      ...this.inventoryPayload,
      store_id: Number(this.inventoryPayload.store_id),
      storage_location_id: Number(this.inventoryPayload.storage_location_id),
      product_id: Number(this.inventoryPayload.product_id),
      product_variant_id: null,
      max_stock_level: String(this.inventoryPayload.max_stock_level),
      quantity_allocated: String(this.inventoryPayload.quantity_allocated),
      quantity_available: String(this.inventoryPayload.quantity_available),
      quantity_in_transit: String(this.inventoryPayload.quantity_in_transit),
      quantity_on_hand: String(this.inventoryPayload.quantity_on_hand),
      quantity_on_order: String(this.inventoryPayload.quantity_on_order),
      reorder_level: String(this.inventoryPayload.reorder_level),
      reorder_quantity: String(this.inventoryPayload.reorder_quantity),
    };

    this.addProductService.postInventory(payload).subscribe({
      next: (res) => {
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
}