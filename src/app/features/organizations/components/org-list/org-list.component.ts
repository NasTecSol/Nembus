import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-org-list',
  imports: [CommonModule, TranslateModule],
  templateUrl: './org-list.component.html',
  styleUrl: './org-list.component.scss'
})
export class OrgListComponent {
  submenuId = 8;
  submenuName = 'Organization List';
  submenuCode = 'org_list';
}
