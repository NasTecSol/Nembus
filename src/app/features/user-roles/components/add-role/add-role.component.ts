import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-add-role',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './add-role.component.html',
  styleUrl: './add-role.component.scss'
})
export class AddRoleComponent {
  submenuId = 14;
  submenuName = 'Add Role';
  submenuCode = 'add_role';
}
