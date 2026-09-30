import { Routes } from "@angular/router";
import { RecipesComponent } from "./components/recipes/recipes.component";
import { MenuItemsComponent } from "./components/menu-items/menu-items.component";
import { MenuCategoriesComponent } from "./components/menu-categories/menu-categories.component";
import { TableManagementComponent } from "./components/table-management/table-management.component";
import { ActiveOrdersComponent } from "./components/active-orders/active-orders.component";
import { WasteLogsComponent } from "./components/waste-logs/waste-logs.component";
import { MenuModifiersComponent } from "./components/menu-modifiers/menu-modifiers.component";

export const RESTAURANT_ROUTES: Routes = [
  {
    path: "catalog/recipes",
    component: RecipesComponent,
  },
  {
    path: "catalog/menu",
    component: MenuItemsComponent,
  },
  {
    path: "catalog/menu-categories",
    component: MenuCategoriesComponent,
  },
  {
    path: "catalog/menu-modifiers",
    component: MenuModifiersComponent,
  },
  {
    path: "dining/table",
    component: TableManagementComponent,
  },
  {
    path: "dining/active-orders",
    component: ActiveOrdersComponent,
  },
  {
    path: "dining/actve-orders",
    redirectTo: "dining/active-orders",
    pathMatch: "full"
  },
  {
    path: "kitchen",
    component: WasteLogsComponent,
  },
  
];
