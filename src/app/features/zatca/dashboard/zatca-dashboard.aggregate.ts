import {
  ChartData,
  ComplianceSnapshot,
  CurrentStatus,
  DashboardFilters,
  DashboardSummary,
  InvoiceRow,
  InvoiceStatus,
  SubmissionAttempt,
  WorklistFilter,
} from './zatca-dashboard.models';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const SAUDI_TIMEZONE = 'Asia/Riyadh';

export function saudiDate(instant: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SAUDI_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** KSA uses UTC+03:00 year-round. End is exclusive, so midnight is counted once. */
export function dateBoundaries(
  filters: Pick<DashboardFilters, 'from' | 'to'>,
): { start: number; end: number } {
  const parseDate = (value: string): number => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    const time = Date.parse(`${value}T00:00:00+03:00`);
    return Number.isFinite(time) && saudiDate(time) === value ? time : NaN;
  };
  const start = parseDate(filters.from);
  const last = parseDate(filters.to);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(last) ||
    last < start ||
    last - start >= 366 * DAY
  ) {
    throw new Error('Choose a valid date range of up to 366 days.');
  }
  return { start, end: last + DAY };
}

export function currentStatus(status: InvoiceStatus): CurrentStatus {
  if (status === 'NOT_REPORTED') return 'NOT_REPORTED';
  if (status === 'REPORTED' || status === 'REPORTED_WITH_WARNINGS')
    return 'REPORTED';
  if (status === 'CLEARED' || status === 'CLEARED_WITH_WARNINGS')
    return 'CLEARED';
  return status === 'FAILED' || status === 'REJECTED' ? 'FAILED' : 'PENDING';
}
export function isSuccessful(status: CurrentStatus): boolean {
  return status === 'REPORTED' || status === 'CLEARED';
}

function uniqueAttempts(attempts: SubmissionAttempt[]): SubmissionAttempt[] {
  const unique = new Map<string, SubmissionAttempt>();
  for (const attempt of attempts) {
    const previous = unique.get(attempt.id);
    if (
      !previous ||
      Date.parse(attempt.submittedAt) >= Date.parse(previous.submittedAt)
    ) {
      unique.set(attempt.id, attempt);
    }
  }
  return [...unique.values()];
}

