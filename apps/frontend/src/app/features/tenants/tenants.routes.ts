import { Routes } from "@angular/router";
import { TenantListComponent } from "./components/tenant-list/tenant-list.component";
import { AddTenantComponent } from "./components/add-tenant/add-tenant.component";
import { TenantConfigComponent } from "./components/tenant-config/tenant-config.component";
import { masterTenantGuard } from "./guards/master-tenant.guard";

export const TENANTS_ROUTES: Routes = [
  {
    path: "",
    redirectTo: "list",
    pathMatch: "full",
  },
  {
    path: "list",
    component: TenantListComponent,
    canActivate: [masterTenantGuard],
  },
  {
    path: "new",
    component: AddTenantComponent,
    canActivate: [masterTenantGuard],
  },
  {
    path: "catalog",
    loadComponent: () =>
      import("./components/catalog-control-panel/catalog-control-panel.component").then(
        (m) => m.CatalogControlPanelComponent
      ),
    canActivate: [masterTenantGuard],
  },
    {
    path: "config",
    component: TenantConfigComponent,
    canActivate: [masterTenantGuard],
  },
  {
    path: "config/:id",
    component: TenantConfigComponent,
    canActivate: [masterTenantGuard],
  },
];
