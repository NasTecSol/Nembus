import { CommonModule } from "@angular/common";
import { Component, EventEmitter, OnInit, Output } from "@angular/core";
import { TranslateModule } from "@ngx-translate/core";

@Component({
  selector: "add-item-detail",
  standalone: true,
  imports: [CommonModule,TranslateModule],
  templateUrl: "./item-detail.component.html",
})
export class ItemDetailComponent implements OnInit {
  @Output() stepComplete = new EventEmitter<void>();
  public isTyping: boolean = false;

  onClickPlusIcon() {
    this.isTyping = true;
  }

  ngOnInit(): void {}

  onConfirm() {
    // Logic to save the value
    this.isTyping = false;
  }

  onCancel() {
    // Logic to clear/reset the input if needed
    this.isTyping = false;
  }

  onNext(): void {
    this.stepComplete.emit();
  }

  private extractVariantAttributes(category: any): string[] {
    if (!category) {
      return [];
    }

    const metadataAttributes = this.extractVariantAttributesFromMetadata(
      category.category_metadata ?? category.categoryMetadata
    );

    if (metadataAttributes.length > 0) {
      return metadataAttributes;
    }

    const candidates = [
      category.variant_attributes,
      category.variantAttributes,
      category.attributes,
      category.attribute_values,
      category.attributeValues,
      category.variant_options,
      category.variantOptions,
    ];

    const attributes: string[] = [];

    candidates.forEach(source => {
      if (!Array.isArray(source)) {
        return;
      }

      source.forEach((item: any) => {
        if (typeof item === "string") {
          attributes.push(item);
          return;
        }

        if (!item || typeof item !== "object") {
          return;
        }

        if (item.is_variant === false) {
          return;
        }

        const name =
          item.name ||
          item.attribute_name ||
          item.attributeName ||
          item.label ||
          item.title ||
          item.attribute?.name ||
          item.attribute?.attribute_name;

        if (name) {
          attributes.push(String(name));
        }
      });
    });

    return Array.from(
      new Set(attributes.map(attr => attr.trim()).filter(Boolean))
    );
  }

  private extractVariantAttributesFromMetadata(rawMetadata: unknown): string[] {
    if (!rawMetadata) {
      return [];
    }

    let metadataObj: any = rawMetadata;

    if (typeof rawMetadata === "string") {
      const trimmed = rawMetadata.trim();
      if (!trimmed) {
        return [];
      }

      metadataObj = this.tryParseJson(trimmed);

      if (!metadataObj) {
        const decoded = this.decodeBase64ToString(trimmed);
        metadataObj = decoded ? this.tryParseJson(decoded) : null;
      }
    }

    if (!metadataObj || typeof metadataObj !== "object") {
      return [];
    }

    const variantAttributes =
      metadataObj.variant_attributes ?? metadataObj.variantAttributes;

    if (!variantAttributes) {
      return [];
    }

    if (
      typeof variantAttributes === "object" &&
      !Array.isArray(variantAttributes)
    ) {
      return Object.keys(variantAttributes)
        .map(key => key.trim())
        .filter(Boolean);
    }

    if (Array.isArray(variantAttributes)) {
      return variantAttributes
        .map(item =>
          typeof item === "string"
            ? item
            : item?.name || item?.attribute_name || item?.attributeName
        )
        .map((name: any) => String(name || "").trim())
        .filter(Boolean);
    }

    return [];
  }

  private decodeBase64ToString(value: string): string | null {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padding = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + "=".repeat(padding);

    try {
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    } catch {
      return null;
    }
  }

  private tryParseJson(value: string): any | null {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
}
