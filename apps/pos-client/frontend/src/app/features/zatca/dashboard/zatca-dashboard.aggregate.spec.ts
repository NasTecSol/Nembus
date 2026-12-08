import {
  aggregateDashboard,
  dateBoundaries,
  deadlineLabel,
  filterWorklist,
} from './zatca-dashboard.aggregate';
import {
  ComplianceInvoice,
  ComplianceSnapshot,
  DashboardFilters,
  InvoiceStatus,
  SubmissionAttempt,
} from './zatca-dashboard.models';
import { validateSnapshot } from './zatca-dashboard.validation';

import { createDashboardPreview } from './zatca-dashboard.mock';

const NOW = Date.parse('2026-10-30T12:00:00+03:00');
const filters: DashboardFilters = {
  from: '2026-10-01',
  to: '2026-10-30',
  branchId: '',
  invoiceType: 'ALL',
};
const hoursAgo = (hours: number): string =>
  new Date(NOW - hours * 3_600_000).toISOString();
const invoice = (
  id: string,
  status: InvoiceStatus = 'PENDING',
  extra: Partial<ComplianceInvoice> = {},
): ComplianceInvoice => ({
  id,
  invoiceNumber: `INV-${id}`,
  issuedAt: hoursAgo(2),
  updatedAt: hoursAgo(1),
  branchId: '1',
  invoiceType: 'SIMPLIFIED',
  eligible: true,
  amountSar: 100,
  status,
  errors: [],
  warnings: [],
  ...extra,
});
const attempt = (
  id: string,
  invoiceId: string,
  status: InvoiceStatus,
  hours = 1,
): SubmissionAttempt => ({
  id,
  invoiceId,
  status,
  submittedAt: hoursAgo(hours),
  errors: [],
  warnings: [],
});
const snapshot = (
  invoices: ComplianceInvoice[],
  attempts: SubmissionAttempt[] = [],
): ComplianceSnapshot => ({
  schemaVersion: 1,
  complete: true,
  generatedAt: new Date(NOW).toISOString(),
  branches: [
    { id: '1', name: 'Riyadh' },
    { id: '2', name: 'Jeddah' },
  ],
  invoices,
  attempts,
});

