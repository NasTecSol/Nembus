import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AccountingV1Service } from './accounting-v1.service';

describe('AccountingV1Service', () => {
  let service: AccountingV1Service;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), AccountingV1Service],
    });
    service = TestBed.inject(AccountingV1Service);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('calls journal-entries and accounting/trial-balance with exact API routes', () => {
    service.listJournalEntries(7, { reference_type: 'manual', date_from: '2026-12-01' }).subscribe();
    const listReq = httpMock.expectOne((req) =>
      req.url.endsWith('/api/organizations/7/journal-entries') &&
      req.params.get('reference_type') === 'manual' &&
      req.params.get('date_from') === '2026-12-01'
    );
    expect(listReq.request.method).toBe('GET');
    listReq.flush({ statusCode: 200, message: 'ok', data: [] });

    service.getTrialBalance(7, { date_to: '2026-12-31' }).subscribe();
    const tbReq = httpMock.expectOne((req) =>
      req.url.endsWith('/api/organizations/7/accounting/trial-balance') &&
      req.params.get('date_to') === '2026-12-31'
    );
    expect(tbReq.request.method).toBe('GET');
    tbReq.flush({
      statusCode: 200,
      message: 'ok',
      data: { organization_id: 7, date_from: '', date_to: '2026-12-31', rows: [], grand_total_debit: 0, grand_total_credit: 0, is_balanced: true },
    });
  });

  it('posts shift close journal entries to /journal-entries/from-shift-close', () => {
    service
      .postShiftCloseJournal(7, {
        shift_id: 'shift-1',
        cash_total: 115,
        card_total: 0,
        net_sales: 100,
        vat_total: 15,
      })
      .subscribe();

    const postReq = httpMock.expectOne((req) =>
      req.url.endsWith('/api/organizations/7/journal-entries/from-shift-close')
    );
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.body.cash_total).toBe(115);
    postReq.flush({ statusCode: 201, message: 'ok', data: { id: 1, entry_number: 'JE-1' } });
  });
});
