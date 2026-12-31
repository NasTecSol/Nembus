import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ApiApprovalPolicy,
  ApprovalPolicyService,
  toApprovalPolicyPayload,
} from '../../../../core/services/approval-policy.service';
import { TranslateService } from '@ngx-translate/core';
import {
  ApprovalTranslatePipe,
  approvalTranslationKey,
} from '../approvals/approval-translate.pipe';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

type ApprovalMode = 'mandatory' | 'threshold';
type CustomRuleType = 'number' | 'boolean' | 'text';
interface CustomRuleRow {
  key: string;
  type: CustomRuleType;
  value: number | boolean | string;
}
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
  action?: string;
  rules?: PolicyRule[];
}
interface PolicyRule {
  key: string;
  label: string;
  type: 'number' | 'boolean';
  defaultValue: number | boolean;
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
  action: string;
  requiredPermission: string;
  requiresApproval: boolean;
  rules: Record<string, unknown>;
}

@Component({
  selector: 'app-approval-policies',
  standalone: true,
  imports: [ApprovalTranslatePipe, CommonModule, FormsModule],
  templateUrl: './approval-policies.component.html',
  styleUrl: './approval-policies.component.scss',
})
export class ApprovalPoliciesComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  constructor(
    private readonly translate: TranslateService,
    private readonly policyApi: ApprovalPolicyService,
  ) {}
  loading = false;
  loadError = '';
  saving = false;
  saveError = '';
  pendingDelete: ApprovalPolicy | null = null;
  rulesJson = '{}';
  customRuleRows: CustomRuleRow[] = [];
  private editorDomain = '';
  private domainRuleDrafts = new Map<string, string>();
  private localized(value: string): string {
    return this.translate.instant(approvalTranslationKey(value));
  }
  noticeParams: Record<string, string> = {};
  permissionNoticeParams: Record<string, string> = {};
  permissions: PolicyPermission[] = [
    {
      id: 1,
      name: 'Approve stock transfers',
      code: 'transfers:approve',
      description: 'Review and approve inter-store or warehouse transfers.',
    },
    {
      id: 2,
      name: 'Approve purchase orders',
      code: 'purchase_orders:approve',
      description: 'Review vendor orders and spending commitments.',
    },
    {
      id: 3,
      name: 'Approve goods receipts',
      code: 'goods_receipt_notes:approve',
      description: 'Review receipts before inventory posting.',
    },
    {
      id: 4,
      name: 'Approve price changes',
      code: 'price_changes:approve',
      description: 'Authorize single and bulk price adjustments.',
    },
    {
      id: 5,
      name: 'Approve oversell invoices',
      code: 'oversell:approve',
      description: 'Authorize sales requiring a stock override.',
    },
    {
      id: 6,
      name: 'Manage organization approvals',
      code: 'organizations:manage',
      description: 'Manage organization approval configuration.',
    },
  ];
  permissionSearch = '';
  permissionDraft: Omit<PolicyPermission, 'id'> | null = null;
  permissionError = '';
  permissionNotice = '';
  readonly domains: ApprovalDomain[] = [
    {
      code: 'catalog',
      name: 'APPROVALS.CATALOG',
      icon: 'fa-tags',
      description: 'APPROVALS.CATALOG_DESCRIPTION',
      thresholdLabel: 'Absolute price change exceeds',
      unit: '%',
      outcome: 'Approved product prices can take effect.',
      action: 'price_change',
      rules: [
        {
          key: 'cost_increase_threshold_pct',
          label: 'APPROVALS.COST_INCREASE_THRESHOLD_PCT',
          type: 'number',
          defaultValue: 10,
        },
        {
          key: 'below_cost_requires_approval',
          label: 'APPROVALS.BELOW_COST_REQUIRES_APPROVAL',
          type: 'boolean',
          defaultValue: true,
        },
        {
          key: 'price_drop_requires_approval',
          label: 'APPROVALS.PRICE_DROP_REQUIRES_APPROVAL',
          type: 'boolean',
          defaultValue: true,
        },
      ],
    },
    {
      code: 'sap_invoice',
      name: 'APPROVALS.SAP_INVOICE',
      icon: 'fa-file-invoice',
      description: 'APPROVALS.SAP_INVOICE_DESCRIPTION',
      thresholdLabel: 'Shortage quantity exceeds',
      unit: 'units',
      outcome: 'The stock override can be applied to the sale.',
      action: 'stock_hold',
      rules: [
        {
          key: 'hold_on_zero_stock',
          label: 'APPROVALS.HOLD_ON_ZERO_STOCK',
          type: 'boolean',
          defaultValue: true,
        },
        {
          key: 'allow_manual_reverify',
          label: 'APPROVALS.ALLOW_MANUAL_REVERIFY',
          type: 'boolean',
          defaultValue: true,
        },
        {
          key: 'allow_adjustment_force',
          label: 'APPROVALS.ALLOW_ADJUSTMENT_FORCE',
          type: 'boolean',
          defaultValue: true,
        },
      ],
    },
    {
      code: 'transfer',
      name: 'Transfer Requests',
      icon: 'fa-exchange-alt',
      description: 'Inter-store and warehouse stock movements',
      thresholdLabel: 'Requested quantity exceeds',
      unit: 'units',
      outcome: 'Stock can be reserved and dispatched.',
    },
    {
      code: 'purchase_order',
      name: 'Purchase Orders',
      icon: 'fa-shopping-cart',
      description: 'Vendor orders and financial commitments',
      thresholdLabel: 'Order total is at least',
      unit: 'SAR',
      outcome: 'The purchase order can be issued to the supplier.',
    },
    {
      code: 'goods_receipt',
      name: 'Goods Receipts',
      icon: 'fa-box-open',
      description: 'Dock receipts, damage, and delivery discrepancies',
      thresholdLabel: 'Discrepancy or damage rate exceeds',
      unit: '%',
      outcome: 'The receipt can be posted to inventory.',
    },
    {
      code: 'price_change',
      name: 'Price Changes',
      icon: 'fa-tags',
      description: 'Single and bulk product price adjustments',
      thresholdLabel: 'Absolute price change exceeds',
      unit: '%',
      outcome: 'Approved product prices can take effect.',
    },
    {
      code: 'oversell',
      name: 'Oversell Invoices',
      icon: 'fa-file-invoice',
      description: 'Sales exceeding available inventory',
      thresholdLabel: 'Shortage quantity exceeds',
      unit: 'units',
      outcome: 'The stock override can be applied to the sale.',
    },
  ];
  readonly approvers = [
    'Inventory Manager',
    'Procurement Manager',
    'Warehouse Supervisor',
    'Pricing Manager',
    'Sales Supervisor',
    'Organization Administrator',
  ];
  policies: ApprovalPolicy[] = [];
  search = '';
  domainFilter = '';
  statusFilter = '';
  draft: ApprovalPolicy | null = null;
  formError = '';
  notice = '';

  ngOnInit(): void {
    this.loadPolicies();
  }

  loadPolicies(): void {
    if (this.loading) return;
    this.loading = true;
    this.loadError = '';
    this.policyApi
      .list()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          this.loading = false;
        }),
      )
      .subscribe({
        next: (rows) => {
          this.policies = rows.map((row, index) =>
            this.mapApiPolicy(row, index),
          );
        },
        error: (error: HttpErrorResponse) => {
          this.loadError =
            typeof error.error?.message === 'string'
              ? error.error.message
              : 'APPROVALS.POLICY_LOAD_FAILED';
        },
      });
  }

  private mapApiPolicy(row: ApiApprovalPolicy, index: number): ApprovalPolicy {
    const requiredPermission = (row.required_permission ?? '').trim();
    const matchedPermission = this.permissions.find(
      (item) => item.code === requiredPermission,
    );
    return {
      id: typeof row.id === 'number' && row.id > 0 ? row.id : index + 1,
      name: '',
      domain: (row.domain ?? '').trim(),
      mode: 'mandatory',
      threshold: 0,
      approver: 'Organization Administrator',
      active: Boolean(row.is_enabled),
      preventSelfApproval: true,
      permissionIds: matchedPermission ? [matchedPermission.id] : [],
      action: (row.action ?? '').trim(),
      requiredPermission,
      requiresApproval: Boolean(row.requires_approval),
      rules:
        row.rules && typeof row.rules === 'object' && !Array.isArray(row.rules)
          ? { ...row.rules }
          : {},
    };
  }

  get activeCount(): number {
    return this.policies.filter((policy) => policy.active).length;
  }
  get mandatoryCount(): number {
    return this.policies.filter(
      (policy) => policy.active && policy.requiresApproval,
    ).length;
  }
  get approvalBypassCount(): number {
    return this.policies.filter(
      (policy) => policy.active && !policy.requiresApproval,
    ).length;
  }
  get hasActiveFilters(): boolean {
    return Boolean(this.search.trim() || this.domainFilter || this.statusFilter);
  }
  get filteredPolicies(): ApprovalPolicy[] {
    const query = this.search.trim().toLowerCase();
    return this.policies.filter(
      (policy) =>
        (!query ||
          `${policy.name} ${policy.domain} ${policy.action} ${policy.requiredPermission} ${this.localized(policy.name)} ${this.localized(this.domainFor(policy.domain).name)}`
            .toLowerCase()
            .includes(query)) &&
        (!this.domainFilter || policy.domain === this.domainFilter) &&
        (!this.statusFilter ||
          policy.active === (this.statusFilter === 'active')),
    );
  }
  domainFor(code: string): ApprovalDomain {
    const domainCodes: Record<string, string> = {
      goods_receipt_note: 'goods_receipt',
      goods_receipt_notes: 'goods_receipt',
      purchase_orders: 'purchase_order',
      transfer_request: 'transfer',
      transfer_requests: 'transfer',
      price_changes: 'price_change',
      oversell_invoice: 'oversell',
    };
    const mappedCode = domainCodes[code] ?? code;
    return (
      this.domains.find((domain) => domain.code === mappedCode) ?? {
        ...this.domains.find((domain) => domain.code === 'transfer')!,
        code,
        name: code,
        description: '',
        outcome: '',
        action: undefined,
        rules: undefined,
      }
    );
  }
  ruleChips(policy: ApprovalPolicy): string[] {
    const domainRules = this.domainFor(policy.domain).rules ?? [];
    return Object.entries(policy.rules ?? {})
      .map(([key, value]) => {
        const def = domainRules.find((r) => r.key === key);
        const label = def ? this.localized(def.label) : key;
        const formattedValue =
          typeof value === 'object' && value !== null
            ? (JSON.stringify(value) ?? String(value))
            : String(value);
        const unit =
          typeof value === 'number' && key.endsWith('_pct') ? '%' : '';
        return `${label}: ${formattedValue}${unit}`;
      });
  }
  ruleFor(policy: ApprovalPolicy): string {
    if (!policy.requiresApproval) {
      return this.localized('APPROVALS.APPROVAL_NOT_REQUIRED');
    }
    const chips = this.ruleChips(policy);
    return chips.length
      ? chips.join(' · ')
      : this.localized('Every request requires approval');
  }
  openEditor(policy?: ApprovalPolicy): void {
    if (this.saving) return;
    this.draft = policy
      ? {
          ...policy,
          permissionIds: [...policy.permissionIds],
          rules: { ...policy.rules },
        }
      : {
          id: 0,
          name: '',
          domain: this.domainFilter || '',
          mode: 'mandatory',
          threshold: 0,
          approver: 'Organization Administrator',
          active: true,
          preventSelfApproval: true,
          permissionIds: [],
          action: 'post',
          requiredPermission: '',
          requiresApproval: true,
          rules: {},
        };
    this.rulesJson = JSON.stringify(this.draft.rules, null, 2);
    this.syncCustomRuleRows(this.draft.rules);
    this.domainRuleDrafts.clear();
    this.editorDomain = this.draft.domain.trim();
    if (!policy)
      this.draft.action = this.domainFor(this.editorDomain).action ?? 'post';
    this.initializeDomainRules();
    this.saveError = '';
    this.formError = '';
    this.permissionSearch = '';
    this.permissionNotice = '';
    this.cancelPermission();
  }
  closeEditor(): void {
    if (this.saving) return;
    this.draft = null;
    this.formError = '';
    this.cancelPermission();
  }
  get domainRules(): PolicyRule[] {
    return this.domainFor(this.draft?.domain.trim() ?? '').rules ?? [];
  }
  changeDomain(code: string): void {
    if (!this.draft || this.saving || this.draft.id) return;
    const domain = code.trim();
    if (domain === this.editorDomain) return;
    this.domainRuleDrafts.set(
      this.editorDomain,
      this.domainFor(this.editorDomain).rules
        ? JSON.stringify(this.draft.rules)
        : this.rulesJson,
    );
    const previousAction = this.domainFor(this.editorDomain).action;
    this.editorDomain = domain;
    this.draft.threshold = 0;
    const suggestedAction = this.domainFor(domain).action;
    if (suggestedAction) this.draft.action = suggestedAction;
    else if (previousAction === this.draft.action) this.draft.action = 'post';
    this.rulesJson = this.domainRuleDrafts.get(domain) ?? '{}';
    this.initializeDomainRules();
    if (!this.domainRules.length) {
      try {
        this.syncCustomRuleRows(
          JSON.parse(this.rulesJson) as Record<string, unknown>,
        );
      } catch {
        this.customRuleRows = [];
      }
    }
    this.formError = '';
  }
  addCustomRule(): void {
    this.customRuleRows = [
      ...this.customRuleRows,
      { key: '', type: 'number', value: 0 },
    ];
    this.syncRulesJsonFromRows();
  }
  removeCustomRule(index: number): void {
    this.customRuleRows = this.customRuleRows.filter((_, i) => i !== index);
    this.syncRulesJsonFromRows();
  }
  changeCustomRuleType(row: CustomRuleRow, type: CustomRuleType): void {
    row.type = type;
    row.value = type === 'boolean' ? true : type === 'number' ? 0 : '';
    this.syncRulesJsonFromRows();
  }
  syncRulesJsonFromRows(): void {
    const obj: Record<string, unknown> = {};
    for (const row of this.customRuleRows) {
      const key = row.key.trim();
      if (!key) continue;
      obj[key] =
        row.type === 'number'
          ? Number(row.value)
          : row.type === 'boolean'
            ? Boolean(row.value)
            : String(row.value);
    }
    this.rulesJson = JSON.stringify(obj, null, 2);
  }
  private syncCustomRuleRows(rules: Record<string, unknown>): void {
    this.customRuleRows = Object.entries(rules ?? {}).map(([key, value]) => {
      if (typeof value === 'boolean') return { key, type: 'boolean', value };
      if (typeof value === 'number') return { key, type: 'number', value };
      return {
        key,
        type: 'text',
        value: typeof value === 'string' ? value : JSON.stringify(value),
      };
    });
  }
  private initializeDomainRules(): void {
    if (!this.draft || !this.domainRules.length) return;
    const rules = JSON.parse(this.rulesJson) as Record<string, unknown>;
    this.draft.rules = { ...rules };
    for (const rule of this.domainRules) {
      if (!(rule.key in this.draft.rules))
        this.draft.rules[rule.key] = rule.defaultValue;
    }
  }
  get filteredPermissions(): PolicyPermission[] {
    const query = this.permissionSearch.trim().toLowerCase();
    return this.permissions.filter((permission) =>
      `${permission.name} ${this.localized(permission.name)} ${permission.code} ${this.localized(permission.description)}`
        .toLowerCase()
        .includes(query),
    );
  }
  permissionsFor(policy: ApprovalPolicy): PolicyPermission[] {
    return this.permissions.filter((permission) =>
      policy.permissionIds.includes(permission.id),
    );
  }
  togglePermission(id: number): void {
    if (!this.draft || this.saving) return;
    const permission = this.permissions.find((item) => item.id === id);
    if (!permission) return;
    const selected = this.draft.requiredPermission === permission.code;
    this.draft.requiredPermission = selected ? '' : permission.code;
    this.draft.permissionIds = selected ? [] : [id];
    this.formError = '';
  }
  updateRequiredPermission(code: string): void {
    if (!this.draft) return;
    const permission = this.permissions.find(
      (item) => item.code === code.trim(),
    );
    this.draft.permissionIds = permission ? [permission.id] : [];
  }
  startPermission(): void {
    if (!this.draft) return;
    const code =
      (this.draft.name.trim() || this.draft.domain)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'policy';
    this.permissionDraft = {
      name: this.draft.name.trim()
        ? this.translate.instant('APPROVALS.APPROVE_NAMED_POLICY', {
            name: this.localized(this.draft.name.trim()),
          })
        : this.localized('Approve policy requests'),
      code: `${code}:approve`,
      description: '',
    };
    this.permissionError = '';
    this.permissionNotice = '';
  }
  cancelPermission(): void {
    this.permissionDraft = null;
    this.permissionError = '';
  }
  createPermission(): void {
    if (!this.permissionDraft || !this.draft) return;
    const name = this.permissionDraft.name.trim();
    const code = this.permissionDraft.code.trim().toLowerCase();
    if (!name || name.length > 120) {
      this.permissionError = 'Enter a permission name of up to 120 characters.';
      return;
    }
    if (
      code.length > 120 ||
      !/^[a-z0-9][a-z0-9_.-]*:[a-z0-9][a-z0-9_.-]*$/.test(code)
    ) {
      this.permissionError =
        'Use a permission code like purchase_orders:approve (up to 120 characters).';
      return;
    }
    if (
      this.permissions.some(
        (permission) => permission.code.toLowerCase() === code,
      )
    ) {
      this.permissionError =
        'This permission code already exists. Select the existing permission or use another code.';
      return;
    }
    const permission = {
      id: Math.max(0, ...this.permissions.map((item) => item.id)) + 1,
      name,
      code,
      description: this.permissionDraft.description.trim(),
    };
    this.permissions = [...this.permissions, permission];
    this.draft.permissionIds = [permission.id];
    this.draft.requiredPermission = permission.code;
    this.permissionNotice = 'APPROVALS.PERMISSION_CREATED';
    this.permissionNoticeParams = { name: permission.name };
    this.permissionSearch = '';
    this.formError = '';
    this.cancelPermission();
  }
  savePolicy(): void {
    if (!this.draft || this.saving) return;
    this.formError = '';
    this.saveError = '';
    if (!this.draft.domain.trim() || !this.draft.action.trim()) {
      this.formError = 'APPROVALS.DOMAIN_ACTION_REQUIRED';
      return;
    }
    if (!this.draft.requiredPermission.trim()) {
      this.formError = 'APPROVALS.REQUIRED_PERMISSION_ERROR';
      return;
    }
    if (this.permissionDraft) {
      this.formError =
        'Create the new permission or cancel it before saving the policy.';
      return;
    }
    let rules: unknown;
    try {
      rules = this.domainRules.length
        ? { ...this.draft.rules }
        : JSON.parse(this.rulesJson);
    } catch {
      this.formError = 'APPROVALS.RULES_OBJECT_ERROR';
      return;
    }
    if (!rules || typeof rules !== 'object' || Array.isArray(rules)) {
      this.formError = 'APPROVALS.RULES_OBJECT_ERROR';
      return;
    }
    for (const rule of this.domainRules) {
      const value = (rules as Record<string, unknown>)[rule.key];
      if (
        rule.type === 'number'
          ? typeof value !== 'number' || !Number.isFinite(value) || value < 0
          : typeof value !== 'boolean'
      ) {
        this.formError = 'APPROVALS.DOMAIN_RULES_ERROR';
        return;
      }
    }
    const policy: ApprovalPolicy = {
      ...this.draft,
      domain: this.draft.domain.trim(),
      action: this.draft.action.trim(),
      name: this.draft.name.trim(),
      requiredPermission: this.draft.requiredPermission.trim(),
      permissionIds: [...this.draft.permissionIds],
      rules: rules as Record<string, unknown>,
    };
    this.persistPolicy(policy, () => this.closeEditor());
  }
  togglePolicy(policy: ApprovalPolicy): void {
    if (this.saving) return;
    this.persistPolicy({ ...policy, active: !policy.active });
  }
  confirmDelete(policy: ApprovalPolicy): void {
    if (this.saving || this.loading) return;
    this.pendingDelete = policy;
  }
  cancelDelete(): void {
    if (this.saving) return;
    this.pendingDelete = null;
  }
  deletePolicy(policy: ApprovalPolicy): void {
    if (this.saving || this.loading) return;
    this.saving = true;
    this.saveError = '';
    this.notice = '';
    this.policyApi
      .delete(policy.domain, policy.action)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          this.saving = false;
        }),
      )
      .subscribe({
        next: () => {
          this.policies = this.policies.filter((item) => item.id !== policy.id);
          if (this.draft?.id === policy.id) this.draft = null;
          this.pendingDelete = null;
        },
        error: (error: HttpErrorResponse) => {
          this.saveError =
            typeof error.error?.message === 'string'
              ? error.error.message
              : 'APPROVALS.POLICY_DELETE_FAILED';
        },
      });
  }
  private persistPolicy(policy: ApprovalPolicy, afterSave?: () => void): void {
    this.saving = true;
    this.saveError = '';
    this.notice = '';
    this.policyApi
      .save(policy.domain, toApprovalPolicyPayload(policy))
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          this.saving = false;
        }),
      )
      .subscribe({
        next: () => {
          const existing = this.policies.find(
            (item) =>
              (policy.id && item.id === policy.id) ||
              (item.domain === policy.domain && item.action === policy.action),
          );
          const saved = {
            ...policy,
            id:
              existing?.id ??
              Math.max(0, ...this.policies.map((item) => item.id)) + 1,
          };
          this.policies = existing
            ? this.policies.map((item) => (item.id === saved.id ? saved : item))
            : [...this.policies, saved];
          this.notice = 'APPROVALS.POLICY_SAVED_API';
          this.noticeParams = {
            name: saved.name
              ? this.localized(saved.name)
              : this.localized(this.domainFor(saved.domain).name),
          };
          this.saving = false;
          afterSave?.();
        },
        error: (error: HttpErrorResponse) => {
          this.saveError =
            typeof error.error?.message === 'string'
              ? error.error.message
              : 'APPROVALS.POLICY_SAVE_FAILED';
        },
      });
  }
  clearFilters(): void {
    this.search = '';
    this.domainFilter = '';
    this.statusFilter = '';
  }
}
