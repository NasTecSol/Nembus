import { Component } from '@angular/core';
import { ApprovalWorkspaceComponent } from '../approvals/approval-workspace.component';

@Component({
  selector: 'app-my-requests',
  standalone: true,
  imports: [ApprovalWorkspaceComponent],
  template: '<app-approval-workspace view="requests" />',
})
export class MyRequestsComponent {}
