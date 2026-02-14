import { CommonModule } from "@angular/common";
import { Component, OnInit } from "@angular/core";
import { TranslateModule } from "@ngx-translate/core";
import { environment } from "../../../../../../../environments/environment";
import { HttpClient } from '@angular/common/http';
import { FormsModule } from "@angular/forms";
import { AddProductService } from "../../../../../../core/services/add-product.service";

@Component({
  selector: 'add-tax-info',
  imports: [CommonModule, TranslateModule, FormsModule],
  templateUrl: './tax-info.component.html',

})
export class TaxInfoComponent implements OnInit {
  apiUrl = environment.baseUrl;
  tax: { id: number; name: string }[] = [];
  selectedTaxId: number | null = null;
  constructor(private http: HttpClient, public addProductService: AddProductService) { }

  ngOnInit(): void {
    this.fetchStores();

  }
  fetchStores() {
    this.http.get<any>(`${this.apiUrl}/api/tax-categories/active`).subscribe(res => {
      this.tax = res.data.map((store: any) => ({
        id: store.id,
        name: store.name
      }));
    });
  }
  // onTaxChange(taxId: number) {
  //   this.selectedTaxId = Number(taxId);
  //   console.log('Selected Tax ID:', this.selectedTaxId);
  // }
  onTaxChange(value: string) {
    this.addProductService.setField('tax_category_id', Number(value));
  }

  onSubmit() {
    this.addProductService.submitProduct().subscribe({
      next: (res: any) => {
        console.log('Product created successfully:', res);

        // ✅ store product in service
        this.addProductService.setCreatedProduct(res.data);

        // ✅ immediately post the barcode
        this.postBarcode(res.data.id);

        alert('Product added successfully');
      },
      error: (err) => {
        console.error('Error while adding product:', err);
        alert('Failed to add product');
      }
    });
  }

  // 🔹 barcode API call
  postBarcode(productId: number) {
    const payload = {
      barcode: this.addProductService.getPayload().barcode || '',
      barcode_type: 'EAN13',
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
