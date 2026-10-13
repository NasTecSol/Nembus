import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

type ApprovalMode = 'mandatory' | 'threshold';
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
}

@Component({
  selector: 'app-approval-policies',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './approval-policies.component.html',
  styleUrl: './approval-policies.component.scss',
})
export class ApprovalPoliciesComponent {
  readonly domains: ApprovalDomain[] = [
    { code: 'transfer', name: 'Transfer Requests', icon: 'fa-exchange-alt', description: 'Inter-store and warehouse stock movements', thresholdLabel: 'Requested quantity exceeds', unit: 'units', outcome: 'Stock can be reserved and dispatched.' },
    { code: 'purchase_order', name: 'Purchase Orders', icon: 'fa-shopping-cart', description: 'Vendor orders and financial commitments', thresholdLabel: 'Order total is at least', unit: 'SAR', outcome: 'The purchase order can be issued to the supplier.' },
    { code: 'goods_receipt', name: 'Goods Receipts', icon: 'fa-box-open', description: 'Dock receipts, damage, and delivery discrepancies', thresholdLabel: 'Discrepancy or damage rate exceeds', unit: '%', outcome: 'The receipt can be posted to inventory.' },
    { code: 'price_change', name: 'Price Changes', icon: 'fa-tags', description: 'Single and bulk product price adjustments', thresholdLabel: 'Absolute price change exceeds', unit: '%', outcome: 'Approved product prices can take effect.' },
    { code: 'oversell', name: 'Oversell Invoices', icon: 'fa-file-invoice', description: 'Sales exceeding available inventory', thresholdLabel: 'Shortage quantity exceeds', unit: 'units', outcome: 'The stock override can be applied to the sale.' },
  ];
  readonly approvers = ['Inventory Manager', 'Procurement Manager', 'Warehouse Supervisor', 'Pricing Manager', 'Sales Supervisor', 'Organization Administrator'];
  policies: ApprovalPolicy[] = [
    { id: 1, name: 'Stock transfer review', domain: 'transfer', mode: 'mandatory', threshold: 0, approver: 'Inventory Manager', active: true, preventSelfApproval: true },
    { id: 2, name: 'Purchase order spending limit', domain: 'purchase_order', mode: 'threshold', threshold: 500, approver: 'Procurement Manager', active: true, preventSelfApproval: true },
    { id: 3, name: 'Goods receipt verification', domain: 'goods_receipt', mode: 'mandatory', threshold: 0, approver: 'Warehouse Supervisor', active: true, preventSelfApproval: true },
    { id: 4, name: 'Product price protection', domain: 'price_change', mode: 'threshold', threshold: 10, approver: 'Pricing Manager', active: true, preventSelfApproval: true },
    { id: 5, name: 'Negative stock authorization', domain: 'oversell', mode: 'mandatory', threshold: 0, approver: 'Sales Supervisor', active: true, preventSelfApproval: true },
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
    return `${domain.thresholdLabel} ${policy.threshold.toLocaleString()} ${domain.unit}`;
  }
  openEditor(policy?: ApprovalPolicy): void {
    this.draft = policy ? { ...policy } : { id: 0, name: '', domain: this.domainFilter || 'transfer', mode: 'mandatory', threshold: 0, approver: 'Organization Administrator', active: true, preventSelfApproval: true };
    this.formError = '';
  }
  closeEditor(): void { this.draft = null; this.formError = ''; }
  savePolicy(): void {
    if (!this.draft) return;
    if (!this.draft.name.trim()) { this.formError = 'Enter a policy name.'; return; }
    if (this.draft.mode === 'threshold' && (!Number.isFinite(this.draft.threshold) || this.draft.threshold < 0)) {
      this.formError = 'Enter a valid threshold of zero or greater.'; return;
    }
    const policy = { ...this.draft, name: this.draft.name.trim() };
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
