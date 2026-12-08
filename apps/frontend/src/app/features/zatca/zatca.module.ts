import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { ZATCA_ROUTES } from './zatca.routes';

@NgModule({
  declarations: [],
  imports: [CommonModule, RouterModule.forChild(ZATCA_ROUTES)],
})
export class ZatcaModule {}

