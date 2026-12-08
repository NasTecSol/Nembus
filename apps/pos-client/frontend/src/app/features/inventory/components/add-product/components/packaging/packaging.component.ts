import { Component, OnDestroy, OnInit } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { forkJoin, Subscription } from "rxjs";
import { AddProductService } from "../../../../../../core/services/add-product.service";
import { ToastyService } from "../../../../../../core/services/toasty.service";

interface VariantAttribute {
  name: string;
  inputValue: string;
}

interface VariantRow {
  key: string;
  attributes: Record<string, string>;
  variantName: string;
  sku: string;
  active: boolean;
}

@Component({
  selector: "app-packaging",
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./packaging.component.html",
  styleUrl: "./packaging.component.scss",
})
export class PackagingComponent implements OnInit, OnDestroy {
  newAttributeName = "";
  attributes: VariantAttribute[] = [];
  variantRows: VariantRow[] = [];

  private attributeSub?: Subscription;

  constructor(
    public addProductService: AddProductService,
    private toasty: ToastyService
  ) { }

  ngOnInit(): void {
    this.attributeSub = this.addProductService
      .getVariantAttributes$()
      .subscribe(attributes => this.setupAttributes(attributes));
  }

  ngOnDestroy(): void {
    this.attributeSub?.unsubscribe();
  }

  get productName(): string {
    return (this.addProductService.getPayload()?.name || "Product").trim();
  }

  setupAttributes(attributeNames: string[]): void {
    const existingMap = new Map(
      this.attributes.map(attribute => [attribute.name, attribute])
    );

    this.attributes = (attributeNames || []).map(name => {
      const existing = existingMap.get(name);
      return {
        name,
        inputValue: existing?.inputValue || "",
      };
    });

    if (this.attributes.length === 0) {
      this.variantRows = [];
    } else {
      this.pruneVariantRows();
      this.updateVariantNames();
    }

    this.syncVariantsToService();
  }

  addAttribute(): void {
    const names = this.newAttributeName
      .split(",")
      .map(name => name.trim())
      .filter(Boolean);

    if (names.length === 0) {
      return;
    }

    const existingNames = new Set(
      this.attributes.map(attribute => attribute.name.toLowerCase())
    );

    const nextAttributes = [...this.attributes];
    names.forEach(name => {
      const lowerName = name.toLowerCase();
      if (existingNames.has(lowerName)) {
        return;
      }

      nextAttributes.push({
        name,
        inputValue: "",
      });
      existingNames.add(lowerName);
    });

    this.attributes = nextAttributes;
    this.newAttributeName = "";
    this.syncAttributeNamesToService();
  }

  addAttributeByEnter(event: KeyboardEvent): void {
    if (event.key !== "Enter") {
      return;
    }

    event.preventDefault();
    this.addAttribute();
  }

  removeAttribute(index: number): void {
    this.attributes.splice(index, 1);
    this.syncAttributeNamesToService();
    this.pruneVariantRows();
    this.updateVariantNames();
    this.syncVariantsToService();
  }

  addValueByEnter(event: KeyboardEvent): void {
    if (event.key !== "Enter") {
      return;
    }

    event.preventDefault();
    if (this.canAddVariant()) {
      this.addVariantRow();
    }
  }

  canAddVariant(): boolean {
    if (this.attributes.length === 0) {
      return false;
    }

    return this.attributes.every(
      attribute => attribute.inputValue.trim().length > 0
    );
  }

  onVariantRowChange(): void {
    this.syncVariantsToService();
  }

  onSubmit(): void {
    this.syncVariantsToService();
    this.saveProductVariants();
  }

  trackByAttribute(_: number, attribute: VariantAttribute): string {
    return attribute.name;
  }

  trackByVariant(_: number, variant: VariantRow): string {
    return variant.key;
  }

