import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { CASHCOLLECTION_ROUTES } from "./cashcollection.routes";
import { RouterModule } from "@angular/router";

@NgModule({
  declarations: [],
  imports: [
    CommonModule,
    RouterModule.forChild(CASHCOLLECTION_ROUTES),
  ],
})
export class CashcollectionModule {}
