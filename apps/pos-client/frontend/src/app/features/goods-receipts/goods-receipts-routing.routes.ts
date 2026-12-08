import { Routes } from '@angular/router';
import { GoodsReceiptsListComponent } from './components/goods-receipts-list/goods-receipts-list.component';
import { AddGoodsReceiptComponent } from './components/add-goods-receipt/add-goods-receipt.component';

export const GoodsReceiptsRoutes: Routes = [

  {
    path: '',
    redirectTo: 'list',
    pathMatch: 'full'
  },
  {
    path: 'list',
    component: GoodsReceiptsListComponent
  },
  {
    path: 'new',
    component: AddGoodsReceiptComponent
  }

];
