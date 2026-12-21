import { Component, EventEmitter, Input, OnDestroy, OnInit, Output } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { forkJoin, Observable, of, Subscription, switchMap } from "rxjs";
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
  metadata?: Record<string, unknown>;
}

@Component({
  selector: "app-packaging",
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./packaging.component.html",
  styleUrl: "./packaging.component.scss",
})
export class PackagingComponent implements OnInit, OnDestroy {
  @Output() stepComplete = new EventEmitter<void>();
  @Output() backStep = new EventEmitter<void>();
  @Input() isEditMode = false;
  readonly attributePresets = ["Size", "Color", "Flavor", "Weight"];
  newAttributeName = "";
  showCustomAttributeInput = false;
  attributes: VariantAttribute[] = [];
  variantRows: VariantRow[] = [];
  isSaving = false;
  variantSkuErrors: { [index: number]: boolean } = {};

  private attributeSub?: Subscription;
  private axesDataSub?: Subscription;
  private savedVariantRows: VariantRow[] = [];

  constructor(
    public addProductService: AddProductService,
    private toasty: ToastyService
  ) { }

  ngOnInit(): void {
    this.savedVariantRows = this.mapSavedVariants(
      this.addProductService.getProductVariants() || [],
      this.addProductService.getVariantAttributes()
    );
    this.variantRows = this.cloneVariantRows(this.savedVariantRows);
    this.attributeSub = this.addProductService
      .getVariantAttributes$()
      .subscribe(attributes => this.setupAttributes(attributes));
    this.axesDataSub = this.addProductService
      .getVariantAxesData$()
      .subscribe(axes => {
        if (axes.length) {
          this.attributes = axes.map(axis => ({ ...axis, inputValue: "" }));
          this.regenerateVariants();
        }
      });
  }

  ngOnDestroy(): void {
    this.attributeSub?.unsubscribe();
    this.axesDataSub?.unsubscribe();
  }

  get productName(): string {
    return (this.addProductService.getPayload()?.name || "Product").trim();
  }

  getVariantAttributeValues(variant: VariantRow): string[] {
    const attrs = variant?.attributes || {};
    if (this.attributes.length > 0) {
      const ordered = this.attributes
        .map(attr => attrs[attr.name])
        .filter((val): val is string => typeof val === "string" && val.trim().length > 0);
      if (ordered.length > 0) {
        return ordered;
      }
    }
    return Object.values(attrs).filter((val): val is string => typeof val === "string" && val.trim().length > 0);
  }

  get combinationCount(): number {
    return this.getCombinationCount(this.attributes);
  }

  get hasIncompleteAxes(): boolean {
    return this.attributes.some(attribute => attribute.values.length === 0);
  }

