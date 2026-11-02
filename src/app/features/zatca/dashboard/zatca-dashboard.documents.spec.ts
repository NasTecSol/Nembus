import type {
  ZatcaDocumentItem,
  ZatcaDocumentsResponse,
} from '../../../core/services/zatca.service';
import {
  documentStatus,
  documentsSnapshot,
  fetchAllDocuments,
} from './zatca-dashboard.documents';
import {
  aggregateDashboard,
  filterWorklist,
} from './zatca-dashboard.aggregate';

const NOW = Date.parse('2026-10-30T12:00:00+03:00');
const document = (
  id: number,
  status = 'reported',
  extra: Partial<ZatcaDocumentItem> = {},
): ZatcaDocumentItem => ({
  id,
  icv: id,
  zatca_uuid: `uuid-${id}`,
  entity_type: 'pos_sale',
  entity_id: 'same-entity',
  store_id: 1,
  zatca_status: { valid: true, zatca_doc_status: status },
  submitted_at: '2026-10-30T08:00:00Z',
  created_at: '2026-10-30T07:00:00Z',
  ...extra,
});
const page = (
  number: number,
  documents: ZatcaDocumentItem[],
  total = 3,
  pages = 2,
): ZatcaDocumentsResponse => ({
  statusCode: 200,
  message: 'OK',
  data: {
    documents,
    page: number,
    limit: 100,
    total,
    total_pages: pages,
    has_next_page: number < pages,
  },
});
const filters = {
  from: '2026-10-01',
  to: '2026-10-30',
  branchId: '',
  invoiceType: 'ALL' as const,
};

