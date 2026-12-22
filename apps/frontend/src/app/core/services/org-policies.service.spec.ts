import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { OrgPoliciesService } from './org-policies.service';

describe('OrgPoliciesService', () => {
  let service: OrgPoliciesService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), OrgPoliciesService],
    });
    service = TestBed.inject(OrgPoliciesService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('lists and patches organization policies at /api/organizations/:id/policies', () => {
    service.listPolicies(3).subscribe();
    const getReq = httpMock.expectOne((req) => req.url.endsWith('/api/organizations/3/policies'));
    expect(getReq.request.method).toBe('GET');
    getReq.flush({ statusCode: 200, message: 'ok', data: [] });

    service.updatePolicy(3, 'pos.allow_negative_stock', false).subscribe();
    const patchReq = httpMock.expectOne((req) =>
      req.url.endsWith('/api/organizations/3/policies/pos.allow_negative_stock')
    );
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ value: false });
    patchReq.flush({
      statusCode: 200,
      message: 'ok',
      data: { policy_key: 'pos.allow_negative_stock', effective_value: false },
    });
  });
});
