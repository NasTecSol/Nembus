import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-add-tenant',
  imports: [CommonModule, TranslateModule],
  templateUrl: './add-tenant.component.html',
  styleUrl: './add-tenant.component.scss'
})
export class AddTenantComponent {
  submenuId = 6;
  submenuName = 'Add Tenant';
  submenuCode = 'add_tenant';
}
