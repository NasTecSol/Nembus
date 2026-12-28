import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { GeneralSettingsComponent } from './components/general-settings/general-settings.component';
import { TaxConfigComponent } from './components/tax-config/tax-config.component';
import { ModuleListComponent } from './components/module-list/module-list.component';
import { MenueManageComponent } from './components/menue-manage/menue-manage.component';


export const ADMIN_ROUTES: Routes = [
   {
         path: "",
         redirectTo: "general",
         pathMatch: "full",
       },
       {
         path: "general",
         component: GeneralSettingsComponent,
       },
       {
         path: "policies",
         loadComponent: () =>
           import("./components/org-policies/org-policies.component").then(
             (m) => m.OrgPoliciesComponent
           ),
       },
       {
         path: "tax",
         component: TaxConfigComponent,
       },
        {
         path: "list",
         component: ModuleListComponent,
       },
        {
         path: "menus",
         component: MenueManageComponent,
       },
       {
         path: "storefront-apps",
         loadComponent: () =>
           import("./components/storefront-apps/storefront-apps.component").then(
             (m) => m.StorefrontAppsComponent
           ),
       },
       {
         path: "pack-upgrades",
         loadComponent: () =>
           import("./components/pack-upgrades/pack-upgrades.component").then(
             (m) => m.PackUpgradesComponent
           ),
       },
        {
         path: "permissions",
         redirectTo: "menus",
         pathMatch: "full",
       },
       {
         path: "settings",
         redirectTo: "general",
         pathMatch: "full",
       },
       {
         path: "settings/general",
         redirectTo: "general",
         pathMatch: "full",
       },
       {
         path: "settings/tax",
         redirectTo: "tax",
         pathMatch: "full",
       },
       {
         path: "ui-modules",
         children: [
           {
             path: "",
             redirectTo: "list",
             pathMatch: "full",
           },
           {
             path: "list",
             redirectTo: "../list",
             pathMatch: "full",
           },
           {
             path: "menus",
             redirectTo: "../menus",
             pathMatch: "full",
           },
           {
             path: "permissions",
             loadComponent: () =>
               import("./components/permissions-manage/permissions-manage.component").then(
                 (m) => m.PermissionsManageComponent
               ),
           },
           {
             path: "submenu",
             loadComponent: () =>
               import("./components/submenu-manage/submenu-manage.component").then(
                 (m) => m.SubmenuManageComponent
               ),
           },
         ],
       },

];


