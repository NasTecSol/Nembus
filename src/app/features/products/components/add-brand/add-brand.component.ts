import { CommonModule } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Component } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { ToastyService } from "../../../../core/services/toasty.service";
import { environment } from "../../../../../environments/environment";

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
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './add-brand.component.html',
  styleUrl: './add-brand.component.scss'
})
export class AddBrandComponent {
  submenuId = 46;
  submenuName = 'Add Brand';
  submenuCode = 'add_brand';

  private readonly baseUrl = environment.baseUrl;

  public isSaving = false;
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
    private readonly toasty: ToastyService
  ) {}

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

    this.http.post(`${this.baseUrl}/api/brands`, payload).subscribe({
      next: () => {
        this.toasty.success("Brand created successfully");
        this.isSaving = false;
        void this.router.navigate(["/products/brands/list"]);
      },
      error: (error: unknown) => {
        console.error("Failed to create brand:", error);
        this.toasty.error("Failed to create brand. Please try again.");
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
