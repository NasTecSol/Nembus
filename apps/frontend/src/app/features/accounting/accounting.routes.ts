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
  {
    path: 'journal-entries',
    loadComponent: () =>
      import('./components/journal-entries/journal-entries.component').then(
        (m) => m.JournalEntriesComponent
      ),
  },
  {
    path: 'trial-balance',
    loadComponent: () =>
      import('./components/trial-balance/trial-balance.component').then(
        (m) => m.TrialBalanceComponent
      ),
  },
  {
    path: 'tax-categories',
    loadComponent: () =>
      import('./components/tax-categories/tax-categories.component').then(
        (m) => m.TaxCategoriesComponent
      ),
  },
  {
    path: 'payment-methods',
    loadComponent: () =>
      import('./components/payment-methods/payment-methods.component').then(
        (m) => m.PaymentMethodsComponent
      ),
  },
];
