import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-permission-matrix',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './permission-matrix.component.html',
  styleUrl: './permission-matrix.component.scss'
})
export class PermissionMatrixComponent {
  submenuId = 15;
  submenuName = 'Permission Matrix';
  submenuCode = 'permission_matrix';
}
