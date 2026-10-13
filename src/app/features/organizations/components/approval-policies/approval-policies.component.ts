import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

type ApprovalMode = 'mandatory' | 'threshold';
interface PolicyPermission {
  id: number;
  name: string;
  code: string;
  description: string;
}
interface ApprovalDomain {
  code: string;
  name: string;
  icon: string;
  description: string;
  thresholdLabel: string;
  unit: string;
  outcome: string;
}
interface ApprovalPolicy {
  id: number;
  name: string;
  domain: string;
  mode: ApprovalMode;
  threshold: number;
  approver: string;
  active: boolean;
  preventSelfApproval: boolean;
  permissionIds: number[];
}

@Component({
  selector: 'app-approval-policies',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './approval-policies.component.html',
  styleUrl: './approval-policies.component.scss',
})
export class ApprovalPoliciesComponent {
  permissions: PolicyPermission[] = [
    { id: 1, name: 'Approve stock transfers', code: 'transfers:approve', description: 'Review and approve inter-store or warehouse transfers.' },
    { id: 2, name: 'Approve purchase orders', code: 'purchase_orders:approve', description: 'Review vendor orders and spending commitments.' },
    { id: 3, name: 'Approve goods receipts', code: 'goods_receipts:approve', description: 'Review receipts before inventory posting.' },
    { id: 4, name: 'Approve price changes', code: 'price_changes:approve', description: 'Authorize single and bulk price adjustments.' },
    { id: 5, name: 'Approve oversell invoices', code: 'oversell:approve', description: 'Authorize sales requiring a stock override.' },
    { id: 6, name: 'Manage organization approvals', code: 'organizations:manage', description: 'Manage organization approval configuration.' },
  ];
  permissionSearch = '';
  permissionDraft: Omit<PolicyPermission, 'id'> | null = null;
  permissionError = '';
  permissionNotice = '';
  readonly domains: ApprovalDomain[] = [
    { code: 'transfer', name: 'Transfer Requests', icon: 'fa-exchange-alt', description: 'Inter-store and warehouse stock movements', thresholdLabel: 'Requested quantity exceeds', unit: 'units', outcome: 'Stock can be reserved and dispatched.' },
    { code: 'purchase_order', name: 'Purchase Orders', icon: 'fa-shopping-cart', description: 'Vendor orders and financial commitments', thresholdLabel: 'Order total is at least', unit: 'SAR', outcome: 'The purchase order can be issued to the supplier.' },
    { code: 'goods_receipt', name: 'Goods Receipts', icon: 'fa-box-open', description: 'Dock receipts, damage, and delivery discrepancies', thresholdLabel: 'Discrepancy or damage rate exceeds', unit: '%', outcome: 'The receipt can be posted to inventory.' },
    { code: 'price_change', name: 'Price Changes', icon: 'fa-tags', description: 'Single and bulk product price adjustments', thresholdLabel: 'Absolute price change exceeds', unit: '%', outcome: 'Approved product prices can take effect.' },
    { code: 'oversell', name: 'Oversell Invoices', icon: 'fa-file-invoice', description: 'Sales exceeding available inventory', thresholdLabel: 'Shortage quantity exceeds', unit: 'units', outcome: 'The stock override can be applied to the sale.' },
  ];
  readonly approvers = ['Inventory Manager', 'Procurement Manager', 'Warehouse Supervisor', 'Pricing Manager', 'Sales Supervisor', 'Organization Administrator'];
  policies: ApprovalPolicy[] = [
    { id: 1, name: 'Stock transfer review', domain: 'transfer', mode: 'mandatory', threshold: 0, approver: 'Inventory Manager', active: true, preventSelfApproval: true, permissionIds: [1] },
    { id: 2, name: 'Purchase order spending limit', domain: 'purchase_order', mode: 'threshold', threshold: 500, approver: 'Procurement Manager', active: true, preventSelfApproval: true, permissionIds: [2] },
    { id: 3, name: 'Goods receipt verification', domain: 'goods_receipt', mode: 'mandatory', threshold: 0, approver: 'Warehouse Supervisor', active: true, preventSelfApproval: true, permissionIds: [3] },
    { id: 4, name: 'Product price protection', domain: 'price_change', mode: 'threshold', threshold: 10, approver: 'Pricing Manager', active: true, preventSelfApproval: true, permissionIds: [4] },
    { id: 5, name: 'Negative stock authorization', domain: 'oversell', mode: 'mandatory', threshold: 0, approver: 'Sales Supervisor', active: true, preventSelfApproval: true, permissionIds: [5] },
  ];
  search = '';
  domainFilter = '';
  statusFilter = '';
  draft: ApprovalPolicy | null = null;
  formError = '';
  notice = '';

