import { Component } from '@angular/core';
import { ApprovalWorkspaceComponent } from '../approvals/approval-workspace.component';

@Component({
  selector: 'app-pending-approvals',
  standalone: true,
  imports: [ApprovalWorkspaceComponent],
  template: '<app-approval-workspace view="pending" />',
})
export class PendingApprovalsComponent {}
