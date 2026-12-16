import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ApprovalWorkspaceComponent } from './approval-workspace.component';
import { ApprovalPreviewService } from './approval-preview.service';
import { AuthService } from '../../../../core/services/auth.service';
import { ToastyService } from '../../../../core/services/toasty.service';
import { environment } from '../../../../../environments/environment';

describe('Pending approval API integration', () => {
  let component: ApprovalWorkspaceComponent;
  let http: HttpTestingController;
  let toastySpy: jasmine.SpyObj<ToastyService>;
  const url = `${environment.baseUrl}/api/approvals`;
  const record = (extra: Record<string, unknown> = {}) => ({
    id: 101,
    organization_id: 1,
    domain: 'goods_receipt_note',
    action: 'post',
    entity_type: 'goods_receipt_note',
    entity_id: '45',
    status: 'pending',
    requested_by: 12,
    required_permission: 'goods_receipt_notes:approve',
    summary: 'Post goods receipt note',
    payload: {},
    submission_notes: 'Please review this receipt.',
    decision_notes: null,
    reviewed_by: null,
    reviewed_at: null,
    metadata: {},
    created_at: '2026-10-15T10:30:00',
    updated_at: '2026-10-15T10:30:00',
    ...extra,
  });
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ApprovalWorkspaceComponent, TranslateModule.forRoot()],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            getDecodedToken: () => ({ user_id: 99, name: 'Reviewer' }),
          },
        },
        {
          provide: ToastyService,
          useValue: (toastySpy = jasmine.createSpyObj<ToastyService>(
            'ToastyService',
            ['success', 'error', 'info', 'warning'],
          )),
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    component = TestBed.runInInjectionContext(
      () =>
        new ApprovalWorkspaceComponent(
          TestBed.inject(ApprovalPreviewService),
          TestBed.inject(TranslateService),
          TestBed.inject(ToastyService),
        ),
    );
  });
  const flushUserLookups = () => {
    for (const req of http.match((r) => r.url.includes('/api/users/'))) {
      req.flush({});
    }
  };
  afterEach(() => {
    flushUserLookups();
    http.verify();
  });
  const load = (records = [record()]) => {
    component.ngOnInit();
    http.expectOne(url).flush(records);
    flushUserLookups();
  };

  it('maps the supplied bare-array response to the review screen without sample values', () => {
    load();
    expect(component.entries.length).toBe(1);
    const request = component.entries[0];
    expect(request.apiId).toBe(101);
    expect(request.title).toBe('Post goods receipt note');
    expect(request.reference).toBe('goods_receipt_note #45');
    expect(request.reason).toBe('Please review this receipt.');
    expect(request.reviewerRole).toBe('goods_receipt_notes:approve');
    expect(request.changes).toEqual([]);
    expect(component.domains).toEqual(['Goods Receipts']);
    expect(component.isPreview).toBeFalse();
    expect(component.currentUser).toBe('Reviewer');
  });

  it('uses fallback rows only for a successful empty list and keeps their actions local', () => {
    load([]);
    expect(component.usingFallback).toBeTrue();
    expect(component.entries.length).toBeGreaterThan(0);
    const reviewable = component.entries.find(
      (entry) => entry.requester !== component.preview.currentUser,
    )!;
    component.open(reviewable);
    component.decide('approved');
    http.expectNone((req) => req.method === 'POST');
    expect(component.notice).toBe('APPROVALS.APPROVED_NOTICE');
  });

  it('does not show fallback records after an HTTP failure', () => {
    component.ngOnInit();
    http
      .expectOne(url)
      .flush(
        { message: 'Access denied' },
        { status: 403, statusText: 'Forbidden' },
      );
    expect(component.entries).toEqual([]);
    expect(component.usingFallback).toBeFalse();
    expect(component.loading).toBeFalse();
    expect(component.loadError).toBe('Access denied');
  });

  it('posts approval notes to the numeric ID endpoint and updates only after success', () => {
    load();
    component.open(component.entries[0]);
    component.note = ' Reviewed and approved ';
    component.decide('approved');
    component.decide('approved');
    const post = http.expectOne(`${url}/101/approve`);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ notes: 'Reviewed and approved' });
    expect(component.selected?.status).toBe('pending');
    expect(component.saving).toBeTrue();
    post.flush({ statusCode: 200, message: 'Approved', data: null });
    expect(component.selected).toBeNull();
    expect(component.entries).toEqual([]);
    expect(component.usingFallback).toBeFalse();
    expect(toastySpy.success).toHaveBeenCalledWith('Approved');
    expect(component.saving).toBeFalse();
  });

  it('requires a rejection reason and posts it to the reject endpoint', () => {
    load();
    component.open(component.entries[0]);
    component.decide('rejected');
    http.expectNone(`${url}/101/reject`);
    expect(component.error).toContain('reason');
    component.note = ' Incorrect quantities ';
    component.decide('rejected');
    const post = http.expectOne(`${url}/101/reject`);
    expect(post.request.body).toEqual({ notes: 'Incorrect quantities' });
    post.flush({ data: { status: 'rejected' } });
    expect(toastySpy.success).toHaveBeenCalledWith(
      'APPROVALS.LIVE_REJECTED_NOTICE',
    );
    expect(component.entries).toEqual([]);
  });

  it('keeps the review and notes open if the decision fails', () => {
    load();
    component.open(component.entries[0]);
    component.note = 'Reviewed';
    component.decide('approved');
    component.back();
    expect(component.selected).not.toBeNull();
    http
      .expectOne(`${url}/101/approve`)
      .flush(
        { message: 'Permission required' },
        { status: 403, statusText: 'Forbidden' },
      );
    expect(component.selected?.status).toBe('pending');
    expect(component.note).toBe('Reviewed');
    expect(component.error).toBe('Permission required');
    expect(component.saving).toBeFalse();
    expect(component.notice).toBe('');
  });

  it('uses the authenticated user ID to prevent reviewing their own request', () => {
    load([record({ requested_by: 99 })]);
    component.open(component.entries[0]);
    expect(component.isOwnRequest(component.selected!)).toBeTrue();
    component.decide('approved');
    http.expectNone((req) => req.method === 'POST');
    expect(component.error).toContain('own request');
  });

  it('does not substitute fallback rows when a nonempty response has no pending requests', () => {
    load([record({ status: 'approved' })]);
    expect(component.entries).toEqual([]);
    expect(component.usingFallback).toBeFalse();
  });

  it('accepts a data envelope and displays actual payload fields for review', () => {
    component.ngOnInit();
    http
      .expectOne(url)
      .flush({
        data: [record({ payload: { quantity: 10, lines: [{ id: 1 }] } })],
      });
    flushUserLookups();
    expect(component.entries[0].changes).toEqual([
      { label: 'Quantity', current: '—', proposed: '10' },
    ]);
  });

  it('rejects a malformed list instead of showing samples', () => {
    component.ngOnInit();
    http.expectOne(url).flush({ data: {} });
    expect(component.loadError).toContain('invalid approval list');
    expect(component.entries).toEqual([]);
  });

  it('does not treat an application error in HTTP 200 as approval success', () => {
    load();
    component.open(component.entries[0]);
    component.decide('approved');
    http
      .expectOne(`${url}/101/approve`)
      .flush({ success: false, message: 'Already reviewed' });
    expect(component.selected?.status).toBe('pending');
    expect(component.error).toBe('Already reviewed');
  });

  it('loads and displays only current user requests in requests view', () => {
    component.view = 'requests';
    component.ngOnInit();
    http.expectOne(url).flush([
      record({ id: 101, requested_by: 12 }),
      record({ id: 102, requested_by: 99, status: 'approved' }),
    ]);
    flushUserLookups();
    expect(component.isPreview).toBeFalse();
    expect(component.entries.map((entry) => entry.apiId)).toEqual([102]);
  });

  it('renders the live listing and review controls', () => {
    const fixture = TestBed.createComponent(ApprovalWorkspaceComponent);
    fixture.detectChanges();
    http.expectOne(url).flush([record()]);
    flushUserLookups();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(
      'Post goods receipt note',
    );
    expect(fixture.nativeElement.querySelector('.preview-banner')).toBeNull();
    const openTrigger =
      fixture.nativeElement.querySelector('.clickable-row') ??
      fixture.nativeElement.querySelector('.card-open');
    expect(openTrigger).not.toBeNull();
    openTrigger.click();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelectorAll('.decision-actions button').length,
    ).toBe(2);
  });

  it('normalizes naive UTC timestamps from the API before local display', () => {
    component.view = 'history';
    component.ngOnInit();
    http.expectOne(url).flush([
      record({
        id: 105,
        status: 'approved',
        created_at: '2026-11-01T23:23:42.416427',
        reviewed_at: '2026-11-02T00:10:00.000000',
      }),
    ]);
    flushUserLookups();
    expect(component.entries[0].submitted).toBe('2026-11-01T23:23:42.416427Z');
    expect(component.entries[0].decided).toBe('2026-11-02T00:10:00.000000Z');
  });

  it('resolves requester and reviewer first and last names via GET /api/users/{id}', () => {
    component.view = 'history';
    component.ngOnInit();
    http.expectOne(url).flush([
      record({
        id: 106,
        status: 'approved',
        requested_by: 12,
        reviewed_by: 99,
      }),
    ]);
    http
      .expectOne(`${environment.baseUrl}/api/users/12`)
      .flush({ data: { first_name: 'Adil', last_name: 'Farooq' } });
    http
      .expectOne(`${environment.baseUrl}/api/users/99`)
      .flush({ first_name: 'Sara', last_name: 'Ahmed' });
    expect(component.entries[0].requester).toBe('Adil Farooq');
    expect(component.entries[0].reviewer).toBe('Sara Ahmed');
  });

  it('builds domainCards with all domains and toggles domainFilter on click', () => {
    load([
      record({ id: 101, domain: 'catalog' }),
      record({ id: 102, domain: 'catalog' }),
      record({ id: 103, domain: 'goods_receipt_note' }),
    ]);
    expect(component.domainCards.length).toBe(7);
    expect(component.domainCards.find((c) => c.domain === 'catalog')).toEqual({
      domain: 'catalog',
      label: 'APPROVALS.CATALOG',
      count: 2,
      icon: 'fa-tags',
    });
    expect(
      component.domainCards.find((c) => c.domain === 'Goods Receipts')?.count,
    ).toBe(1);
    expect(
      component.domainCards.find((c) => c.domain === 'sap_invoice')?.count,
    ).toBe(0);
    component.selectDomain('catalog');
    expect(component.domainFilter).toBe('catalog');
    expect(component.filteredEntries.length).toBe(2);
    component.selectDomain('catalog');
    expect(component.domainFilter).toBe('');
  });

  it('toggles approved status filter and resets filters via summary metrics', () => {
    component.view = 'history';
    load([
      record({ id: 101, status: 'approved', domain: 'catalog' }),
      record({ id: 102, status: 'rejected', domain: 'sap_invoice' }),
    ]);
    component.selectDomain('catalog');
    component.selectMetric('approved');
    expect(component.statusFilter).toBe('approved');
    expect(component.isMetricActive('approved')).toBeTrue();
    expect(component.filteredEntries.map((e) => e.apiId)).toEqual([101]);
    component.selectMetric();
    expect(component.domainFilter).toBe('');
    expect(component.statusFilter).toBe('');
    expect(component.isMetricActive()).toBeTrue();
  });
});
