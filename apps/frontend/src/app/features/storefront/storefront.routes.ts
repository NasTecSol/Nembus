import { Routes } from '@angular/router';
import { StorefrontAppsComponent } from './components/apps/apps.component';
import { StorefrontSettingsComponent } from './components/settings/settings.component';
import { StorefrontCatalogComponent } from './components/catalog/catalog.component';

export const STOREFRONT_ROUTES: Routes = [
  {
    path: 'apps',
    component: StorefrontAppsComponent,
    data: { title: 'Storefront Apps' },
  },
  { path: 'apps/crud', component: StorefrontAppsComponent, data: { title: 'Storefront Apps' } },
  { path: 'apps/rotate-revoke', component: StorefrontAppsComponent, data: { title: 'Storefront Apps' } },
  {
    path: 'settings',
    component: StorefrontSettingsComponent,
    data: { title: 'Storefront Settings' },
  },
  { path: 'settings/price-list', component: StorefrontSettingsComponent, data: { title: 'Storefront Settings' } },
  { path: 'settings/sellable', component: StorefrontSettingsComponent, data: { title: 'Storefront Settings' } },
  {
    path: 'catalog',
    component: StorefrontCatalogComponent,
    data: { title: 'Storefront Catalog' },
  },
  { path: 'catalog/browse', component: StorefrontCatalogComponent, data: { title: 'Storefront Catalog' } },
  {
    path: '',
    redirectTo: 'apps',
    pathMatch: 'full',
  },
];