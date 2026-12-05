import { ComplianceSnapshot, InvoiceStatus } from './zatca-dashboard.models';

const STATUSES: InvoiceStatus[] = [
  'REPORTED',
  'CLEARED',
  'REPORTED_WITH_WARNINGS',
  'CLEARED_WITH_WARNINGS',
  'PENDING',
  'PROCESSING',
  'FAILED',
  'REJECTED',
];
const instant = (value: unknown): value is string =>
  typeof value === 'string' &&
  /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
  Number.isFinite(Date.parse(value));
const text = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object';
const issues = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.every(
    (v) =>
      record(v) &&
      typeof v['code'] === 'string' &&
      typeof v['category'] === 'string' &&
      typeof v['message'] === 'string',
  );

/** Fail closed on partial/ambiguous data instead of presenting incorrect compliance totals. */
export function validateSnapshot(value: unknown): ComplianceSnapshot {
  if (
    !record(value) ||
    value['schemaVersion'] !== 1 ||
    value['complete'] !== true ||
    !instant(value['generatedAt']) ||
    !Array.isArray(value['branches']) ||
    !Array.isArray(value['invoices']) ||
    !Array.isArray(value['attempts'])
  ) {
    throw new Error(
      'The dashboard returned an incomplete or unsupported data contract.',
    );
  }
  const branches = value['branches'];
  const invoices = value['invoices'];
  const attempts = value['attempts'];
  const branchIds = new Set(
    branches.map((b) => (record(b) ? b['id'] : undefined)),
  );
  const invoiceIds = new Set(
    invoices.map((i) => (record(i) ? i['id'] : undefined)),
  );
  if (
    !branches.every((b) => record(b) && text(b['id']) && text(b['name'])) ||
    branchIds.size !== branches.length ||
    !invoices.every(
      (i) =>
        record(i) &&
        text(i['id']) &&
        text(i['invoiceNumber']) &&
        instant(i['issuedAt']) &&
        instant(i['updatedAt']) &&
        branchIds.has(i['branchId']) &&
        ['STANDARD', 'SIMPLIFIED'].includes(i['invoiceType'] as string) &&
        typeof i['eligible'] === 'boolean' &&
        (i['amountSar'] === null ||
          (typeof i['amountSar'] === 'number' &&
            Number.isFinite(i['amountSar']))) &&
        STATUSES.includes(i['status'] as InvoiceStatus) &&
        issues(i['errors']) &&
        issues(i['warnings']),
    ) ||
    !attempts.every(
      (a) =>
        record(a) &&
        text(a['id']) &&
        invoiceIds.has(a['invoiceId']) &&
        instant(a['submittedAt']) &&
        STATUSES.includes(a['status'] as InvoiceStatus) &&
        issues(a['errors']) &&
        issues(a['warnings']),
    )
  ) {
    throw new Error(
      'The dashboard is missing valid invoice, branch, status, or timestamp information.',
    );
  }
  return value as unknown as ComplianceSnapshot;
}
