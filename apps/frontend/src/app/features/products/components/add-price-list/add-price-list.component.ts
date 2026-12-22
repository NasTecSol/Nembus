import { CommonModule } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Component, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { ToastyService } from "../../../../core/services/toasty.service";
import { environment } from "../../../../../environments/environment";
import { ERP_UI_KIT } from "../../../../shared/ui-kit";

interface MetadataRow {
  key: string;
  value: string;
}

interface PriceListFormErrors {
  name?: string;
  code?: string;
  currency_code?: string;
  valid_from?: string;
}

@Component({
  selector: "app-add-price-list",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: "./add-price-list.component.html",
  styleUrl: "./add-price-list.component.scss",
})
export class AddPriceListComponent implements OnInit {
  public submenuId = 48;
  public submenuName = "Add Price List";
  public submenuCode = "add_price_list";

  private readonly baseUrl = environment.baseUrl;

  public isSaving = false;
  public isEditMode = false;
  public priceListId: string | null = null;
  public errors: PriceListFormErrors = {};

  public form = {
    name: "",
    code: "",
    price_list_type: "retail",
    currency_code: "SAR",
    valid_from: "",
    valid_to: "",
    is_default: false,
    is_active: true,
  };

  public metadataRows: MetadataRow[] = [{ key: "", value: "" }];

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
    private readonly route: ActivatedRoute,
    private readonly toasty: ToastyService
  ) {}

  public ngOnInit(): void {
    this.priceListId = this.route.snapshot.paramMap.get("id");
    if (this.priceListId) {
      this.isEditMode = true;
      this.submenuName = "Edit Price List";
      this.submenuCode = "edit_price_list";
      this.loadPriceList();
    }
  }

  private loadPriceList(): void {
    this.isSaving = true;
    this.http.get<any>(`${this.baseUrl}/api/price-lists/${this.priceListId}`).subscribe({
      next: (response) => {
        this.isSaving = false;
        const data = response.data || response;
        this.form.name = data.name || "";
        this.form.code = data.code || "";
        this.form.price_list_type = data.price_list_type || "retail";
        this.form.currency_code = data.currency_code || "SAR";
        this.form.valid_from = data.valid_from || "";
        this.form.valid_to = data.valid_to || "";
        this.form.is_default = Boolean(data.is_default);
        this.form.is_active = data.is_active !== undefined ? Boolean(data.is_active) : true;

        // Populate metadata
        const metadata = data.metadata || {};
        const customRows: MetadataRow[] = [];
        Object.keys(metadata).forEach((key) => {
          customRows.push({ key, value: String(metadata[key]) });
        });

        if (customRows.length > 0) {
          this.metadataRows = customRows;
        } else {
          this.metadataRows = [{ key: "", value: "" }];
        }
      },
      error: (error: unknown) => {
        console.error("Failed to load price list:", error);
        this.toasty.error("Failed to load price list details. Please try again.");
        this.isSaving = false;
        void this.router.navigate(["/products/price-lists/list"]);
      },
    });
  }

  public addMetadataRow(): void {
    this.metadataRows = [...this.metadataRows, { key: "", value: "" }];
  }

  public removeMetadataRow(index: number): void {
    this.metadataRows = this.metadataRows.filter((_, i) => i !== index);
  }

  public formatCode(): void {
    this.form.code = this.form.code.trim().toUpperCase();
  }

  public formatCurrency(): void {
    this.form.currency_code = this.form.currency_code.trim().toUpperCase();
  }

  public onCancel(): void {
    void this.router.navigate(["/products/price-lists/list"]);
  }

  public onSubmit(): void {
    if (this.isSaving) {
      return;
    }

    if (!this.validate()) {
      this.toasty.error("Please fill in all required fields correctly.");
      return;
    }

    this.isSaving = true;

    const payload: any = {
      name: this.form.name.trim(),
      price_list_type: this.form.price_list_type,
      currency_code: this.form.currency_code.trim().toUpperCase(),
      valid_from: this.form.valid_from,
      valid_to: this.form.valid_to ? this.form.valid_to : null,
      is_default: this.form.is_default,
      is_active: this.form.is_active,
      metadata: this.buildMetadata(),
    };

    if (!this.isEditMode) {
      payload.code = this.form.code.trim().toUpperCase();
    }

    const request$ = this.isEditMode
      ? this.http.put(`${this.baseUrl}/api/price-lists/${this.priceListId}`, payload)
      : this.http.post(`${this.baseUrl}/api/price-lists`, payload);

    request$.subscribe({
      next: () => {
        this.toasty.success(
          this.isEditMode ? "Price list updated successfully" : "Price list created successfully"
        );
        this.isSaving = false;
        void this.router.navigate(["/products/price-lists/list"]);
      },
      error: (error: unknown) => {
        console.error(
          this.isEditMode ? "Failed to update price list:" : "Failed to create price list:",
          error
        );
        this.toasty.error(
          this.isEditMode
            ? "Failed to update price list. Please try again."
            : "Failed to create price list. Please try again."
        );
        this.isSaving = false;
      },
    });
  }

  private validate(): boolean {
    this.errors = {};

    if (!this.form.name.trim()) {
      this.errors.name = "Price list name is required";
    }

    if (!this.isEditMode && !this.form.code.trim()) {
      this.errors.code = "Price list code is required";
    }

    if (!this.form.currency_code.trim()) {
      this.errors.currency_code = "Currency code is required";
    }

    if (!this.form.valid_from) {
      this.errors.valid_from = "Valid-from date is required";
    }

    return Object.keys(this.errors).length === 0;
  }

  private buildMetadata(): Record<string, string> {
    const metadata: Record<string, string> = {};
    this.metadataRows.forEach((row) => {
      const key = row.key.trim();
      const value = row.value.trim();
      if (!key) {
        return;
      }
      metadata[key] = value;
    });
    return metadata;
  }
}
