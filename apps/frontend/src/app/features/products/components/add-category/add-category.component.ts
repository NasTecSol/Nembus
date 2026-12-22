import { CommonModule } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Component, OnInit } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";
import { environment } from "../../../../../environments/environment";
import { ProductService } from "../../../../core/services/product.service";
import { ERP_UI_KIT } from "../../../../shared/ui-kit";

interface CategoryApiItem {
  category_id?: number;
  category_name?: string;
  category_code?: string;
  parent_category_id?: number | null;
  parent_category_name?: string | null;
  [key: string]: unknown;
}

interface ParentOption {
  id: number;
  name: string;
}

interface PreviewChild {
  id: number;
  name: string;
}

interface PreviewParent {
  id: number;
  name: string;
  children: PreviewChild[];
}

@Component({
  selector: "app-add-category",
  imports: [CommonModule, FormsModule, TranslateModule, ...ERP_UI_KIT],
  templateUrl: "./add-category.component.html",
  styleUrl: "./add-category.component.scss",
})
export class AddCategoryComponent implements OnInit {
  private readonly apiUrl = environment.baseUrl;

  public isLoadingParents = false;
  public isSaving = false;
  public isEditMode = false;
  public categoryId: string | null = null;
  public errorMessage = "";
  public successMessage = "";

  public parentOptions: ParentOption[] = [];
  public previewParents: PreviewParent[] = [];
  public selectedParentId: number | null = null;

  public form = {
    name: "",
    code: "",
    description: "",
    defaultTax: null as number | null,
    isActive: true,
    storefrontDisplay: true,
  };

  public errors: Record<string, string> = {};

  public attributes: string[] = [];
  public newAttributeName = "";

  public addAttribute(): void {
    const attr = this.newAttributeName.trim();
    if (attr.length > 0 && !this.attributes.includes(attr)) {
      this.attributes.push(attr);
    }
    this.newAttributeName = "";
  }

  public removeAttribute(index: number): void {
    this.attributes.splice(index, 1);
  }

  submenuId = 44;
  submenuName = "Add Category";
  submenuCode = "add_category";

  constructor(
    private readonly productService: ProductService,
    private readonly http: HttpClient,
    private readonly router: Router,
    private readonly route: ActivatedRoute
  ) {}

  public ngOnInit(): void {
    this.categoryId = this.route.snapshot.paramMap.get("id");
    if (this.categoryId) {
      this.isEditMode = true;
      this.submenuName = "Edit Category";
      this.submenuCode = "edit_category";
    }
    this.loadParentCategories();
    if (this.isEditMode) {
      this.loadCategory();
    }
  }

  public get categoryLevel(): number {
    return this.selectedParentId ? 2 : 1;
  }

  public get previewName(): string {
    const trimmed = this.form.name.trim();
    return trimmed.length > 0 ? trimmed : "New Category";
  }

  public get selectedParentName(): string | null {
    const parent = this.parentOptions.find((option) => option.id === this.selectedParentId);
    return parent?.name ?? null;
  }

  public onNameBlur(): void {
    if (this.form.code.trim().length === 0) {
      this.form.code = this.slugToCode(this.form.name);
    }
  }

  public formatCode(): void {
    this.form.code = this.slugToCode(this.form.code);
  }

  public onCancel(): void {
    void this.router.navigate(["/products/categories/list"]);
  }

  public async loadParentCategories(): Promise<void> {
    this.isLoadingParents = true;
    try {
      const categories = (await this.productService.getCategories()) as CategoryApiItem[];
      this.parentOptions = this.buildParentOptions(categories);
      this.previewParents = this.buildPreviewTree(categories);
    } catch (error: unknown) {
      console.error("Failed to load categories:", error);
      this.parentOptions = [];
      this.previewParents = [];
    } finally {
      this.isLoadingParents = false;
    }
  }

  private loadCategory(): void {
    this.isSaving = true;
    this.http.get<any>(`${this.apiUrl}/api/product-categories/${this.categoryId}`).subscribe({
      next: (response) => {
        this.isSaving = false;
        const data = response.data || response;
        this.form.name = data.name || "";
        this.form.code = data.code || "";
        this.form.description = data.description || "";
        this.form.isActive = data.is_active !== undefined ? data.is_active : (data.isActive !== undefined ? data.isActive : true);

        // Parent category mapping
        this.selectedParentId = data.parent_category_id || data.parentCategoryId || null;

        // Metadata mapping
        const metadata = data.metadata || {};
        this.form.defaultTax = metadata.default_tax !== undefined ? metadata.default_tax : (metadata.defaultTax !== undefined ? metadata.defaultTax : null);
        this.form.storefrontDisplay = metadata.storefront_display !== undefined ? metadata.storefront_display : (metadata.storefrontDisplay !== undefined ? metadata.storefrontDisplay : true);
        this.attributes = metadata.variant_attributes || metadata.variantAttributes || [];
      },
      error: (error: unknown) => {
        console.error("Failed to load category:", error);
        this.errorMessage = "Unable to load category details. Please try again.";
        this.isSaving = false;
      }
    });
  }

