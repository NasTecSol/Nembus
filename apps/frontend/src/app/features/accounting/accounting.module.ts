import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { ACCOUNTING_ROUTES } from './accounting.routes';

@NgModule({
  imports: [CommonModule, RouterModule.forChild(ACCOUNTING_ROUTES)],
})
export class AccountingModule {}