  addVariantRow(): void {
    if (this.attributes.length === 0) {
      this.toasty.error("Please add at least one attribute.");
      return;
    }

    const attributes = this.buildAttributesFromInputs();
    if (!attributes) {
      this.toasty.error("Please enter a value for each attribute.");
      return;
    }

    const order = this.attributes.map(attribute => attribute.name);
    const key = this.getVariantKey(attributes, order);
    const exists = this.variantRows.some(row => row.key === key);
    if (exists) {
      this.toasty.error("This variant already exists.");
      return;
    }

    const baseSku = (this.addProductService.getPayload()?.sku || "VAR")
      .toString()
      .trim();
    const generatedSku = this.buildSku(baseSku, attributes, this.variantRows.length);

    this.variantRows = [
      ...this.variantRows,
      {
        key,
        attributes,
        variantName: this.buildVariantName(attributes, order),
        sku: generatedSku,
        active: true,
      },
    ];

    this.attributes.forEach(attribute => {
      attribute.inputValue = "";
    });

    this.syncVariantsToService();
  }

  private buildVariantName(
    attributes: Record<string, string>,
    order: string[]
  ): string {
    const parts = order
      .map(name => attributes[name])
      .filter(value => value && value.trim().length > 0);
    if (parts.length === 0) {
      return this.productName;
    }

    return `${this.productName} - ${parts.join(" / ")}`;
  }

  private buildAttributesFromInputs(): Record<string, string> | null {
    const attributes: Record<string, string> = {};

    for (const attribute of this.attributes) {
      const value = attribute.inputValue.trim();
      if (!value) {
        return null;
      }
      attributes[attribute.name] = value;
    }

    return attributes;
  }

  private getVariantKey(
    attributes: Record<string, string>,
    order: string[]
  ): string {
    return order.map(name => `${name}:${attributes[name]}`).join("|");
  }

  private pruneVariantRows(): void {
    const allowed = new Set(this.attributes.map(attribute => attribute.name));

    this.variantRows = this.variantRows.map(row => {
      const nextAttributes: Record<string, string> = {};
      Object.keys(row.attributes || {}).forEach(key => {
        if (allowed.has(key)) {
          nextAttributes[key] = row.attributes[key];
        }
      });

      return {
        ...row,
        attributes: nextAttributes,
      };
    });
  }

  private updateVariantNames(): void {
    const order = this.attributes.map(attribute => attribute.name);
    this.variantRows = this.variantRows.map(row => ({
      ...row,
      variantName: this.buildVariantName(row.attributes || {}, order),
    }));
  }

  private buildSku(
    baseSku: string,
    combination: Record<string, string>,
    index: number
  ): string {
    const suffix = Object.values(combination)
      .map(value =>
        value
          .replace(/[^a-zA-Z0-9]/g, "")
          .toUpperCase()
          .slice(0, 4)
      )
      .filter(Boolean)
      .join("-");

    if (!suffix) {
      return `${baseSku}-${index + 1}`;
    }

    return `${baseSku}-${suffix}`;
  }

  private syncVariantsToService(): void {
    this.addProductService.setProductVariants(
      this.variantRows.map(variant => ({
        variant_name: variant.variantName,
        variant_sku: variant.sku,
        is_active: variant.active,
        variant_attributes: variant.attributes,
      }))
    );
  }

  private syncAttributeNamesToService(): void {
    this.addProductService.setVariantAttributes(
      this.attributes.map(attribute => attribute.name)
    );
  }

  private saveProductVariants(): void {
    const productId = Number(this.addProductService.getCreatedProduct()?.id || 0);
    const variants = this.addProductService.getProductVariants() || [];

    if (!productId) {
      this.toasty.error("Please create the product first from Tax Info tab");
      return;
    }

    if (variants.length === 0) {
      this.toasty.error("Please add at least one variant before saving");
      return;
    }

    const requests = variants.map((variant: any) => {
      const payload = {
        is_active: variant.is_active ?? true,
        metadata: variant.metadata || {},
        product_id: productId,
        variant_attributes: variant.variant_attributes || {},
        variant_name: variant.variant_name || "",
        variant_sku: variant.variant_sku || "",
      };

      return this.addProductService.postProductVariant(payload);
    });

    forkJoin(requests).subscribe({
      next: (res) => {
        console.log("Product variants created successfully:", res);
        const createdVariants = (res || []).map((item: any) => item?.data ?? item);
        this.addProductService.setCreatedProductVariants(createdVariants);
        this.toasty.success("Product variants saved successfully");
      },
      error: (err) => {
        console.error("Failed to create product variants:", err);
        this.toasty.error("Failed to save product variants");
      },
    });
  }
}
