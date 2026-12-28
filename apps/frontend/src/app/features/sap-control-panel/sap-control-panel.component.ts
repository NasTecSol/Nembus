import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';

@Component({
  selector: 'app-sap-control-panel',
  standalone: true,
  imports: [CommonModule, RouterModule],
  template: `
  <section class="p-6 animate-fade-in">
    <div class="mb-6">
      <p class="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">Integration Pack</p>
      <h2 class="mt-1 text-2xl font-bold tracking-tight text-slate-900" data-testid="sap-control-panel-title">SAP Integration Control Plane</h2>
      <p class="mt-2 max-w-3xl text-sm text-slate-500">
        Manage SAP sync scope, approval governance, agent health, and quarantine resolution for SAP-entitled tenants.
        This control plane is isolated from non-SAP tenants.
      </p>
    </div>

    <div class="grid gap-4 md:grid-cols-3" data-testid="sap-control-panel-cards">
      <a routerLink="/sap/control-panel/sync-scope" class="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-200 hover:shadow">
        <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Sync</div>
        <div class="mt-2 text-lg font-semibold text-slate-900 group-hover:text-emerald-700">Sync Scope Matrix</div>
        <p class="mt-2 text-sm text-slate-500">Per-entity direction (SAP→Nembus, Nembus→SAP, bidirectional, disabled), staging vs auto-post, and quarantine policy.</p>
      </a>
      <a routerLink="/sap/control-panel/approvals" class="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-200 hover:shadow">
        <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Governance</div>
        <div class="mt-2 text-lg font-semibold text-slate-900 group-hover:text-emerald-700">SAP Approval Governance</div>
        <p class="mt-2 text-sm text-slate-500">Approval gates for SAP-sensitive actions including posting, goods receipts, payments, and quarantine release.</p>
      </a>
      <a routerLink="/sap/control-panel/health" class="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-200 hover:shadow">
        <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Operations</div>
        <div class="mt-2 text-lg font-semibold text-slate-900 group-hover:text-emerald-700">Agent Health &amp; Quarantine</div>
        <p class="mt-2 text-sm text-slate-500">Connection health, staging batch visibility, reconciliation summary, and quarantine resolution actions.</p>
      </a>
    </div>

    <div class="mt-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" data-testid="sap-control-panel-note">
      SAP endpoints and controls are entitlement-gated. Non-SAP tenants cannot access SAP routes or data.
    </div>
  </section>
  `,
})
export class SapControlPanelComponent {}
