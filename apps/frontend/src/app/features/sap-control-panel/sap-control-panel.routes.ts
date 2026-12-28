import { Routes } from '@angular/router';
import { sapEntitlementGuard } from '../../core/guards/sap-entitlement.guard';

export const SAP_CONTROL_PANEL_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'control-panel',
  },
  {
    path: 'control-panel',
    canActivate: [sapEntitlementGuard],
    loadComponent: () =>
      import('./sap-control-panel.component').then((m) => m.SapControlPanelComponent),
  },
  {
    path: 'control-panel/sync-scope',
    canActivate: [sapEntitlementGuard],
    loadComponent: () =>
      import('./sap-sync-scope.component').then((m) => m.SapSyncScopeComponent),
  },
  {
    path: 'control-panel/approvals',
    canActivate: [sapEntitlementGuard],
    loadComponent: () =>
      import('./sap-approvals.component').then((m) => m.SapApprovalsComponent),
  },
  {
    path: 'control-panel/health',
    canActivate: [sapEntitlementGuard],
    loadComponent: () =>
      import('./sap-health.component').then((m) => m.SapHealthComponent),
  },
];
