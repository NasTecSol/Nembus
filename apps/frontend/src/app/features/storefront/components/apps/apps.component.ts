import { Component, OnInit } from '@angular/core';

@Component({
  selector: 'app-storefront-apps',
  standalone: true,
  template: `
    <div class="p-4">
      <h2>Storefront Apps</h2>
      <p>Storefront Apps CRUD interface.</p>
      <div class="mt-4 p-3 border rounded bg-blue-50">
        <h3>One-Time .env Handoff</h3>
        <p class="text-sm text-blue-600 mb-2">
          Add these two lines to your .env file:
        </p>
        <code class="block bg-slate-200 p-2 rounded mt-2">
          NEMBUS_STOREFRONT_KEY=sf_live_your_key_here\nNEMBUS_STOREFRONT_BASE_URL=https://your-storefront-instance.com
        </code>
      </div>
      <p>App management: create, rotate, and revoke storefront API keys.</p>
    </div>
  `,
  styles: [],
})
export class StorefrontAppsComponent implements OnInit {
  ngOnInit(): void {}
}