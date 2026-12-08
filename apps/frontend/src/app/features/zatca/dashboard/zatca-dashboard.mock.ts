import {
  ComplianceInvoice,
  ComplianceSnapshot,
  SubmissionAttempt,
} from './zatca-dashboard.models';

/** Isolated, deterministic preview fixtures. Never used automatically after an HTTP error. */
export function createDashboardPreview(now: number): ComplianceSnapshot {
  const invoices: ComplianceInvoice[] = [];
  const attempts: SubmissionAttempt[] = [];
  const at = (hours: number): string =>
    new Date(now - hours * 3_600_000).toISOString();
  for (let i = 0; i < 56; i++) {
    const id = `preview-${i}`;
    const invoiceType = i % 3 === 0 ? 'STANDARD' : 'SIMPLIFIED';
    const hours = i < 6 ? [2, 21, 23, 25, 28, 35][i] : i * 5 + 1;
    const status =
      i < 6
        ? i % 2
          ? 'FAILED'
          : 'PENDING'
        : i % 9 === 0
          ? 'FAILED'
          : i % 7 === 0
            ? 'PENDING'
            : invoiceType === 'STANDARD'
              ? 'CLEARED'
              : 'REPORTED';
    const errors =
      status === 'FAILED'
        ? [
            {
              code: i % 2 ? 'BR-KSA-EN16931' : 'BR-KSA-46',
              category: i % 2 ? 'Invoice validation' : 'Seller information',
              message:
                i % 2
                  ? 'Tax total does not match invoice line totals.'
                  : 'Seller address information is incomplete.',
            },
          ]
        : [];
    const warnings =
      status === 'REPORTED' && i % 5 === 0
        ? [
            {
              code: 'PREVIEW-W01',
              category: 'Address warning',
              message: 'Accepted with a seller address warning (sample).',
            },
          ]
        : [];
    invoices.push({
      id,
      invoiceNumber: `DEMO-2026-${String(i + 1).padStart(5, '0')}`,
      issuedAt: at(hours),
      updatedAt: at(Math.max(0, hours - 0.5)),
      branchId: String((i % 3) + 1),
      invoiceType,
      eligible: true,
      amountSar: Math.round((150 + i * 79.45) * 100) / 100,
      status: warnings.length ? 'REPORTED_WITH_WARNINGS' : status,
      errors,
      warnings,
    });
    if (status !== 'PENDING') {
      if (i % 4 === 0)
        attempts.push({
          id: `${id}-try-1`,
          invoiceId: id,
          submittedAt: at(hours - 0.2),
          status: 'FAILED',
          errors: [
            {
              code: 'PREVIEW-TIMEOUT',
              category: 'Connectivity',
              message: 'Sample request timeout.',
            },
          ],
          warnings: [],
        });
      attempts.push({
        id: `${id}-try-2`,
        invoiceId: id,
        submittedAt: at(hours - 0.5),
        status: warnings.length ? 'REPORTED_WITH_WARNINGS' : status,
        errors,
        warnings,
      });
    }
  }
  return {
    schemaVersion: 1,
    complete: true,
    generatedAt: new Date(now).toISOString(),
    branches: [
      { id: '1', name: 'Riyadh · Head office' },
      { id: '2', name: 'Jeddah' },
      { id: '3', name: 'Dammam' },
    ],
    invoices,
    attempts,
  };
}
