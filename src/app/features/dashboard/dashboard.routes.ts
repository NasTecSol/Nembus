import { Routes } from "@angular/router";
import { DashboardlayoutComponent } from "./dashboardlayout/dashboardlayout.component";
import { StarterComponent } from "./dashboardlayout/components/starter/starter.component";
import { SettingComponent } from "./dashboardlayout/components/settings/settings.components";

export const DASHBOARD_ROUTES: Routes = [
  {
    path: "",
    component: DashboardlayoutComponent,
      children: [
      {
        path: "",
        redirectTo: "starter",
        pathMatch: "full",
      },
      {
        path: "starter",
        component: StarterComponent,
      },
      {
        path: "settings",
        component: SettingComponent,
      },
    ],
  },
];
