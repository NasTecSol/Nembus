import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from "@angular/router";
import { GoodsReceiptsRoutes } from './goods-receipts-routing.routes';


@NgModule({
  declarations: [],
  imports: [
    CommonModule,
    RouterModule.forChild(GoodsReceiptsRoutes),
  ]
})
export class GoodsReceiptsModule { }
