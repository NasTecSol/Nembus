import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-tenant-list',
  imports: [CommonModule, TranslateModule],
  templateUrl: './tenant-list.component.html',
  styleUrl: './tenant-list.component.scss'
})
export class TenantListComponent {
  submenuId = 5;
  submenuName = 'Tenant List';
  submenuCode = 'tenant_list';
}