describe('ZATCA documents dashboard integration', () => {
  it('requests every page and deduplicates overlapping document IDs before publishing totals', async () => {
    const fetchPage = jasmine
      .createSpy('fetchPage')
      .and.callFake(async (query: { page: number }) =>
        query.page === 1
          ? page(1, [document(1), document(2, 'pending')])
          : page(2, [document(2, 'pending'), document(3, 'rejected')]),
      );
    const progress = jasmine.createSpy('progress');
    const records = await fetchAllDocuments(fetchPage, progress);
    expect(fetchPage.calls.allArgs()).toEqual([
      [{ page: 1, limit: 100 }],
      [{ page: 2, limit: 100 }],
    ]);
    expect(records.map((d) => d.id)).toEqual([1, 2, 3]);
    expect(progress.calls.mostRecent().args[0]).toEqual({
      page: 2,
      pages: 2,
      loaded: 3,
      total: 3,
    });
  });
  it('forwards store_id in pagination queries when provided', async () => {
    const fetchPage = jasmine
      .createSpy('fetchPage')
      .and.callFake(async (query: { page: number; store_id?: number }) =>
        page(1, [document(1, 'reported', { store_id: 42 })], 1, 1),
      );
    const records = await fetchAllDocuments(
      fetchPage,
      undefined,
      undefined,
      42,
    );
    expect(fetchPage.calls.allArgs()).toEqual([
      [{ page: 1, limit: 100, store_id: 42 }],
    ]);
    expect(records.length).toBe(1);
    expect(records[0].store_id).toBe(42);
  });
  it('accepts an empty listing', async () => {
    expect(await fetchAllDocuments(async () => page(1, [], 0, 0))).toEqual([]);
  });
  it('fails instead of showing partial counts when a later page request fails', async () => {
    const fetchPage = async (query: {
      page?: number;
    }): Promise<ZatcaDocumentsResponse> => {
      if (query.page === 2) throw new Error('network failed');
      return page(1, [document(1)]);
    };
    await expectAsync(fetchAllDocuments(fetchPage)).toBeRejectedWithError(
      'network failed',
    );
  });
  it('rejects repeated, malformed, and incomplete pagination', async () => {
    await expectAsync(
      fetchAllDocuments(async () => page(1, [document(1)])),
    ).toBeRejectedWithError(/pagination/);
    await expectAsync(
      fetchAllDocuments(async () => page(1, [document(1)], 5, 1)),
    ).toBeRejectedWithError(/complete totals/);
    await expectAsync(
      fetchAllDocuments(async (query) =>
        page(query.page!, [document(1)], 5, 3),
      ),
    ).toBeRejectedWithError(/did not advance/);
  });
  it('stops loading obsolete refreshes before requesting more pages', async () => {
    const fetchPage = jasmine
      .createSpy('fetchPage')
      .and.resolveTo(page(1, [document(1)]));
    await expectAsync(
      fetchAllDocuments(
        fetchPage,
        () => {},
        () => false,
      ),
    ).toBeRejectedWithError(/cancelled/);
    expect(fetchPage).not.toHaveBeenCalled();
  });
  it('uses only reported as successful, including when valid is false', () => {
    const statuses = [
      'reported',
      'pending',
      'failed',
      'rejected',
      'cleared',
      'reported_with_warnings',
      'unknown',
      '',
    ];
    const source = documentsSnapshot(
      statuses.map((status, i) =>
        document(i + 1, status, {
          zatca_status: { valid: false, zatca_doc_status: status },
        }),
      ),
      NOW,
    );
    const data = aggregateDashboard(source, filters, NOW);
    expect(data.total).toBe(8);
    expect(data.reported).toBe(1);
    expect(data.success).toBe(1);
    expect(data.notReported).toBe(7);
    expect(data.cleared).toBe(0);
    expect(data.pending).toBe(1);
    expect(data.failed).toBe(2);
    expect(data.successRate).toBe(12.5);
    expect(filterWorklist(data.rows, 'notReported').length).toBe(7);
    expect(documentStatus(document(10, ' REPORTED ')).status).toBe('REPORTED');
  });
  it('counts distinct saved records for the same entity without inventing retry history', () => {
    const data = aggregateDashboard(
      documentsSnapshot(
        [document(1, 'reported'), document(2, 'rejected')],
        NOW,
      ),
      filters,
      NOW,
    );
    expect(data.total).toBe(2);
    expect(data.success).toBe(1);
    expect(data.notReported).toBe(1);
    expect(data.rows.every((row) => row.attempts.length === 0)).toBeTrue();
  });
  it('uses creation dates with submitted-at fallback and applies Saudi dates and branch filters consistently', () => {
    const source = documentsSnapshot(
      [
        document(1, 'reported', { created_at: '2026-09-30T21:00:00Z' }),
        document(2, 'rejected', {
          created_at: undefined,
          submitted_at: '2026-10-01T20:59:59Z',
        }),
        document(3, 'pending', { created_at: '2026-10-01T21:00:00Z' }),
        document(4, 'reported', {
          store_id: 2,
          created_at: '2026-10-01T10:00:00Z',
        }),
      ],
      NOW,
    );
    const data = aggregateDashboard(
      source,
      { ...filters, from: '2026-10-01', to: '2026-10-01', branchId: '1' },
      NOW,
    );
    expect(data.rows.map((row) => row.invoice.id)).toEqual(['1', '2']);
    expect(data.charts[0].series.map((series) => series.data)).toEqual([
      [1],
      [1],
    ]);
    expect(data.charts[1].series[0].data).toEqual([1, 1]);
  });
  it('never invents issuance timestamps, invoice types, SAR amounts, or deadlines', () => {
    const source = documentsSnapshot([document(1, 'pending')], NOW);
    const data = aggregateDashboard(source, filters, NOW);
    expect(source.invoices[0].issuedAt).toBe('');
    expect(source.invoices[0].invoiceType).toBe('UNKNOWN');
    expect(source.invoices[0].amountSar).toBeNull();
    expect(data.rows[0].deadline).toBeUndefined();
    expect(data.deadlines.overdue).toEqual([]);
  });
  it('flags records without usable dates instead of guessing a browser timezone', () => {
    const source = documentsSnapshot(
      [
        document(1, 'reported', {
          created_at: undefined,
          submitted_at: '2026-10-30T10:00:00',
        }),
      ],
      NOW,
    );
    expect(source.undatedCount).toBe(1);
    expect(aggregateDashboard(source, filters, NOW).total).toBe(0);
  });
  it('preserves original statuses, warnings, errors and raw gateway responses', () => {
    const raw = JSON.stringify({
      validationResults: {
        errorMessages: [
          { code: 'E1', category: 'Invoice', message: 'Invalid total' },
        ],
        warningMessages: [
          { code: 'W1', category: 'Address', message: 'Address warning' },
        ],
      },
    });
    const source = documentsSnapshot(
      [
        document(1, 'rejected', { zatca_response: raw }),
        document(2, 'reported', { zatca_response: 'plain response' }),
      ],
      NOW,
    );
    expect(source.invoices[0].errors[0].message).toBe('Invalid total');
    expect(source.invoices[0].warnings[0].message).toBe('Address warning');
    expect(source.invoices[0].sourceStatus).toBe('rejected');
    expect(source.invoices[0].document!.zatca_response).toBe(raw);
    expect(source.invoices[1].document!.zatca_response).toBe('plain response');
    expect(
      aggregateDashboard(source, filters, NOW).charts[3].series[0].data,
    ).toEqual([1]);
  });
});
