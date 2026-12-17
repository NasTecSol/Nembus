import { Routes } from '@angular/router';

export const ACCOUNTING_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'chart-of-accounts',
  },
  {
    path: 'chart-of-accounts',
    loadComponent: () =>
      import('./components/chart-of-accounts/chart-of-accounts.component').then(
        (m) => m.ChartOfAccountsComponent
      ),
  },
  {
    path: 'gl-mappings',
    loadComponent: () =>
      import('./components/gl-mappings/gl-mappings.component').then(
        (m) => m.GlMappingsComponent
      ),
  },
];