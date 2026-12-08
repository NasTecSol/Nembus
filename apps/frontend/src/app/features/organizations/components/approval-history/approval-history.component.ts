import { Component } from '@angular/core';
import { ApprovalWorkspaceComponent } from '../approvals/approval-workspace.component';

@Component({
  selector: 'app-approval-history',
  standalone: true,
  imports: [ApprovalWorkspaceComponent],
  template: '<app-approval-workspace view="history" />',
})
export class ApprovalHistoryComponent {}
