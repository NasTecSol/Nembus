import { Routes } from '@angular/router';
import { ManufacturingWorkspaceComponent } from './components/manufacturing-workspace/manufacturing-workspace.component';

export const MANUFACTURING_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'work-orders',
  },
  {
    path: 'work-orders',
    component: ManufacturingWorkspaceComponent,
    data: { section: 'work-orders' },
  },
  {
    path: 'spec-templates',
    component: ManufacturingWorkspaceComponent,
    data: { section: 'spec-templates' },
  },
  {
    path: 'boms',
    component: ManufacturingWorkspaceComponent,
    data: { section: 'boms' },
  },
  {
    path: 'work-order-stages',
    component: ManufacturingWorkspaceComponent,
    data: { section: 'stages' },
  },
];
