import { ErpPageShellComponent } from './erp-page-shell.component';
import { ErpTableCardComponent } from './erp-table-card.component';
import { ErpStatusPillComponent } from './erp-status-pill.component';
import { ErpDrawerComponent } from './erp-drawer.component';

export { ErpPageShellComponent } from './erp-page-shell.component';
export { ErpTableCardComponent } from './erp-table-card.component';
export { ErpStatusPillComponent } from './erp-status-pill.component';
export type { ErpPillTone } from './erp-status-pill.component';
export { ErpDrawerComponent } from './erp-drawer.component';

export const ERP_UI_KIT = [
  ErpPageShellComponent,
  ErpTableCardComponent,
  ErpStatusPillComponent,
  ErpDrawerComponent,
] as const;
