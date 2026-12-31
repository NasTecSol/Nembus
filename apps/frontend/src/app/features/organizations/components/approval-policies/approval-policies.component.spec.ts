import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TranslateService } from '@ngx-translate/core';
import { ApprovalPoliciesComponent } from './approval-policies.component';
import { ApprovalPolicyService } from '../../../../core/services/approval-policy.service';
import { environment } from '../../../../../environments/environment';

describe('Approval policy API integration', () => {
  let component: ApprovalPoliciesComponent;
  let http: HttpTestingController;
  const url = `${environment.baseUrl}/api/approvals/policies/goods_receipt_notes`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    component = TestBed.runInInjectionContext(
      () =>
        new ApprovalPoliciesComponent(
          { instant: (key: string) => key } as TranslateService,
          TestBed.inject(ApprovalPolicyService),
        ),
    );
    component.openEditor();
    component.draft!.domain = 'goods_receipt_notes';
    component.togglePermission(3);
  });

  afterEach(() => http.verify());

  function selectDomain(domain: string): void {
    component.draft!.domain = domain;
    component.changeDomain(domain);
  }

  it('saves user-entered catalog rules, including false flags and a zero threshold', () => {
    selectDomain('catalog');
    expect(component.draft!.action).toBe('price_change');
    expect(component.draft!.rules).toEqual({
      cost_increase_threshold_pct: 10,
      below_cost_requires_approval: true,
      price_drop_requires_approval: true,
    });
    Object.assign(component.draft!.rules, {
      cost_increase_threshold_pct: 0,
      below_cost_requires_approval: false,
      price_drop_requires_approval: false,
    });
    component.savePolicy();
    const request = http.expectOne(
      `${environment.baseUrl}/api/approvals/policies/catalog`,
    );
    expect(request.request.body.action).toBe('price_change');
    expect(request.request.body.rules).toEqual(component.draft!.rules);
    request.flush({});
    component.openEditor(component.policies[0]);
    expect(component.draft!.rules['cost_increase_threshold_pct']).toBe(0);
    expect(component.draft!.rules['below_cost_requires_approval']).toBeFalse();
    component.draft!.rules['below_cost_requires_approval'] = true;
    component.closeEditor();
    expect(
      component.policies[0].rules['below_cost_requires_approval'],
    ).toBeFalse();
  });

  it('switches domain rules and actions without losing edits or mixing rule keys', () => {
    selectDomain('catalog');
    component.draft!.rules['cost_increase_threshold_pct'] = 25;
    selectDomain('sap_invoice');
    expect(component.draft!.action).toBe('stock_hold');
    expect(component.draft!.rules).toEqual({
      hold_on_zero_stock: true,
      allow_manual_reverify: true,
      allow_adjustment_force: true,
    });
    component.draft!.rules['allow_manual_reverify'] = false;
    selectDomain('catalog');
    expect(component.draft!.rules['cost_increase_threshold_pct']).toBe(25);
    selectDomain('sap_invoice');
    component.savePolicy();
    const request = http.expectOne(
      `${environment.baseUrl}/api/approvals/policies/sap_invoice`,
    );
    expect(request.request.body.action).toBe('stock_hold');
    expect(request.request.body.rules).toEqual({
      hold_on_zero_stock: true,
      allow_manual_reverify: false,
      allow_adjustment_force: true,
    });
    request.flush({});
  });

  it('rejects missing or invalid catalog thresholds before saving', () => {
    selectDomain('catalog');
    for (const value of [null, -1, NaN, Infinity, '10']) {
      component.draft!.rules['cost_increase_threshold_pct'] = value;
      component.savePolicy();
      expect(component.formError).toBe('APPROVALS.DOMAIN_RULES_ERROR');
    }
    http.expectNone(`${environment.baseUrl}/api/approvals/policies/catalog`);
  });

  it('initializes rules for a filtered domain and preserves additional saved keys on edit', () => {
    component.domainFilter = 'catalog';
    component.openEditor();
    expect(component.draft!.action).toBe('price_change');
    expect(component.draft!.rules['cost_increase_threshold_pct']).toBe(10);
    component.draft!.requiredPermission = 'price_changes:approve';
    component.draft!.rules['future_rule'] = { limit: 5 };
    component.savePolicy();
    http
      .expectOne(`${environment.baseUrl}/api/approvals/policies/catalog`)
      .flush({});
    component.openEditor(component.policies[0]);
    expect(component.draft!.rules['future_rule']).toEqual({ limit: 5 });
  });

  it('sends exactly the documented payload and waits for success before adding a row', () => {
    component.draft!.name = 'Local display name';
    component.draft!.mode = 'threshold';
    component.draft!.threshold = 500;
    component.draft!.preventSelfApproval = false;
    component.savePolicy();
    component.savePolicy(); // A second click must not send another PUT.
    const request = http.expectOne(url);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      action: 'post',
      is_enabled: true,
      required_permission: 'goods_receipt_notes:approve',
      requires_approval: true,
      rules: {},
    });
    expect(component.saving).toBeTrue();
    expect(component.policies.length).toBe(0);
    request.flush({ data: {} });
    expect(component.policies.length).toBe(1);
    expect(component.draft).toBeNull();
    expect(component.saving).toBeFalse();
  });

  it('supports false flags, custom action/permission, and nested rules without requiring a local name', () => {
    Object.assign(component.draft!, {
      action: ' issue ',
      active: false,
      requiresApproval: false,
      requiredPermission: ' custom:approve ',
    });
    component.rulesJson = '{"amount":{"minimum":500},"locations":[1,2]}';
    component.savePolicy();
    const request = http.expectOne(url);
    expect(request.request.body).toEqual({
      action: 'issue',
      is_enabled: false,
      required_permission: 'custom:approve',
      requires_approval: false,
      rules: { amount: { minimum: 500 }, locations: [1, 2] },
    });
    request.flush(null); // No response envelope is required for a successful PUT.
    expect(component.policies.length).toBe(1);
  });

  it('rejects invalid JSON and non-object rules without sending a request', () => {
    for (const rules of ['{broken', '[]', 'null', 'true', '5', '"text"']) {
      component.rulesJson = rules;
      component.savePolicy();
      expect(component.formError).toBe('APPROVALS.RULES_OBJECT_ERROR');
    }
    http.expectNone(url);
  });

  it('keeps the draft and lets the user retry after a server failure', () => {
    component.savePolicy();
    http
      .expectOne(url)
      .flush(
        { message: 'Permission not found' },
        { status: 400, statusText: 'Bad Request' },
      );
    expect(component.saveError).toBe('Permission not found');
    expect(component.draft).not.toBeNull();
    expect(component.policies.length).toBe(0);
    expect(component.saving).toBeFalse();
    component.savePolicy();
    http.expectOne(url).flush({});
    expect(component.policies.length).toBe(1);
    expect(component.saveError).toBe('');
  });

  it('keeps the saved enabled state if a status update fails', () => {
    component.savePolicy();
    http.expectOne(url).flush({});
    component.togglePolicy(component.policies[0]);
    const request = http.expectOne(url);
    expect(request.request.body.is_enabled).toBeFalse();
    expect(component.policies[0].active).toBeTrue();
    request.flush({}, { status: 500, statusText: 'Server Error' });
    expect(component.policies[0].active).toBeTrue();
    expect(component.saving).toBeFalse();
  });

  it('displays API domain, action, and every returned rule value', () => {
    component.loadPolicies();
    http.expectOne(`${environment.baseUrl}/api/approvals/policies`).flush({
      data: [
        {
          id: 8,
          domain: 'goods_receipt_notes',
          action: 'submit_receipt',
          is_enabled: true,
          requires_approval: false,
          required_permission: '',
          rules: {
            cost_increase_threshold_pct: 0,
            below_cost_requires_approval: false,
            price_drop_requires_approval: true,
            custom_rule: { minimum: 10 },
          },
        },
      ],
    });

    expect(component.domainFor(component.policies[0].domain).name).toBe(
      'Goods Receipts',
    );
    expect(component.policies[0].action).toBe('submit_receipt');
    expect(component.ruleChips(component.policies[0])).toEqual([
      'cost_increase_threshold_pct: 0%',
      'below_cost_requires_approval: false',
      'price_drop_requires_approval: true',
      'custom_rule: {"minimum":10}',
    ]);
  });

  it('replaces a permission selection and updates the same policy when edited', () => {
    component.togglePermission(2);
    expect(component.draft!.permissionIds).toEqual([2]);
    expect(component.draft!.requiredPermission).toBe('purchase_orders:approve');
    component.savePolicy();
    http.expectOne(url).flush({});
    component.openEditor(component.policies[0]);
    component.rulesJson = '{"limit":10}';
    component.savePolicy();
    http.expectOne(url).flush({});
    expect(component.policies.length).toBe(1);
    expect(component.policies[0].rules).toEqual({ limit: 10 });
  });

  it('confirms before deleting a policy and sends DELETE on confirm', () => {
    localStorage.setItem('tenantId', 'tenant-123');
    component.savePolicy();
    http.expectOne(url).flush({});
    const policy = component.policies[0];
    component.confirmDelete(policy);
    expect(component.pendingDelete).toBe(policy);
    component.cancelDelete();
    expect(component.pendingDelete).toBeNull();
    component.confirmDelete(policy);
    component.deletePolicy(policy);
    const request = http.expectOne(`${url}?action=post`);
    expect(request.request.method).toBe('DELETE');
    expect(request.request.headers.get('x-tenant-id')).toBe('tenant-123');
    request.flush({});
    expect(component.policies).toEqual([]);
    expect(component.pendingDelete).toBeNull();
    expect(component.saving).toBeFalse();
    localStorage.removeItem('tenantId');
  });

  it('builds dynamic custom rules via add/edit/remove and syncs rulesJson', () => {
    component.addCustomRule();
    component.customRuleRows[0].key = 'min_amount';
    component.customRuleRows[0].value = 250;
    component.syncRulesJsonFromRows();
    component.addCustomRule();
    component.customRuleRows[1].key = 'require_manager';
    component.changeCustomRuleType(component.customRuleRows[1], 'boolean');
    component.savePolicy();
    const request = http.expectOne(url);
    expect(request.request.body.rules).toEqual({
      min_amount: 250,
      require_manager: true,
    });
    request.flush({});
    component.openEditor(component.policies[0]);
    expect(component.customRuleRows).toEqual([
      { key: 'min_amount', type: 'number', value: 250 },
      { key: 'require_manager', type: 'boolean', value: true },
    ]);
    component.removeCustomRule(0);
    expect(JSON.parse(component.rulesJson)).toEqual({ require_manager: true });
  });
});
