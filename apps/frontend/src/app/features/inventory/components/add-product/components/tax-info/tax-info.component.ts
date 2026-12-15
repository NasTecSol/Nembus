import { CommonModule } from "@angular/common";
import { Component, EventEmitter, OnInit, Output } from "@angular/core";
import { TranslateModule } from "@ngx-translate/core";
import { environment } from "../../../../../../../environments/environment";
import { HttpClient } from '@angular/common/http';
import { FormsModule } from "@angular/forms";
import { AddProductService } from "../../../../../../core/services/add-product.service";
import { ToastyService } from "../../../../../../core/services/toasty.service";
@Component({
  selector: 'add-tax-info',
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './tax-info.component.html',
})
export class TaxInfoComponent implements OnInit {
  @Output() stepComplete = new EventEmitter<void>();
  apiUrl = environment.baseUrl;
  tax: any[] = [];
  selectedTaxId: number | null = null;
  selectedTax: any = null;
  constructor(private http: HttpClient, public addProductService: AddProductService, private toasty: ToastyService,) { }
  ngOnInit(): void {
    this.fetchTax();
  }
  fetchTax() {
    this.http.get<any>(`${this.apiUrl}/api/tax-categories/active`).subscribe(res => {
      this.tax = res.data; // keep full objects
    });
  }
  onTaxChange(taxId: number | string | null | undefined) {
    const id = taxId !== null && taxId !== undefined && taxId !== '' ? Number(taxId) : null;
    this.selectedTaxId = id !== null && Number.isFinite(id) && id > 0 ? id : null;
    this.selectedTax = this.selectedTaxId !== null
      ? (this.tax.find(t => t.id === this.selectedTaxId) ?? null)
      : null;
    this.addProductService.setField('tax_category_id', this.selectedTaxId);
  }
  onSubmit() {
    const payload = this.addProductService.getPayload();
    if (!payload?.organization_id) {
      this.toasty.error('Please select an organization before submitting.');
      return;
    }
    if (!payload?.tax_category_id && !payload?.is_tax_exempt) {
      this.toasty.error('Please select a tax category before submitting.');
      return;
    }

    const existing = this.addProductService.getCreatedProduct();
    if (existing?.id) {
      this.stepComplete.emit();
      return;
    }

    this.addProductService.submitProduct().subscribe({
      next: (res: any) => {
        this.addProductService.setCreatedProduct(res?.data || res);
        this.addProductService.clearCreatedProductVariants();
        this.stepComplete.emit();

        const productId = Number(this.addProductService.getCreatedProduct()?.id || 0);
        const hasVariants = !!this.addProductService.getPayload()?.has_variants;
        if (!productId) {
          this.toasty.error('Invalid product id');
          return;
        }
        if (!hasVariants) {
          this.postBarcode(productId);
        }
        this.toasty.success('Product added successfully');
      },
      error: (err) => {
        console.error('Error while adding product:', err);
        this.toasty.error('Failed to add product');
      }
    });
  }
  postBarcode(productId: number) {
    const barcode = (this.addProductService.getPayload().barcode || '').trim();
    if (!barcode) {
      return;
    }
    const payload = {
      barcode,
      barcode_type: (this.addProductService.getPayload().barcode_type || 'EAN13'),
      is_primary: true,
      metadata: {},
      product_id: productId,
      product_variant_id: null
    };
    this.http.post(`${this.addProductService.apiUrl}/api/product-barcodes`, payload)
      .subscribe({
        next: (res) => {
          console.log('Barcode created successfully:', res);
        },
        error: (err) => {
          console.error('Failed to create barcode:', err);
        }
      });
  }
}