/** One invoice cohort for every widget. Only the daily chart counts attempt events. */
export function aggregateDashboard(
  snapshot: ComplianceSnapshot,
  filters: DashboardFilters,
  now: number,
): DashboardSummary {
  const { start, end } = dateBoundaries(filters);
  const documentMode = snapshot.source === 'documents';
  const invoices = new Map<string, ComplianceSnapshot['invoices'][number]>();
  for (const invoice of snapshot.invoices) {
    const previous = invoices.get(invoice.id);
    if (
      !previous ||
      Date.parse(invoice.updatedAt) >= Date.parse(previous.updatedAt)
    )
      invoices.set(invoice.id, invoice);
  }
  const byInvoice = new Map<string, SubmissionAttempt[]>();
  for (const attempt of uniqueAttempts(snapshot.attempts)) {
    if (Date.parse(attempt.submittedAt) > now) continue;
    const group = byInvoice.get(attempt.invoiceId) || [];
    group.push(attempt);
    byInvoice.set(attempt.invoiceId, group);
  }
  const rows: InvoiceRow[] = [];
  for (const invoice of invoices.values()) {
    const issued = Date.parse(
      documentMode ? invoice.recordedAt || '' : invoice.issuedAt,
    );
    if (
      !Number.isFinite(issued) ||
      !invoice.eligible ||
      issued < start ||
      issued >= end ||
      issued > now ||
      (filters.branchId && invoice.branchId !== filters.branchId) ||
      (filters.invoiceType !== 'ALL' &&
        invoice.invoiceType !== filters.invoiceType)
    )
      continue;
    const attempts = (byInvoice.get(invoice.id) || []).sort(
      (a, b) =>
        Date.parse(a.submittedAt) - Date.parse(b.submittedAt) ||
        a.id.localeCompare(b.id),
    );
    const latestAttempt = attempts.at(-1);
    // Acceptance is terminal: a later duplicate/retry rejection cannot undo it.
    const accepted = attempts
      .filter((a) => isSuccessful(currentStatus(a.status)))
      .at(-1);
    const invoiceStatus = currentStatus(invoice.status);
    const status = isSuccessful(invoiceStatus)
      ? invoiceStatus
      : accepted
        ? currentStatus(accepted.status)
        : invoiceStatus;
    const warnings = [
      ...invoice.warnings,
      ...attempts.flatMap((a) => a.warnings),
    ].filter(
      (issue, index, all) =>
        all.findIndex(
          (i) => i.code === issue.code && i.message === issue.message,
        ) === index,
    );
    const row: InvoiceRow = {
      invoice,
      status,
      attempts,
      latestAttempt,
      warnings,
      errors: latestAttempt?.errors.length
        ? latestAttempt.errors
        : invoice.errors,
    };
    if (
      !documentMode &&
      invoice.invoiceType === 'SIMPLIFIED' &&
      !isSuccessful(status)
    ) {
      const at = issued + DAY;
      const remainingMs = at - now;
      row.deadline = {
        at,
        remainingMs,
        bucket:
          remainingMs <= 0
            ? 'overdue'
            : remainingMs <= 4 * HOUR
              ? 'dueSoon'
              : 'remaining',
      };
    }
    rows.push(row);
  }
  const reported = rows.filter((r) => r.status === 'REPORTED').length;
  const cleared = rows.filter((r) => r.status === 'CLEARED').length;
  const pending = rows.filter((r) => r.status === 'PENDING').length;
  const failed = rows.filter((r) => r.status === 'FAILED').length;
  const recentNotReported = rows
    .filter((r) => r.status !== 'REPORTED')
    .sort(
      (a, b) =>
        (Date.parse(b.invoice.updatedAt) || 0) -
        (Date.parse(a.invoice.updatedAt) || 0),
    );
  const notReported = rows.length - reported;
  const deadlines: DashboardSummary['deadlines'] = {
    remaining: [],
    dueSoon: [],
    overdue: [],
  };
  for (const row of rows)
    if (row.deadline) deadlines[row.deadline.bucket].push(row);
  for (const bucket of Object.values(deadlines))
    bucket.sort((a, b) => a.deadline!.at - b.deadline!.at);
  const recentFailed = rows
    .filter((r) => r.status === 'FAILED')
    .sort(
      (a, b) =>
        Date.parse(b.latestAttempt?.submittedAt || b.invoice.updatedAt) -
        Date.parse(a.latestAttempt?.submittedAt || a.invoice.updatedAt),
    );
  const days: string[] = [];
  for (let day = start; day < end; day += DAY) days.push(saudiDate(day));
  const dailySuccess = days.map(() => 0);
  const dailyFailed = days.map(() => 0);
  for (const row of rows)
    for (const attempt of row.attempts) {
      const time = Date.parse(attempt.submittedAt);
      if (time < start || time >= end) continue;
      const index = Math.floor((time - start) / DAY);
      const status = currentStatus(attempt.status);
      if (isSuccessful(status)) dailySuccess[index]++;
      else if (status === 'FAILED') dailyFailed[index]++;
    }
  const types = ['STANDARD', 'SIMPLIFIED'];
  const errors = new Map<string, number>();
  for (const row of documentMode
    ? recentNotReported.filter((r) => r.errors.length)
    : recentFailed) {
    // Category counts affected invoices, once per category, rather than retries/errors.
    const categories = new Set(
      row.errors.map((e) => e.category || 'Uncategorized'),
    );
    if (!categories.size) categories.add('Uncategorized');
    for (const category of categories)
      errors.set(category, (errors.get(category) || 0) + 1);
  }
  const topErrors = [...errors]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5);
  const charts: ChartData[] = [
    {
      title: 'Submission activity',
      subtitle:
        'Daily attempts for invoices issued in the selected period · AST',
      type: 'line',
      categories: days,
      colors: ['#009689', '#dc4747'],
      series: [
        { name: 'Successful attempts', data: dailySuccess },
        { name: 'Failed attempts', data: dailyFailed },
      ],
    },
    {
      title: 'Invoice status',
      subtitle: 'One current outcome per eligible invoice',
      type: 'donut',
      categories: ['Reported', 'Cleared', 'Pending', 'Failed'],
      colors: ['#009689', '#5177d1', '#d99a22', '#dc4747'],
      series: [
        { name: 'Invoices', data: [reported, cleared, pending, failed] },
      ],
    },
    {
      title: 'Standard vs Simplified',
      subtitle: 'Invoice counts by current outcome',
      type: 'bar',
      stacked: true,
      categories: ['Standard', 'Simplified'],
      colors: ['#009689', '#dc4747', '#d99a22'],
      series: [
        {
          name: 'Successful',
          data: types.map(
            (t) =>
              rows.filter(
                (r) => r.invoice.invoiceType === t && isSuccessful(r.status),
              ).length,
          ),
        },
        {
          name: 'Failed',
          data: types.map(
            (t) =>
              rows.filter(
                (r) => r.invoice.invoiceType === t && r.status === 'FAILED',
              ).length,
          ),
        },
        {
          name: 'Pending',
          data: types.map(
            (t) =>
              rows.filter(
                (r) => r.invoice.invoiceType === t && r.status === 'PENDING',
              ).length,
          ),
        },
      ],
    },
    {
      title: 'Top error categories',
      subtitle: 'Affected failed invoices · once per category',
      type: 'bar',
      horizontal: true,
      categories: topErrors.map((e) => e[0]),
      colors: ['#dc4747'],
      series: [{ name: 'Affected invoices', data: topErrors.map((e) => e[1]) }],
    },
  ];
  if (documentMode) {
    const dailyReported = days.map(() => 0);
    const dailyNotReported = days.map(() => 0);
    for (const row of rows) {
      const index = Math.floor(
        (Date.parse(row.invoice.recordedAt!) - start) / DAY,
      );
      (row.status === 'REPORTED' ? dailyReported : dailyNotReported)[index]++;
    }
    const statuses = [
      ...new Set(rows.map((row) => row.invoice.sourceStatus || 'unknown')),
    ].sort();
    const errorChart = {
      ...charts[3],
      unit: 'documents' as const,
      subtitle:
        'Not-reported documents with recorded errors · once per category',
    };
    charts.splice(
      0,
      charts.length,
      {
        title: 'Daily document reporting',
        subtitle: 'Current reporting outcome by document record date · AST',
        type: 'line',
        unit: 'documents',
        categories: days,
        colors: ['#009689', '#d99a22'],
        series: [
          { name: 'Reported', data: dailyReported },
          { name: 'Not reported', data: dailyNotReported },
        ],
      },
      {
        title: 'Reporting distribution',
        subtitle:
          'Only reported is successful; every other status is not reported',
        type: 'donut',
        unit: 'documents',
        categories: ['Reported', 'Not reported'],
        colors: ['#009689', '#d99a22'],
        series: [{ name: 'Documents', data: [reported, notReported] }],
      },
      {
        title: 'Document statuses',
        subtitle: 'Original ZATCA statuses · unique document IDs',
        type: 'bar',
        unit: 'documents',
        categories: statuses,
        colors: ['#5177d1'],
        series: [
          {
            name: 'Documents',
            data: statuses.map(
              (status) =>
                rows.filter((row) => row.invoice.sourceStatus === status)
                  .length,
            ),
          },
        ],
      },
      errorChart,
    );
  }
  return {
    rows,
    total: rows.length,
    success: reported + cleared,
    pending,
    failed,
    notReported,
    recentNotReported,
    reported,
    cleared,
    successRate: rows.length
      ? ((reported + cleared) / rows.length) * 100
      : null,
    deadlines,
    recentFailed,
    charts,
  };
}

export function filterWorklist(
  rows: InvoiceRow[],
  filter: WorklistFilter,
): InvoiceRow[] {
  return rows.filter(
    (row) =>
      filter === 'all' ||
      (filter === 'success' && isSuccessful(row.status)) ||
      (filter === 'pending' && row.status === 'PENDING') ||
      (filter === 'failed' && row.status === 'FAILED') ||
      (filter === 'notReported' && row.status !== 'REPORTED') ||
      row.deadline?.bucket === filter,
  );
}

export function deadlineLabel(remainingMs: number): string {
  const minutes = Math.max(1, Math.ceil(Math.abs(remainingMs) / 60_000));
  const hours = Math.floor(minutes / 60);
  return `${hours ? `${hours}h ` : ''}${minutes % 60}m ${remainingMs <= 0 ? 'overdue' : 'remaining'}`;
}