  get activeCount(): number { return this.policies.filter(policy => policy.active).length; }
  get mandatoryCount(): number { return this.policies.filter(policy => policy.active && policy.mode === 'mandatory').length; }
  get thresholdCount(): number { return this.policies.filter(policy => policy.active && policy.mode === 'threshold').length; }
  get filteredPolicies(): ApprovalPolicy[] {
    const query = this.search.trim().toLowerCase();
    return this.policies.filter(policy =>
      (!query || `${policy.name} ${this.domainFor(policy.domain).name} ${policy.approver}`.toLowerCase().includes(query)) &&
      (!this.domainFilter || policy.domain === this.domainFilter) &&
      (!this.statusFilter || policy.active === (this.statusFilter === 'active')),
    );
  }
  domainFor(code: string): ApprovalDomain { return this.domains.find(domain => domain.code === code) ?? this.domains[0]; }
  ruleFor(policy: ApprovalPolicy): string {
    if (policy.mode === 'mandatory') return 'Every request requires approval';
    const domain = this.domainFor(policy.domain);
    return `${domain.thresholdLabel} ${Number.isFinite(policy.threshold) ? policy.threshold.toLocaleString() : '…'} ${domain.unit}`;
  }
  openEditor(policy?: ApprovalPolicy): void {
    this.draft = policy ? { ...policy, permissionIds: [...policy.permissionIds] } : { id: 0, name: '', domain: this.domainFilter || 'transfer', mode: 'mandatory', threshold: 0, approver: 'Organization Administrator', active: true, preventSelfApproval: true, permissionIds: [] };
    this.formError = '';
    this.permissionSearch = '';
    this.permissionNotice = '';
    this.cancelPermission();
  }
  closeEditor(): void { this.draft = null; this.formError = ''; this.cancelPermission(); }
  get filteredPermissions(): PolicyPermission[] {
    const query = this.permissionSearch.trim().toLowerCase();
    return this.permissions.filter(permission => `${permission.name} ${permission.code} ${permission.description}`.toLowerCase().includes(query));
  }
  permissionsFor(policy: ApprovalPolicy): PolicyPermission[] {
    return this.permissions.filter(permission => policy.permissionIds.includes(permission.id));
  }
  togglePermission(id: number): void {
    if (!this.draft) return;
    this.draft.permissionIds = this.draft.permissionIds.includes(id) ? this.draft.permissionIds.filter(selectedId => selectedId !== id) : [...this.draft.permissionIds, id];
    this.formError = '';
  }
  startPermission(): void {
    if (!this.draft) return;
    const code = (this.draft.name.trim() || this.draft.domain).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'policy';
    this.permissionDraft = { name: this.draft.name.trim() ? `Approve ${this.draft.name.trim()}` : 'Approve policy requests', code: `${code}:approve`, description: '' };
    this.permissionError = '';
    this.permissionNotice = '';
  }
  cancelPermission(): void { this.permissionDraft = null; this.permissionError = ''; }
  createPermission(): void {
    if (!this.permissionDraft || !this.draft) return;
    const name = this.permissionDraft.name.trim();
    const code = this.permissionDraft.code.trim().toLowerCase();
    if (!name || name.length > 120) { this.permissionError = 'Enter a permission name of up to 120 characters.'; return; }
    if (code.length > 120 || !/^[a-z0-9][a-z0-9_.-]*:[a-z0-9][a-z0-9_.-]*$/.test(code)) {
      this.permissionError = 'Use a permission code like purchase_orders:approve (up to 120 characters).'; return;
    }
    if (this.permissions.some(permission => permission.code.toLowerCase() === code)) { this.permissionError = 'This permission code already exists. Select the existing permission or use another code.'; return; }
    const permission = { id: Math.max(0, ...this.permissions.map(item => item.id)) + 1, name, code, description: this.permissionDraft.description.trim() };
    this.permissions = [...this.permissions, permission];
    this.draft.permissionIds = [...this.draft.permissionIds, permission.id];
    this.permissionNotice = `${permission.name} created and selected for this preview.`;
    this.permissionSearch = '';
    this.formError = '';
    this.cancelPermission();
  }
  savePolicy(): void {
    if (!this.draft) return;
    if (!this.draft.name.trim()) { this.formError = 'Enter a policy name.'; return; }
    if (this.permissionDraft) { this.formError = 'Create the new permission or cancel it before saving the policy.'; return; }
    if (!this.draft.permissionIds.length) { this.formError = 'Select at least one reviewer permission.'; return; }
    if (this.draft.mode === 'threshold' && (!Number.isFinite(this.draft.threshold) || this.draft.threshold < 0)) {
      this.formError = 'Enter a valid threshold of zero or greater.'; return;
    }
    const policy = { ...this.draft, name: this.draft.name.trim(), permissionIds: [...this.draft.permissionIds] };
    if (policy.id) this.policies = this.policies.map(existing => existing.id === policy.id ? policy : existing);
    else { policy.id = Math.max(0, ...this.policies.map(existing => existing.id)) + 1; this.policies = [...this.policies, policy]; }
    this.notice = `“${policy.name}” saved for this preview.`;
    this.closeEditor();
  }
  togglePolicy(policy: ApprovalPolicy): void {
    policy.active = !policy.active;
    this.notice = `“${policy.name}” ${policy.active ? 'enabled' : 'disabled'} for this preview.`;
  }
  clearFilters(): void { this.search = ''; this.domainFilter = ''; this.statusFilter = ''; }
}
