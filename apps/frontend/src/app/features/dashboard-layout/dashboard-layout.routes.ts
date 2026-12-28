import { Routes } from "@angular/router";
import { AuthGuard } from "../auth/guards/auth.guard";
import { sapEntitlementGuard } from "../../core/guards/sap-entitlement.guard";
import { DashboardStoreComponent } from "../dashboard-store/dashboard-store.component";
import { AddOrgComponent } from "../organizations/components/add-org/add-org.component";
import { GoodsReceiptsModule } from "../goods-receipts/goods-receipts.module";
import { FeatureFlagsModule } from "../feature-flags/feature-flags.module";

export const DASHBOARD_LAYOUT_ROUTES: Routes = [
  {
    path: "",
    loadComponent: () =>
      import("./main-layout/main-layout.component").then(
        (m) => m.MainLayoutComponent
      ),
    canActivateChild: [AuthGuard],
    children: [
      {
        path: "",
        pathMatch: "full",
        redirectTo: "dashboard",
      },
      {
        path: "dashboard",
        loadChildren: () =>
          import("../dashboard/dashboard.module").then(
            (m) => m.DashboardModule
          ),
      },
      {
        path: "users",
        loadChildren: () =>
          import("../user-roles/user-roles.module").then(
            (m) => m.UserRolesModule
          ),
      },
      {
        path: "inventory",
        loadChildren: () =>
          import("../inventory/inventory.module").then(
            (m) => m.InventoryModule
          ),
      },
      {
        path: "goods-receipts",
        loadChildren: () =>
          import("../goods-receipts/goods-receipts.module").then(
            (m) => m.GoodsReceiptsModule
          ),
      },
      {
        path: "wholesale",
        loadChildren: () =>
          import("../wholesale/wholesale.module").then(
            (m) => m.WholesaleModule
          ),
      },
      {
        path: "stores",
        loadChildren: () =>
          import("../stores/stores.module").then((m) => m.StoresModule),
      },
      {
        path: "cash-collection",
        loadChildren: () =>
          import("../cash-collection/cash-collection.module").then(
            (m) => m.CashCollectionModule
          ),
      },
      {
        path: "purchasing",
        loadChildren: () =>
          import("../purchasing/purchasing.module").then(
            (m) => m.PurchasingModule
          ),
      },
      {
        path: "promotions-discount",
        loadChildren: () =>
          import("../promotion/promotion.module").then(
            (m) => m.PromotionModule
          ),
      },
      {
        path: "restaurant",
        loadChildren: () =>
          import("../restaurant/restaurant.module").then(
            (m) => m.RestaurantModule
          ),
      },
      {
        path: "reports",
        loadChildren: () =>
          import("../reports/reports.module").then((m) => m.ReportsModule),
      },
      {
        path: "zatca",
        loadChildren: () =>
          import("../zatca/zatca.module").then((m) => m.ZatcaModule),
      },
      {
        path: "suppliers",
        loadChildren: () =>
          import("../suppliers/suppliers.module").then((m) => m.SuppliersModule),
      },
       {
        path: "Ui-Modules",
        loadChildren: () =>
          import("../ui-modules/ui-modules.module").then((m) => m.UiModulesModule),
      },
      {
        path: "settings",
        loadChildren: () =>
          import("../settings/settings.module").then((m)=>m.SettingsModule)
      },
      {
        path: "storefront",
        children: [
          {
            path: "apps",
            loadComponent: () =>
              import("../storefront/components/apps/apps.component").then(
                (m) => m.StorefrontAppsComponent
              ),
          },
          {
            path: "apps/crud",
            loadComponent: () =>
              import("../storefront/components/apps/apps.component").then(
                (m) => m.StorefrontAppsComponent
              ),
          },
          {
            path: "apps/rotate-revoke",
            loadComponent: () =>
              import("../storefront/components/apps/apps.component").then(
                (m) => m.StorefrontAppsComponent
              ),
          },
          {
            path: "settings",
            loadComponent: () =>
              import("../storefront/components/settings/settings.component").then(
                (m) => m.StorefrontSettingsComponent
              ),
          },
          {
            path: "settings/price-list",
            loadComponent: () =>
              import("../storefront/components/settings/settings.component").then(
                (m) => m.StorefrontSettingsComponent
              ),
          },
          {
            path: "settings/sellable",
            loadComponent: () =>
              import("../storefront/components/settings/settings.component").then(
                (m) => m.StorefrontSettingsComponent
              ),
          },
          {
            path: "catalog",
            loadComponent: () =>
              import("../storefront/components/catalog/catalog.component").then(
                (m) => m.StorefrontCatalogComponent
              ),
          },
          {
            path: "catalog/browse",
            loadComponent: () =>
              import("../storefront/components/catalog/catalog.component").then(
                (m) => m.StorefrontCatalogComponent
              ),
          },
          {
            path: "",
            redirectTo: "apps",
            pathMatch: "full",
          },
        ],
        loadChildren: () =>
          import("../storefront/storefront.module").then((m) => m.StorefrontModule)
      },
      {
        path: "crm",
        children: [
          {
            path: "",
            loadComponent: () =>
              import("../crm/components/crm-workspace/crm-workspace.component").then(
                (m) => m.CrmWorkspaceComponent
              ),
          },
          {
            path: "overview",
            loadComponent: () =>
              import("../crm/components/crm-workspace/crm-workspace.component").then(
                (m) => m.CrmWorkspaceComponent
              ),
          },
          {
            path: "customers",
            loadComponent: () =>
              import("../crm/components/crm-workspace/crm-workspace.component").then(
                (m) => m.CrmWorkspaceComponent
              ),
          },
          {
            path: "loyalty",
            loadComponent: () =>
              import("../crm/components/crm-workspace/crm-workspace.component").then(
                (m) => m.CrmWorkspaceComponent
              ),
          },
        ],
      },
      {
        path: "dashboard-stores",
        redirectTo: "/dashboard/stores",
        pathMatch: "full",
      },
      {
        path: "admin",
        children: [
          {
            path: "tenants",
            loadChildren: () =>
              import("../tenants/tenants.module").then((m) => m.TenantsModule),
          },
          {
            path: "organizations",
            loadChildren: () =>
              import("../organizations/organizations.module").then(
                (m) => m.OrganizationsModule
              ),
          },
          {
  path: 'organizations/:id/edit',
  component: AddOrgComponent 
},
          {
            path: "users",
            redirectTo: "../users/list",
            pathMatch: "full",
          },
          {
            path: "users/list",
            redirectTo: "../users/list",
            pathMatch: "full",
          },
          {
            path: "users/permissions",
            redirectTo: "../users/permissions",
            pathMatch: "full",
          },
          {
            path: "users/activity",
            redirectTo: "../users/activity",
            pathMatch: "full",
          },
          {
            path: "users/new",
            loadComponent: () =>
              import("../user-roles/components/add-user/add-user.component").then(
                (m) => m.AddUserComponent
              ),
          },
          {
            path: "roles",
            redirectTo: "roles/list",
            pathMatch: "full",
          },
          {
            path: "roles/list",
            loadComponent: () =>
              import("../user-roles/components/role-list/role-list.component").then(
                (m) => m.RoleListComponent
              ),
          },
          {
            path: "roles/new",
            loadComponent: () =>
              import("../user-roles/components/add-role/add-role.component").then(
                (m) => m.AddRoleComponent
              ),
          },
          {
            path: "roles/permissions",
            loadComponent: () =>
              import("../user-roles/components/permission-matrix/permission-matrix.component").then(
                (m) => m.PermissionMatrixComponent
              ),
          },
          {
            path: "roles/activity",
            redirectTo: "../users/activity",
            pathMatch: "full",
          },

          {
            path: "ui-modules",
            loadChildren: () =>
              import("../ui-modules/ui-modules.module").then(
                (m) => m.UiModulesModule
              ),
          },
          {
            path: "settings",
            redirectTo: "../settings",
            pathMatch: "full",
          },
          {
            path: "audit-logs",
            loadChildren: () =>
              import("../audit-logs/audit-logs.module").then(
                (m) => m.AuditLogsModule
              ),
          },
        ],
      },
      {
        path: "pos",
        loadChildren: () =>
          import("../pos/pos.module").then((m) => m.PosModule),
      },
      {
        path: "cashiers",
        loadChildren: () =>
          import("../cashiers/cashiers.module").then((m) => m.CashiersModule),
      },
      {
        path: "products",
        loadChildren: () =>
          import("../products/products.module").then((m) => m.ProductsModule),
      },
      {
        path: "customers",
        loadChildren: () =>
          import("../customers/customers.module").then(
            (m) => m.CustomersModule
          ),
      },
      {
        path: "purchase-orders",
        loadChildren: () =>
          import("../purchase-orders/purchase-orders.module").then(
            (m) => m.PurchaseOrdersModule
          ),
      },
      {
        path: "sales-orders",
        loadChildren: () =>
          import("../sales-orders/sales-orders.module").then(
            (m) => m.SalesOrdersModule
          ),
      },
      {
        path: "admin",
        loadChildren: () =>
          import("../admin/admin.module").then(
            (m) => m.AdminModule
          ),
      },
      {
        path: "notifications",
        loadChildren: () =>
          import("../notifications/notifications.module").then(
            (m) => m.NotificationsModule
          ),
      },
      {
        path: "accounting",
        loadChildren: () =>
          import("../accounting/accounting.module").then(
            (m) => m.AccountingModule
          ),
      },
      {
        path: "manufacturing",
        loadChildren: () =>
          import("../manufacturing/manufacturing.routes").then(
            (m) => m.MANUFACTURING_ROUTES
          ),
      },
      {
        path: "sap",
        canActivate: [sapEntitlementGuard],
        data: { moduleCode: "sap" },
        loadChildren: () =>
          import("../sap-control-panel/sap-control-panel.routes").then(
            (m) => m.SAP_CONTROL_PANEL_ROUTES
          ),
      },
      {
        path: "pos-dashboard",
        loadChildren: () =>
          import("../pos-dashboard/dashboard.routes").then(
            (m) => m.POS_DASHBOARD_ROUTES
          ),
      },
      {
        path: "**",
        redirectTo: "dashboard",
      },
    ],
  },
];
