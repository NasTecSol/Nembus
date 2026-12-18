import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';

@Component({
  selector: 'app-view-audit-logs',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './view-audit-logs.component.html',
  styleUrl: './view-audit-logs.component.scss',
})
export class ViewAuditLogsComponent {}
