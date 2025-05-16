import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { USERROLES_ROUTES } from "./userroles.routes";
import { RouterModule } from "@angular/router";

@NgModule({
  declarations: [],
  imports: [
    CommonModule,
    RouterModule.forChild(USERROLES_ROUTES), // ✅ IMPORTANT
  ],
})
export class UserrolesModule {}
