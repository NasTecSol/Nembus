import { Routes } from '@angular/router';

export const ZATCA_ROUTES: Routes = [
  {
    path: '',
    redirectTo: 'dashboard',
    pathMatch: 'full',
  },
  {
    path: 'dashboard',
    title: 'ZATCA Compliance Dashboard',
    loadComponent: () =>
      import('./components/zatca-dashboard/zatca-dashboard.component').then(
        (m) => m.ZatcaDashboardComponent
      ),
  },
  {
    path: 'failed-pending',
    loadComponent: () =>
      import(
        './components/zatca-failed-pending/zatca-failed-pending.component'
      ).then((m) => m.ZatcaFailedPendingComponent),
  },
  {
    path: 'submission-history',
    loadComponent: () =>
      import(
        './components/zatca-submission-history/zatca-submission-history.component'
      ).then((m) => m.ZatcaSubmissionHistoryComponent),
  },
];

