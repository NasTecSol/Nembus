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

interface BrandFormErrors {
  name?: string;
  code?: string;
}

@Component({
  selector: 'app-add-brand',
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: './add-brand.component.html',
  styleUrl: './add-brand.component.scss'
})
export class AddBrandComponent implements OnInit {
  submenuId = 46;
  submenuName = 'Add Brand';
  submenuCode = 'add_brand';

  private readonly baseUrl = environment.baseUrl;

  public isSaving = false;
  public isEditMode = false;
  public brandId: string | null = null;
  public errors: BrandFormErrors = {};

  public form = {
    name: "",
    code: "",
    websiteUrl: "",
    description: "",
    isActive: true,
  };

  public metadataRows: MetadataRow[] = [
    { key: "", value: "" },
  ];

  public logoPreviewUrl: string | null = null;
  public logoFileName = "";

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
    private readonly route: ActivatedRoute,
    private readonly toasty: ToastyService
  ) {}

  public ngOnInit(): void {
    this.brandId = this.route.snapshot.paramMap.get("id");
    if (this.brandId) {
      this.isEditMode = true;
      this.submenuName = "Edit Brand";
      this.submenuCode = "edit_brand";
      this.loadBrand();
    }
  }

  private loadBrand(): void {
    this.isSaving = true;
    this.http.get<any>(`${this.baseUrl}/api/brands/${this.brandId}`).subscribe({
      next: (response) => {
        this.isSaving = false;
        const data = response.data || response;
        this.form.name = data.name || "";
        this.form.code = data.code || "";
        this.form.isActive = data.is_active !== undefined ? data.is_active : (data.isActive !== undefined ? data.isActive : true);

        // Populate metadata
        const metadata = data.metadata || {};
        this.form.websiteUrl = metadata.website_url || metadata.websiteUrl || "";
        this.form.description = metadata.description || "";

        // Populate logo details if available
        if (data.logo_url) {
          this.logoPreviewUrl = data.logo_url;
        } else if (metadata.logo_url) {
          this.logoPreviewUrl = metadata.logo_url;
        }
        if (metadata.logo_file_name) {
          this.logoFileName = metadata.logo_file_name;
        }

        // Custom metadata mapping
        const customRows: MetadataRow[] = [];
        Object.keys(metadata).forEach((key) => {
          if (key !== "website_url" && key !== "description" && key !== "websiteUrl" && key !== "logo_url" && key !== "logo_file_name") {
            customRows.push({ key, value: String(metadata[key]) });
          }
        });

        if (customRows.length > 0) {
          this.metadataRows = customRows;
        } else {
          this.metadataRows = [{ key: "", value: "" }];
        }
      },
      error: (error: unknown) => {
        console.error("Failed to load brand:", error);
        this.toasty.error("Failed to load brand details. Please try again.");
        this.isSaving = false;
      }
    });
  }

  public addMetadataRow(): void {
    this.metadataRows = [...this.metadataRows, { key: "", value: "" }];
  }

  public removeMetadataRow(index: number): void {
    this.metadataRows = this.metadataRows.filter((_row, i) => i !== index);
  }

  public formatCode(): void {
    this.form.code = this.form.code.trim().toUpperCase();
  }

  public onLogoSelected(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) {
      return;
    }

    this.logoFileName = file.name;
    const reader = new FileReader();
    reader.onload = () => {
      this.logoPreviewUrl = typeof reader.result === "string" ? reader.result : null;
    };
    reader.readAsDataURL(file);
  }

  public onCancel(): void {
    void this.router.navigate(["/products/brands/list"]);
  }

  public onSubmit(): void {
    if (this.isSaving) {
      return;
    }

    if (!this.validate()) {
      this.toasty.error("Please fill in all required fields.");
      return;
    }

    this.isSaving = true;

    const payload = {
      code: this.form.code.trim().toUpperCase(),
      is_active: this.form.isActive,
      metadata: this.buildMetadata(),
      name: this.form.name.trim(),
    };

    const request$ = this.isEditMode
      ? this.http.put(`${this.baseUrl}/api/brands/${this.brandId}`, payload)
      : this.http.post(`${this.baseUrl}/api/brands`, payload);

    request$.subscribe({
      next: () => {
        this.toasty.success(this.isEditMode ? "Brand updated successfully" : "Brand created successfully");
        this.isSaving = false;
        void this.router.navigate(["/products/brands/list"]);
      },
      error: (error: unknown) => {
        console.error(this.isEditMode ? "Failed to update brand:" : "Failed to create brand:", error);
        this.toasty.error(this.isEditMode ? "Failed to update brand. Please try again." : "Failed to create brand. Please try again.");
        this.isSaving = false;
      },
    });
  }

  private validate(): boolean {
    this.errors = {};

    if (!this.form.name.trim()) {
      this.errors.name = "Brand name is required";
    }

    if (!this.form.code.trim()) {
      this.errors.code = "Brand code is required";
    }

    return Object.keys(this.errors).length === 0;
  }

  private buildMetadata(): Record<string, string> {
    const metadata: Record<string, string> = {};

    const website = this.form.websiteUrl.trim();
    if (website) {
      metadata["website_url"] = website;
    }

    const description = this.form.description.trim();
    if (description) {
      metadata["description"] = description;
    }

    if (this.logoPreviewUrl) {
      metadata["logo_url"] = this.logoPreviewUrl;
    }
    if (this.logoFileName) {
      metadata["logo_file_name"] = this.logoFileName;
    }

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
