import { Routes } from "@angular/router";
import { RecipesComponent } from "./components/recipes/recipes.component";
import { MenuItemsComponent } from "./components/menu-items/menu-items.component";
import { MenuCategoriesComponent } from "./components/menu-categories/menu-categories.component";
import { TableManagementComponent } from "./components/table-management/table-management.component";
import { ActiveOrdersComponent } from "./components/active-orders/active-orders.component";
import { WasteLogsComponent } from "./components/waste-logs/waste-logs.component";
import { MenuModifiersComponent } from "./components/menu-modifiers/menu-modifiers.component";
import { RestaurantPromotionComponent } from "./components/restaurant-promotions/restaurant-promotion";
import { CreatePromotionComponent } from "./components/restaurant-promotions/create-promotion/create-promotion.component";

export const RESTAURANT_ROUTES: Routes = [
  {
    path: "kitchen-settings",
    loadComponent: () =>
      import("./components/kitchen-settings/kitchen-settings.component").then(
        (m) => m.KitchenSettingsComponent
      ),
  },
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
    path: "catalog/promotion",
    component: RestaurantPromotionComponent,
  },
  {
    path: "catalog/promotion/create",
    component: CreatePromotionComponent,
  },
  {
    path: "catalog/promotion/edit/:id",
    component: CreatePromotionComponent,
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
