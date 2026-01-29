import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-add-org',
  imports: [CommonModule, TranslateModule],
  templateUrl: './add-org.component.html',
  styleUrl: './add-org.component.scss'
})
export class AddOrgComponent {
  submenuId = 9;
  submenuName = 'Add Organization';
  submenuCode = 'add_org';
}