  get canSaveVariants(): boolean {
    return this.variantRows.length > 0 && !this.hasIncompleteAxes && this.combinationCount <= 400;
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
      this.syncVariantsToService();
    } else {
      this.regenerateVariants();
    }
  }

  hasAttribute(name: string): boolean {
    const lower = name.trim().toLowerCase();
    return this.attributes.some(attr => attr.name.toLowerCase() === lower);
  }

  addPresetAttribute(name: string): void {
    if (this.hasAttribute(name)) {
      return;
    }
    if (this.attributes.length >= 6) {
      this.toasty.error("A product can have at most 6 variant axes.");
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
      if (nextAttributes.length >= 6) {
        return;
      }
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
    if (names.length > 0 && this.attributes.length >= 6) {
      this.toasty.warning("Variant axes are limited to 6.");
    }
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

  moveAttribute(index: number, direction: -1 | 1): void {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= this.attributes.length) {
      return;
    }

    [this.attributes[index], this.attributes[targetIndex]] = [
      this.attributes[targetIndex],
      this.attributes[index],
    ];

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
    if (parsed.length === 0) {
      return;
    }

    const existingLower = new Set(attribute.values.map(v => v.toLowerCase()));
    const added = parsed.filter(v => !existingLower.has(v.toLowerCase()));
    if (added.length === 0) {
      attribute.inputValue = "";
      return;
    }

    const nextAttributes = this.attributes.map(current =>
      current === attribute ? { ...current, values: [...current.values, ...added] } : current
    );
    if (this.getCombinationCount(nextAttributes) > 400) {
      this.toasty.error("These values would create more than 400 combinations. Reduce the values first.");
      return;
    }

    attribute.values = [...attribute.values, ...added];
    attribute.inputValue = "";
    this.regenerateVariants();
  }

  removeAttributeValue(attribute: VariantAttribute, valueIndex: number): void {
    attribute.values = attribute.values.filter((_, i) => i !== valueIndex);
    this.regenerateVariants();
  }

  private regenerateVariants(): void {
    const activeAttributes = this.attributes.filter(attr => attr.values.length > 0);
    if (activeAttributes.length === 0) {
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
      this.variantRows.map(row => {
        const key = this.getVariantKey(row.attributes, order);
        return [key.toLowerCase(), { ...row, key }] as const;
      })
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
    this.checkVariantSkuDuplicates();
  }

  private checkVariantSkuDuplicates(): void {
    const seen = new Set<string>();
    const next: { [index: number]: boolean } = {};
    this.variantRows.forEach((row, i) => {
      const sku = (row.sku || '').trim().toLowerCase();
      next[i] = false;
      if (!sku) {
        return;
      }
      if (seen.has(sku)) {
        next[i] = true;
      }
      seen.add(sku);
    });
    this.variantSkuErrors = next;
  }

  onSubmit(): void {
    this.syncVariantsToService();
    if (this.hasIncompleteAxes) {
      this.toasty.error("Add at least one value for every variant axis.");
      return;
    }
    if (this.variantRows.length === 0) {
      this.toasty.error("Please generate at least one variant.");
      return;
    }
    this.saveProductVariants(true);
  }

  saveVariantsOnly(): void {
    const productId = Number(this.addProductService.getCreatedProduct()?.id || 0);
    this.saveProductVariants(this.isEditMode || !productId);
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

  private getCombinationCount(attributes: VariantAttribute[]): number {
    const axesWithValues = attributes.filter(attribute => attribute.values.length > 0);
    if (axesWithValues.length === 0) {
      return 0;
    }
    return axesWithValues.reduce((total, attribute) => total * attribute.values.length, 1);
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

  private mapSavedVariants(variants: any[], attributeOrder: string[]): VariantRow[] {
    const rows: VariantRow[] = [];
    (variants || []).forEach(variant => {
      const id = Number(variant?.id || 0);
      if (id <= 0) return;

      const attributes: Record<string, string> = {};
      const rawAttributes = variant?.variant_attributes;
      if (rawAttributes && typeof rawAttributes === "object" && !Array.isArray(rawAttributes)) {
        Object.entries(rawAttributes).forEach(([name, value]) => {
          if (value !== null && value !== undefined) {
            attributes[name] = String(value);
          }
        });
      }

      const matchingOrder = attributeOrder.filter(name =>
        Object.prototype.hasOwnProperty.call(attributes, name)
      );
      const order = matchingOrder.length ? matchingOrder : Object.keys(attributes);
      rows.push({
        id,
        key: this.getVariantKey(attributes, order),
        attributes,
        variantName: variant?.variant_name || this.buildVariantName(attributes, order),
        sku: variant?.variant_sku || "",
        active: variant?.is_active !== false,
        metadata: variant?.metadata || {},
      });
    });
    return rows;
  }

  private cloneVariantRows(rows: VariantRow[]): VariantRow[] {
    return rows.map(row => ({ ...row, attributes: { ...row.attributes } }));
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
        metadata: variant.metadata || {},
      }))
    );
  }

  private syncAttributeNamesToService(): void {
    this.addProductService.setVariantAttributes(
      this.attributes.map(attribute => attribute.name)
    );
  }

  private saveProductVariants(saveAxes: boolean): void {
    if (this.isSaving) {
      return;
    }

    const existingProductId = Number(this.addProductService.getCreatedProduct()?.id || 0);
    const productPayload = this.addProductService.getPayload();
    if (!existingProductId) {
      if (!productPayload?.organization_id) {
        this.toasty.error("Please select an organization in Basics first.");
        return;
      }
      if (!productPayload?.name?.trim() || !productPayload?.sku?.trim()) {
        this.toasty.error("Please enter a product name and SKU in Basics first.");
        return;
      }
    }

    const allVariants = this.addProductService.getProductVariants() || [];
    const variants = allVariants.filter((variant: any) => !variant.id);
    const existingVariants = allVariants.filter((variant: any) => !!variant.id);

    this.isSaving = true;
    const axes = this.attributes.map(attribute => ({
      name: attribute.name.trim(),
      values: [...attribute.values],
    }));
    const variantPayload = variants.map((variant: any) => ({
      is_active: variant.is_active ?? true,
      variant_attributes: variant.variant_attributes || {},
      variant_name: variant.variant_name || "",
      variant_sku: variant.variant_sku || "",
    }));

    const ensureProduct$ = existingProductId
      ? of(existingProductId)
      : this.addProductService.submitProduct().pipe(
          switchMap((res: any) => {
            const created = res?.data || res;
            const createdId = Number(created?.id || 0);
            if (!createdId) {
              throw new Error("Invalid product id");
            }
            this.addProductService.setCreatedProduct(created);
            this.addProductService.clearCreatedProductVariants();
            return of(createdId);
          })
        );

    ensureProduct$.pipe(
      switchMap((productId: number) => {
        const saveAxesRequest$: Observable<unknown> = saveAxes
          ? this.addProductService.saveVariantAxes(productId, axes)
          : of(null);

        return saveAxesRequest$.pipe(
          switchMap(() => {
            const updates = existingVariants.map((variant: any) =>
              this.addProductService.updateProductVariant(Number(variant.id), {
                is_active: variant.is_active ?? true,
                variant_attributes: variant.variant_attributes || {},
                variant_name: variant.variant_name || "",
                variant_sku: variant.variant_sku || "",
                metadata: variant.metadata || {},
              })
            );
            if (this.isEditMode) {
              const creates = variants.map((variant: any) =>
                this.addProductService.postProductVariant({
                  is_active: variant.is_active ?? true,
                  metadata: variant.metadata || {},
                  product_id: productId,
                  variant_attributes: variant.variant_attributes || {},
                  variant_name: variant.variant_name || "",
                  variant_sku: variant.variant_sku || "",
                })
              );
              const requests = [...updates, ...creates];
              return requests.length ? forkJoin(requests) : of([]);
            }

            const createRequest = variantPayload.length
              ? this.addProductService.bulkCreateProductVariants(productId, variantPayload)
              : of(null);
            return updates.length ? forkJoin([...updates, createRequest]) : createRequest;
          })
        );
      })
    ).subscribe({
      next: (res: any) => {
        this.isSaving = false;
        if (this.isEditMode) {
          const responses = Array.isArray(res) ? res : [];
          const newRows = this.variantRows.filter(row => !row.id);
          const createdVariants = variants.map((variant: any, index: number) => {
            const response = responses[existingVariants.length + index];
            const created = response?.data ?? response;
            const id = Number(created?.id ?? created?.product_variant_id) || undefined;
            if (newRows[index] && id) {
              newRows[index].id = id;
            }
            return { ...variant, id };
          });
          const savedVariants = [...existingVariants, ...createdVariants];
          this.addProductService.setProductVariants(savedVariants);
          this.addProductService.setCreatedProductVariants(savedVariants);
          this.toasty.success("Product variants saved successfully.");
          this.stepComplete.emit();
          return;
        }

        if (!variantPayload.length) {
          this.toasty.success(existingProductId ? "Variant axes saved successfully" : "Product and variant axes saved successfully");
          this.stepComplete.emit();
          return;
        }
        const bulkResponse = existingVariants.length && Array.isArray(res)
          ? res[res.length - 1]
          : res;
        const rawCreatedVariants = bulkResponse?.data ?? bulkResponse ?? [];
        const createdVariants = Array.isArray(rawCreatedVariants) ? rawCreatedVariants : [];
        this.addProductService.setCreatedProductVariants(createdVariants);
        this.addProductService.setProductVariants(
          variants.map((variant: any, index: number) => ({
            ...variant,
            id: createdVariants[index]?.id,
          }))
        );
        this.toasty.success(existingProductId ? "Product variants saved successfully" : "Product and variants created successfully");
        this.stepComplete.emit();
      },
      error: (err) => {
        this.isSaving = false;
        console.error("Failed to save product variants:", err);
        this.toasty.error(err?.error?.message || "Failed to save product or variants");
      },
    });
  }
}
