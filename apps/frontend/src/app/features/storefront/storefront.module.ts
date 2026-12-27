import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { StorefrontAppsComponent } from './components/apps/apps.component';
import { StorefrontSettingsComponent } from './components/settings/settings.component';
import { StorefrontCatalogComponent } from './components/catalog/catalog.component';

@NgModule({
  declarations: [],
  imports: [CommonModule, RouterModule],
  exports: [RouterModule],
})
export class StorefrontModule {}