describe('ZATCA invoice and attempt aggregation', () => {
  it('preserves reported and cleared outcomes, including accepted warnings', () => {
    const warning = {
      code: 'W1',
      category: 'Address',
      message: 'Accepted with warning',
    };
    const data = aggregateDashboard(
      snapshot([
        invoice('1', 'REPORTED'),
        invoice('2', 'CLEARED', { invoiceType: 'STANDARD' }),
        invoice('3', 'REPORTED_WITH_WARNINGS', { warnings: [warning] }),
        invoice('4', 'CLEARED_WITH_WARNINGS', {
          invoiceType: 'STANDARD',
          warnings: [warning],
        }),
        invoice('5', 'PROCESSING'),
        invoice('6', 'REJECTED'),
      ]),
      filters,
      NOW,
    );
    expect(data.total).toBe(6);
    expect(data.success).toBe(4);
    expect(data.reported).toBe(2);
    expect(data.cleared).toBe(2);
    expect(data.pending).toBe(1);
    expect(data.failed).toBe(1);
    expect(data.successRate).toBeCloseTo((100 * 4) / 6);
    expect(data.rows[2].warnings).toEqual([warning]);
    expect(data.charts[1].series[0].data).toEqual([2, 2, 1, 1]);
  });

  it('deduplicates invoices by stable ID and selects their latest snapshot', () => {
    const old = invoice('same', 'FAILED', { updatedAt: hoursAgo(2) });
    const latest = invoice('same', 'REPORTED', { updatedAt: hoursAgo(1) });
    const data = aggregateDashboard(
      snapshot([
        latest,
        old,
        invoice('different', 'PENDING', {
          invoiceNumber: latest.invoiceNumber,
        }),
      ]),
      filters,
      NOW,
    );
    expect(data.total).toBe(2);
    expect(data.success).toBe(1);
    expect(data.failed).toBe(0);
  });

  it('counts real retries as attempts but never as extra invoices or duplicate attempt IDs', () => {
    const accepted = attempt('a3', '1', 'REPORTED', 0.5);
    const data = aggregateDashboard(
      snapshot(
        [invoice('1', 'REPORTED')],
        [
          attempt('a1', '1', 'FAILED', 1.5),
          attempt('a2', '1', 'REJECTED', 1),
          accepted,
          accepted,
        ],
      ),
      filters,
      NOW,
    );
    expect(data.total).toBe(1);
    expect(data.success).toBe(1);
    expect(data.rows[0].attempts.length).toBe(3);
    expect(data.charts[0].series[0].data.reduce((a, b) => a + b)).toBe(1);
    expect(data.charts[0].series[1].data.reduce((a, b) => a + b)).toBe(2);
  });

  it('does not undo acceptance when a later retry is rejected', () => {
    const data = aggregateDashboard(
      snapshot(
        [invoice('1', 'FAILED')],
        [
          attempt('accepted', '1', 'REPORTED_WITH_WARNINGS', 1),
          attempt('duplicate-rejected', '1', 'REJECTED', 0.5),
        ],
      ),
      filters,
      NOW,
    );
    expect(data.success).toBe(1);
    expect(data.failed).toBe(0);
    expect(data.deadlines.remaining.length).toBe(0);
  });

  it('uses Saudi half-open date boundaries independent of the browser timezone', () => {
    const period = { ...filters, from: '2026-10-01', to: '2026-10-01' };
    const bounds = dateBoundaries(period);
    expect(new Date(bounds.start).toISOString()).toBe(
      '2026-09-30T21:00:00.000Z',
    );
    expect(new Date(bounds.end).toISOString()).toBe('2026-10-01T21:00:00.000Z');
    const data = aggregateDashboard(
      snapshot([
        invoice('before', 'PENDING', { issuedAt: '2026-09-30T20:59:59Z' }),
        invoice('start', 'PENDING', { issuedAt: '2026-09-30T21:00:00Z' }),
        invoice('last', 'PENDING', { issuedAt: '2026-10-01T20:59:59Z' }),
        invoice('end', 'PENDING', { issuedAt: '2026-10-01T21:00:00Z' }),
      ]),
      period,
      NOW,
    );
    expect(data.rows.map((r) => r.invoice.id)).toEqual(['start', 'last']);
  });

  it('applies branch/type/eligibility filters to all KPI and chart cohorts', () => {
    const data = aggregateDashboard(
      snapshot([
        invoice('1', 'CLEARED', { invoiceType: 'STANDARD', branchId: '2' }),
        invoice('2', 'REPORTED', { branchId: '2' }),
        invoice('3', 'FAILED', { invoiceType: 'STANDARD' }),
        invoice('4', 'FAILED', {
          invoiceType: 'STANDARD',
          branchId: '2',
          eligible: false,
        }),
      ]),
      { ...filters, branchId: '2', invoiceType: 'STANDARD' },
      NOW,
    );
    expect(data.total).toBe(1);
    expect(data.success).toBe(1);
    expect(data.charts[2].series[0].data).toEqual([1, 0]);
    expect(data.recentFailed.length).toBe(0);
    expect(data.charts[1].series[0].data.reduce((a, b) => a + b)).toBe(
      data.total,
    );
  });

  it('calculates exact 24-hour simplified reporting windows and the 4-hour boundary', () => {
    const data = aggregateDashboard(
      snapshot([
        invoice('safe', 'PENDING', { issuedAt: hoursAgo(19) }),
        invoice('four-hours', 'PENDING', { issuedAt: hoursAgo(20) }),
        invoice('due', 'FAILED', { issuedAt: hoursAgo(23) }),
        invoice('exact-deadline', 'PENDING', { issuedAt: hoursAgo(24) }),
        invoice('late', 'FAILED', { issuedAt: hoursAgo(25) }),
        invoice('standard', 'PENDING', {
          issuedAt: hoursAgo(48),
          invoiceType: 'STANDARD',
        }),
        invoice('reported', 'REPORTED_WITH_WARNINGS', {
          issuedAt: hoursAgo(48),
        }),
      ]),
      filters,
      NOW,
    );
    expect(data.deadlines.remaining.map((r) => r.invoice.id)).toEqual(['safe']);
    expect(data.deadlines.dueSoon.map((r) => r.invoice.id)).toEqual([
      'due',
      'four-hours',
    ]);
    expect(data.deadlines.overdue.map((r) => r.invoice.id)).toEqual([
      'late',
      'exact-deadline',
    ]);
    expect(data.deadlines.overdue[0].deadline!.at).toBe(
      Date.parse(hoursAgo(1)),
    );
    expect(filterWorklist(data.rows, 'overdue').length).toBe(2);
  });

  it('advances deadlines without changing the invoice cohort or submission totals', () => {
    const source = snapshot([
      invoice('1', 'PENDING', { issuedAt: hoursAgo(23) }),
    ]);
    const before = aggregateDashboard(source, filters, NOW);
    const after = aggregateDashboard(source, filters, NOW + 3_600_000);
    expect(before.deadlines.dueSoon.length).toBe(1);
    expect(after.deadlines.overdue.length).toBe(1);
    expect(before.total).toBe(after.total);
  });

  it('counts an affected invoice once per error category despite multiple errors and retries', () => {
    const error = {
      code: 'E1',
      category: 'Validation',
      message: 'Invalid total',
    };
    const source = snapshot(
      [invoice('1', 'FAILED', { errors: [error, { ...error, code: 'E2' }] })],
      [{ ...attempt('a1', '1', 'FAILED'), errors: [error, error] }],
    );
    const chart = aggregateDashboard(source, filters, NOW).charts[3];
    expect(chart.categories).toEqual(['Validation']);
    expect(chart.series[0].data).toEqual([1]);
  });

  it('limits the daily attempt chart to the selected issuance cohort and Saudi event dates', () => {
    const data = aggregateDashboard(
      snapshot(
        [
          invoice('included', 'REPORTED', {
            issuedAt: '2026-10-01T00:00:00+03:00',
          }),
          invoice('old', 'REPORTED', { issuedAt: '2026-09-30T23:59:59+03:00' }),
        ],
        [
          {
            ...attempt('a1', 'included', 'FAILED'),
            submittedAt: '2026-10-01T20:59:59Z',
          },
          {
            ...attempt('a2', 'included', 'REPORTED'),
            submittedAt: '2026-10-01T21:00:00Z',
          },
          {
            ...attempt('a3', 'old', 'REPORTED'),
            submittedAt: '2026-10-01T10:00:00Z',
          },
        ],
      ),
      { ...filters, to: '2026-10-01' },
      NOW,
    );
    expect(data.total).toBe(1);
    expect(data.charts[0].series[0].data).toEqual([0]);
    expect(data.charts[0].series[1].data).toEqual([1]);
  });

  it('excludes future issuance and future attempts', () => {
    const data = aggregateDashboard(
      snapshot(
        [
          invoice('1'),
          invoice('future', 'PENDING', { issuedAt: hoursAgo(-1) }),
        ],
        [attempt('future-success', '1', 'REPORTED', -1)],
      ),
      filters,
      NOW,
    );
    expect(data.total).toBe(1);
    expect(data.success).toBe(0);
    expect(data.rows[0].attempts.length).toBe(0);
  });

  it('shows an undefined rate for an empty cohort and valid empty chart data', () => {
    const data = aggregateDashboard(snapshot([]), filters, NOW);
    expect(data.total).toBe(0);
    expect(data.successRate).toBeNull();
    expect(data.charts[3].categories).toEqual([]);
  });

  it('rejects invalid, reversed, and excessive date ranges', () => {
    for (const range of [
      { from: '', to: '2026-10-30' },
      { from: '2026-02-30', to: '2026-03-01' },
      { from: '2026-10-30', to: '2026-10-01' },
      { from: '2025-01-01', to: '2026-10-30' },
    ]) {
      expect(() => dateBoundaries(range)).toThrowError();
    }
  });

  it('renders readable remaining and overdue durations', () => {
    expect(deadlineLabel(4 * 3_600_000)).toBe('4h 0m remaining');
    expect(deadlineLabel(-3_600_000)).toBe('1h 0m overdue');
  });
});

describe('Dashboard API contract', () => {
  it('accepts a complete typed snapshot and isolated preview fixtures', () => {
    expect(validateSnapshot(snapshot([invoice('1')])).invoices.length).toBe(1);
    expect(validateSnapshot(createDashboardPreview(NOW)).invoices.length).toBe(
      56,
    );
  });
  it('rejects partial data, missing fields, unknown statuses and timezone-free timestamps', () => {
    const valid = snapshot([invoice('1')]);
    const invalid: unknown[] = [
      null,
      { ...valid, complete: false },
      { ...valid, schemaVersion: 2 },
      {
        ...valid,
        invoices: [{ ...invoice('1'), issuedAt: '2026-10-30T10:00:00' }],
      },
      { ...valid, invoices: [{ ...invoice('1'), status: 'UNKNOWN' }] },
      { ...valid, invoices: [{ ...invoice('1'), amountSar: undefined }] },
      { ...valid, invoices: [{ ...invoice('1'), branchId: 'missing' }] },
      { ...valid, attempts: [attempt('orphan', 'missing', 'FAILED')] },
    ];
    for (const item of invalid)
      expect(() => validateSnapshot(item)).toThrowError();
  });
});
