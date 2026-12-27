import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';

@Component({
  selector: 'app-crm-workspace',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="p-6 space-y-4">
      <div>
        <h1 class="text-2xl font-semibold text-gray-900">CRM</h1>
        <p class="text-sm text-gray-500">Customer relationship workspace (opt-in module).</p>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div class="rounded-lg border bg-white p-4">
          <div class="text-sm text-gray-500">Overview</div>
          <div class="mt-2 text-lg font-medium">Leads & Segments</div>
          <p class="mt-1 text-sm text-gray-500">Track customer segments and outreach readiness.</p>
        </div>
        <div class="rounded-lg border bg-white p-4">
          <div class="text-sm text-gray-500">Customers</div>
          <div class="mt-2 text-lg font-medium">Unified Profiles</div>
          <p class="mt-1 text-sm text-gray-500">View origin channel, verification, and balance context.</p>
        </div>
        <div class="rounded-lg border bg-white p-4">
          <div class="text-sm text-gray-500">Loyalty</div>
          <div class="mt-2 text-lg font-medium">Points & Tiers</div>
          <p class="mt-1 text-sm text-gray-500">Lookup loyalty status and redemption rules (API-backed).</p>
        </div>
      </div>
      <div class="rounded-lg border bg-amber-50 text-amber-900 p-4 text-sm">
        CRM is enabled by catalog profile (<code>modCRM</code>). Advanced workflows (campaigns, webhooks, B2B pricing rules) are managed via API and follow-up milestones.
      </div>
    </div>
  `,
})
export class CrmWorkspaceComponent {}
