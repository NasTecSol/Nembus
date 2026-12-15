import { Component, EventEmitter, OnDestroy, OnInit, Output } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { forkJoin, Subscription } from "rxjs";
import { AddProductService } from "../../../../../../core/services/add-product.service";
import { ToastyService } from "../../../../../../core/services/toasty.service";

interface VariantAttribute {
  name: string;
  inputValue: string;
  values: string[];
}

interface VariantRow {
  id?: number;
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
  @Output() stepComplete = new EventEmitter<void>();
  readonly attributePresets = ["Size", "Color", "Flavor", "Weight"];
  newAttributeName = "";
  showCustomAttributeInput = false;
  attributes: VariantAttribute[] = [];
  variantRows: VariantRow[] = [];
  isSaving = false;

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
        values: existing?.values ? [...existing.values] : [],
      };
    });

    if (this.attributes.length === 0) {
      this.variantRows = [];
    } else {
      this.regenerateVariants();
    }

    this.syncVariantsToService();
  }

  hasAttribute(name: string): boolean {
    const lower = name.trim().toLowerCase();
    return this.attributes.some(attr => attr.name.toLowerCase() === lower);
  }

  addPresetAttribute(name: string): void {
    if (this.hasAttribute(name)) {
      return;
    }
    this.attributes = [
      ...this.attributes,
      { name, inputValue: "", values: [] },
    ];
    this.syncAttributeNamesToService();
  }

  openCustomAttribute(): void {
    this.showCustomAttributeInput = true;
  }

  closeCustomAttribute(): void {
    this.showCustomAttributeInput = false;
    this.newAttributeName = "";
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
        values: [],
      });
      existingNames.add(lowerName);
    });

    this.attributes = nextAttributes;
    this.newAttributeName = "";
    this.showCustomAttributeInput = false;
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
    this.regenerateVariants();
  }

  onValueKeydown(attribute: VariantAttribute, event: KeyboardEvent): void {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      this.commitAttributeValues(attribute);
      return;
    }

    if (event.key === "Backspace" && !attribute.inputValue && attribute.values.length > 0) {
      attribute.values = attribute.values.slice(0, -1);
      this.regenerateVariants();
    }
  }

  onValueBlur(attribute: VariantAttribute): void {
    if (attribute.inputValue.trim()) {
      this.commitAttributeValues(attribute);
    }
  }

  commitAttributeValues(attribute: VariantAttribute): void {
    const parsed = this.parseValues(attribute.inputValue);
    attribute.inputValue = "";
    if (parsed.length === 0) {
      return;
    }

    const existingLower = new Set(attribute.values.map(v => v.toLowerCase()));
    const added = parsed.filter(v => !existingLower.has(v.toLowerCase()));
    if (added.length === 0) {
      return;
    }

    attribute.values = [...attribute.values, ...added];
    this.regenerateVariants();
  }

  removeAttributeValue(attribute: VariantAttribute, valueIndex: number): void {
    attribute.values = attribute.values.filter((_, i) => i !== valueIndex);
    this.regenerateVariants();
  }

  private regenerateVariants(): void {
    const activeAttributes = this.attributes.filter(attr => attr.values.length > 0);
    if (activeAttributes.length === 0) {
      this.variantRows = [];
      this.syncVariantsToService();
      return;
    }

    let combinations: Array<Record<string, string>> = [{}];
    for (const attribute of activeAttributes) {
      const next: Array<Record<string, string>> = [];
      for (const combination of combinations) {
        for (const value of attribute.values) {
          next.push({ ...combination, [attribute.name]: value });
        }
      }
      combinations = next;
      if (combinations.length > 400) {
        this.toasty.error("This would create more than 400 combinations. Reduce the values first.");
        this.variantRows = [];
        this.syncVariantsToService();
        return;
      }
    }

    const order = activeAttributes.map(attribute => attribute.name);
    const baseSku = (this.addProductService.getPayload()?.sku || "VAR")
      .toString()
      .trim();

    const existingByKey = new Map(
      this.variantRows.map(row => [row.key.toLowerCase(), row])
    );
    const usedSkus = new Set<string>();
    const nextRows: VariantRow[] = [];

    combinations.forEach((attributes, index) => {
      const key = this.getVariantKey(attributes, order);
      const existing = existingByKey.get(key.toLowerCase());
      if (existing) {
        usedSkus.add((existing.sku || "").toLowerCase());
        nextRows.push({
          ...existing,
          attributes,
          variantName: this.buildVariantName(attributes, order),
        });
        return;
      }

      let generatedSku = this.buildSku(baseSku, attributes, index);
      let skuSuffix = 2;
      while (usedSkus.has(generatedSku.toLowerCase())) {
        generatedSku = `${this.buildSku(baseSku, attributes, index)}-${skuSuffix++}`;
      }
      usedSkus.add(generatedSku.toLowerCase());

      nextRows.push({
        key,
        attributes,
        variantName: this.buildVariantName(attributes, order),
        sku: generatedSku,
        active: true,
      });
    });

    this.variantRows = nextRows;
    this.syncVariantsToService();
  }

  onVariantRowChange(): void {
    this.syncVariantsToService();
  }

  onSubmit(): void {
    this.syncVariantsToService();
    if (this.variantRows.length === 0) {
      this.toasty.error("Please generate at least one variant.");
      return;
    }
    this.saveProductVariants();
  }

  trackByAttribute(_: number, attribute: VariantAttribute): string {
    return attribute.name;
  }

  trackByVariant(_: number, variant: VariantRow): string {
    return variant.key;
  }

  removeVariantRow(index: number): void {
    if (index < 0 || index >= this.variantRows.length) {
      return;
    }
    this.variantRows = this.variantRows.filter((_, i) => i !== index);
    this.syncVariantsToService();
  }

  addVariantRow(): void {
    if (this.attributes.length === 0) {
      this.toasty.error("Please add at least one attribute.");
      return;
    }

    const combinations = this.buildCombinations();
    if (combinations.length === 0) {
      this.toasty.error("Please enter a value for each attribute.");
      return;
    }

    if (combinations.length > 400) {
      this.toasty.error("Too many combinations (maximum 400). Please reduce the values first.");
      return;
    }

    const order = this.attributes.map(attribute => attribute.name);
    const baseSku = (this.addProductService.getPayload()?.sku || "VAR")
      .toString()
      .trim();

    const existingKeys = new Set(
      this.variantRows.map(row => row.key.toLowerCase())
    );
    const existingSkus = new Set(
      this.variantRows.map(row => (row.sku || "").toLowerCase())
    );

    const newRows: VariantRow[] = [];
    let skippedCount = 0;

    combinations.forEach(attributes => {
      const key = this.getVariantKey(attributes, order);
      if (existingKeys.has(key.toLowerCase())) {
        skippedCount++;
        return;
      }
      existingKeys.add(key.toLowerCase());

      let generatedSku = this.buildSku(baseSku, attributes, this.variantRows.length + newRows.length);
      let skuSuffix = 2;
      while (existingSkus.has(generatedSku.toLowerCase())) {
        generatedSku = `${this.buildSku(baseSku, attributes, this.variantRows.length + newRows.length)}-${skuSuffix++}`;
      }
      existingSkus.add(generatedSku.toLowerCase());

      newRows.push({
        key,
        attributes,
        variantName: this.buildVariantName(attributes, order),
        sku: generatedSku,
        active: true,
      });
    });

    if (newRows.length === 0) {
      this.toasty.error("This variant already exists.");
      return;
    }

    this.variantRows = [...this.variantRows, ...newRows];

    this.attributes.forEach(attribute => {
      attribute.inputValue = "";
    });

    this.syncVariantsToService();

    if (newRows.length > 1) {
      this.toasty.success(`${newRows.length} variants added.`);
    }
    if (skippedCount > 0) {
      this.toasty.warning(`${skippedCount} variant(s) already existed and were skipped.`);
    }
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

  private parseValues(input: string): string[] {
    const seen = new Set<string>();
    const values: string[] = [];

    (input || "")
      .split(/[,،\n]/)
      .map(value => value.trim())
      .filter(Boolean)
      .forEach(value => {
        const lowerValue = value.toLowerCase();
        if (!seen.has(lowerValue)) {
          seen.add(lowerValue);
          values.push(value);
        }
      });

    return values;
  }

  private buildCombinations(): Array<Record<string, string>> {
    let combinations: Array<Record<string, string>> = [{}];

    for (const attribute of this.attributes) {
      const values = this.parseValues(attribute.inputValue);
      if (values.length === 0) {
        return [];
      }

      const next: Array<Record<string, string>> = [];
      for (const combination of combinations) {
        for (const value of values) {
          next.push({ ...combination, [attribute.name]: value });
        }
      }
      combinations = next;
    }

    return combinations;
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
        id: variant.id,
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
    if (this.isSaving) {
      return;
    }

    const productId = Number(this.addProductService.getCreatedProduct()?.id || 0);
    const variants = (this.addProductService.getProductVariants() || [])
      .filter((variant: any) => !variant.id);

    if (!productId) {
      this.toasty.error("Please create the product first in Basics.");
      return;
    }

    if (variants.length === 0) {
      this.toasty.success("Product variants are already created.");
      this.stepComplete.emit();
      return;
    }

    this.isSaving = true;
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
        this.isSaving = false;
        const createdVariants = (res || []).map((item: any) => item?.data ?? item);
        this.addProductService.setCreatedProductVariants(createdVariants);
        this.addProductService.setProductVariants(
          variants.map((variant: any, index: number) => ({
            ...variant,
            id: createdVariants[index]?.id,
          }))
        );
        this.toasty.success("Product variants saved successfully");
        this.stepComplete.emit();
      },
      error: (err) => {
        this.isSaving = false;
        console.error("Failed to create product variants:", err);
        this.toasty.error("Failed to save product variants");
      },
    });
  }
}
