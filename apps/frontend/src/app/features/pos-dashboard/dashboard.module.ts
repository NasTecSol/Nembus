import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { RouterModule } from "@angular/router";
import { POS_DASHBOARD_ROUTES } from "./dashboard.routes";

@NgModule({
  imports: [CommonModule, RouterModule.forChild(POS_DASHBOARD_ROUTES)],
})
export class PosDashboardModule {}

