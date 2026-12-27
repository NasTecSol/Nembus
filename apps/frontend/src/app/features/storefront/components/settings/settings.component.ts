import { Component, OnInit } from '@angular/core';

@Component({
  selector: 'app-storefront-settings',
  standalone: true,
  template: `
    <div class="p-4">
      <h2>Storefront Settings</h2>
      <p>Storefront configuration settings.</p>
      <div class="mt-4 p-3 border rounded bg-green-50">
        <h3>Is Sellable Toggle</h3>
        <p class="text-sm text-green-600 mb-2">
          Enable/disable sellable mode for the storefront catalog.
        </p>
        <p class="font-medium">Is Sellable: <span id="sellable-status">Loading...</span></p>
      </div>
      <div class="mt-4 p-3 border rounded bg-green-50">
        <h3>Price-List Preview</h3>
        <p>Bound price-list configuration for catalog pricing.</p>
      </div>
    </div>
  `,
  styles: [],
})
export class StorefrontSettingsComponent implements OnInit {
  ngOnInit(): void {}
}