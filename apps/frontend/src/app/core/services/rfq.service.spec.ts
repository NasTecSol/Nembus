import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { RfqService } from './rfq.service';

describe('RfqService', () => {
  let service: RfqService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), RfqService],
    });
    service = TestBed.inject(RfqService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('calls /api/rfqs and /api/public/rfqs/:token endpoints accurately', () => {
    service.list({ page: 1, limit: 50 }).subscribe();
    const listReq = httpMock.expectOne((req) =>
      req.url.endsWith('/api/rfqs') && req.params.get('page') === '1' && req.params.get('limit') === '50'
    );
    expect(listReq.request.method).toBe('GET');
    listReq.flush({ statusCode: 200, message: 'ok', data: { items: [], total: 0 } });

    service.publish('uuid-1', '2026-12-31T23:59:59Z').subscribe();
    const pubReq = httpMock.expectOne((req) => req.url.endsWith('/api/rfqs/uuid-1/publish'));
    expect(pubReq.request.method).toBe('POST');
    expect(pubReq.request.body).toEqual({ expires_at: '2026-12-31T23:59:59Z' });
    pubReq.flush({ statusCode: 200, message: 'ok', data: {} });

    service.publicGet('tok-99', 'demo-retail').subscribe();
    const getPubReq = httpMock.expectOne((req) =>
      req.url.endsWith('/api/public/rfqs/tok-99') && req.params.get('tenant') === 'demo-retail'
    );
    expect(getPubReq.request.method).toBe('GET');
    getPubReq.flush({ statusCode: 200, message: 'ok', data: { rfq_number: 'RFQ-1', items: [] } });
  });
});
