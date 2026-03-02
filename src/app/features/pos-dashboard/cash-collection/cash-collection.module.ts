import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { RouterModule } from "@angular/router";
import { CASH_COLLECTION_ROUTES } from "./cash-collection.routes";

@NgModule({
  declarations: [],
  imports: [CommonModule, RouterModule.forChild(CASH_COLLECTION_ROUTES)],
})
export class CashCollectionModule {}