  public saveCategory(): void {
    this.errorMessage = "";
    this.successMessage = "";
    this.errors = {};

    const name = this.form.name.trim();
    if (name.length === 0) {
      this.errors["name"] = "Category name is required.";
    }

    if (Object.keys(this.errors).length > 0) {
      return;
    }

    const code = this.form.code.trim().length > 0 ? this.form.code.trim() : this.slugToCode(name);
    const payload = {
      category_level: this.categoryLevel,
      code,
      description: this.form.description.trim(),
      is_active: this.form.isActive,
      metadata: {
        default_tax: this.form.defaultTax ?? null,
        storefront_display: this.form.storefrontDisplay,
        variant_attributes: this.attributes,
      },
      name,
      parent_category_id: this.selectedParentId ?? null,
    };

    this.isSaving = true;

    const request$ = this.isEditMode
      ? this.http.put(`${this.apiUrl}/api/product-categories/${this.categoryId}`, payload)
      : this.http.post(`${this.apiUrl}/api/product-categories`, payload);

    request$.subscribe({
      next: () => {
        this.isSaving = false;
        this.successMessage = this.isEditMode ? "Category updated successfully." : "Category created successfully.";
        void this.router.navigate(["/products/categories/list"]);
      },
      error: (error: unknown) => {
        console.error(this.isEditMode ? "Failed to update category:" : "Failed to save category:", error);
        this.isSaving = false;
        this.errorMessage = this.isEditMode ? "Unable to update category. Please try again." : "Unable to save category. Please try again.";
      },
    });
  }

  public trackByPreviewParent(_index: number, parent: PreviewParent): number {
    return parent.id;
  }

  public trackByPreviewChild(_index: number, child: PreviewChild): number {
    return child.id;
  }

  private buildParentOptions(categories: CategoryApiItem[]): ParentOption[] {
    const map = new Map<number, string>();

    categories.forEach((cat) => {
      const categoryId = this.parseNumber(cat.category_id);
      const parentId = this.parseNumber(cat.parent_category_id);

      // Exclude the category itself to avoid circular hierarchy
      if (this.isEditMode && categoryId !== null && String(categoryId) === String(this.categoryId)) {
        return;
      }

      if (parentId === null && categoryId !== null) {
        map.set(categoryId, this.getString(cat.category_name, `Category ${categoryId}`));
        return;
      }

      if (parentId !== null) {
        map.set(parentId, this.getString(cat.parent_category_name, `Category ${parentId}`));
      }
    });

    return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }

  private buildPreviewTree(categories: CategoryApiItem[]): PreviewParent[] {
    const map = new Map<number, PreviewParent>();

    categories.forEach((cat) => {
      const categoryId = this.parseNumber(cat.category_id);
      const parentId = this.parseNumber(cat.parent_category_id);
      const categoryName = this.getString(cat.category_name, "Unnamed");

      if (parentId === null && categoryId !== null) {
        if (!map.has(categoryId)) {
          map.set(categoryId, { id: categoryId, name: categoryName, children: [] });
        } else {
          const existing = map.get(categoryId);
          if (existing) {
            existing.name = categoryName;
          }
        }
        return;
      }

      if (parentId !== null) {
        const parentName = this.getString(cat.parent_category_name, `Category ${parentId}`);
        const parent = map.get(parentId) ?? { id: parentId, name: parentName, children: [] };
        if (categoryId !== null) {
          parent.children.push({ id: categoryId, name: categoryName });
        }
        map.set(parentId, parent);
      }
    });

    const parents = Array.from(map.values());
    parents.forEach((parent) => {
      parent.children.sort((a, b) => a.name.localeCompare(b.name));
    });
    parents.sort((a, b) => a.name.localeCompare(b.name));
    return parents;
  }

  private slugToCode(value: string): string {
    return (value || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  }

  private getString(value: unknown, fallback: string): string {
    if (typeof value !== "string") {
      return fallback;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  private parseNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === "") {
      return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
}
