import { Routes } from '@angular/router';

const MOBILE_AUTH_ROUTES: Routes = [
  {
    path: 'auth',
    loadChildren: () =>
      import('./features/auth/auth-routes').then((m) => m.Auth_ROUTES),
  },
];

const MOBILE_SHELL_ROUTES: Routes = [
  {
    path: 'mobile',
    children: [
      {
        path: 'clone',
        loadComponent: () =>
          import(
            './shells/mobile/components/mobile-clone-progress/mobile-clone-progress.component'
          ).then((m) => m.MobileCloneProgressComponent),
      },
      {
        path: 'launch',
        loadComponent: () =>
          import(
            './shells/mobile/components/mobile-mode-launch/mobile-mode-launch.component'
          ).then((m) => m.MobileModeLaunchComponent),
      },
      {
        path: 'sme',
        loadComponent: () =>
          import(
            './shells/mobile/components/mobile-sme-shell/mobile-sme-shell.component'
          ).then((m) => m.MobileSmeShellComponent),
        children: [
          {
            path: 'sell',
            loadComponent: () =>
              import(
                './shells/mobile/components/mobile-sme-sell/mobile-sme-sell.component'
              ).then((m) => m.MobileSmeSellComponent),
          },
          {
            path: 'stock',
            loadComponent: () =>
              import(
                './shells/mobile/components/mobile-sme-stock/mobile-sme-stock.component'
              ).then((m) => m.MobileSmeStockComponent),
          },
          {
            path: 'reports',
            loadComponent: () =>
              import(
                './shells/mobile/components/mobile-sme-reports/mobile-sme-reports.component'
              ).then((m) => m.MobileSmeReportsComponent),
          },
          {
            path: 'alerts',
            loadComponent: () =>
              import(
                './shells/mobile/components/mobile-sme-alerts/mobile-sme-alerts.component'
              ).then((m) => m.MobileSmeAlertsComponent),
          },
          {
            path: 'jobs',
            loadComponent: () =>
              import(
                './shells/mobile/components/mobile-sme-jobs/mobile-sme-jobs.component'
              ).then((m) => m.MobileSmeJobsComponent),
          },
          {
            path: '',
            pathMatch: 'full',
            redirectTo: 'sell',
          },
        ],
      },
      {
        path: 'retail',
        pathMatch: 'full',
        redirectTo: '/dashboard/pos',
      },
      {
        path: 'restaurant',
        pathMatch: 'full',
        redirectTo: '/dashboard/restaurant-tables',
      },
      {
        path: 'kds',
        pathMatch: 'full',
        redirectTo: '/dashboard/kitchen-orders',
      },
      {
        path: 'sessions',
        pathMatch: 'full',
        redirectTo: '/dashboard/sessions/active',
      },
      {
        path: 'sessions/history',
        pathMatch: 'full',
        redirectTo: '/dashboard/sessions/history',
      },
      {
        path: 'stock-counts',
        pathMatch: 'full',
        redirectTo: '/backoffice/inventory/counts/list',
      },
      {
        path: 'stock-counts/new',
        pathMatch: 'full',
        redirectTo: '/backoffice/inventory/counts/new',
      },
      {
        path: '',
        pathMatch: 'full',
        redirectTo: 'clone',
      },
    ],
  },
];

const MOBILE_PUBLIC_ROUTES: Routes = [
  {
    path: 'public/quotation/:id',
    loadComponent: () =>
      import(
        './features/purchase-orders/components/public-quotation/public-quotation.component'
      ).then((m) => m.PublicQuotationComponent),
  },
  {
    path: 'customer-display',
    loadComponent: () =>
      import('./features/customer-display/customer-display.component').then(
        (m) => m.CustomerDisplayComponent
      ),
  },
  {
    path: 'kitchen-display',
    loadComponent: () =>
      import(
        './features/restaurant/components/active-orders/active-orders.component'
      ).then((m) => m.ActiveOrdersComponent),
  },
  {
    path: 'order-receipt',
    loadComponent: () =>
      import('./features/order-receipt/order-receipt.component').then(
        (m) => m.OrderReceiptComponent
      ),
  },
];

export const MOBILE_ROUTES: Routes = [
  ...MOBILE_AUTH_ROUTES,
  ...MOBILE_SHELL_ROUTES,
  ...MOBILE_PUBLIC_ROUTES,
  {
    path: 'dashboard',
    loadChildren: () =>
      import('./features/pos-dashboard-layout/pos-dashboard-layout.routes').then(
        (m) => m.POS_DASHBOARD_LAYOUT_ROUTES
      ),
  },
  {
    path: 'backoffice',
    loadChildren: () =>
      import('./features/dashboard-layout/dashboard-layout.routes').then(
        (m) => m.DASHBOARD_LAYOUT_ROUTES
      ),
  },
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'auth/login',
  },
  {
    path: '**',
    redirectTo: 'auth/login',
  },
];
