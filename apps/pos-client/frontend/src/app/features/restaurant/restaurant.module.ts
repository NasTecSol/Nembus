import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { RouterModule } from "@angular/router";
import { RESTAURANT_ROUTES } from "./restaurant.routes";

@NgModule({
  declarations: [],
  imports: [
    CommonModule,
    RouterModule.forChild(RESTAURANT_ROUTES),
  ],
})
export class RestaurantModule {}
