import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-tenant-config',
  imports: [CommonModule, TranslateModule],
  templateUrl: './tenant-config.component.html',
  styleUrl: './tenant-config.component.scss'
})
export class TenantConfigComponent {
  submenuId = 7;
  submenuName = 'Tenant Configuration';
  submenuCode = 'tenant_config';
}
