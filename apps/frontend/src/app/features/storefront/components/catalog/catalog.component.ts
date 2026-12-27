import { Component, OnInit } from '@angular/core';

@Component({
  selector: 'app-storefront-catalog',
  standalone: true,
  template: `
    <div class="p-4">
      <h2>Storefront Catalog</h2>
      <p>Storefront catalog browsing and management.</p>
      <div class="mt-4 p-3 border rounded bg-purple-50">
        <h3>Is Sellable Toggle + Price-List Preview</h3>
        <p class="text-sm text-purple-600 mb-2">
          Products marked as sellable with bound price-list pricing.
        </p>
        <p class="font-medium">Is Sellable: <span id="catalog-sellable-status">Loading...</span></p>
      </div>
      <p>Catalog browser with variant attributes, images, and pricing.</p>
    </div>
  `,
  styles: [],
})
export class StorefrontCatalogComponent implements OnInit {
  ngOnInit(): void {}
}