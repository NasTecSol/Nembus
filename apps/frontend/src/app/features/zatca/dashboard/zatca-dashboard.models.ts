/** Timestamps MUST be ISO 8601 instants with Z or an explicit UTC offset. */
import type { ZatcaDocumentItem } from '../../../core/services/zatca.service';

export type InvoiceType = 'STANDARD' | 'SIMPLIFIED' | 'UNKNOWN';
export type InvoiceStatus =
  | 'REPORTED'
  | 'CLEARED'
  | 'REPORTED_WITH_WARNINGS'
  | 'CLEARED_WITH_WARNINGS'
  | 'PENDING'
  | 'PROCESSING'
  | 'NOT_REPORTED'
  | 'FAILED'
  | 'REJECTED';
export type CurrentStatus =
  | 'REPORTED'
  | 'CLEARED'
  | 'PENDING'
  | 'FAILED'
  | 'NOT_REPORTED';
export interface ComplianceIssue {
  code: string;
  category: string;
  message: string;
}
export interface ComplianceBranch {
  id: string;
  name: string;
}
export interface ComplianceInvoice {
  id: string;
  invoiceNumber: string;
  /** Invoice issuance; empty for document records when the endpoint does not supply it. */
  issuedAt: string;
  updatedAt: string;
  branchId: string;
  invoiceType: InvoiceType;
  /** Explicit invoice eligibility in preview mode; live saved documents are all included by ID. */
  eligible: boolean;
  /** Converted by backend; null means SAR valuation is unavailable, never zero. */
  amountSar: number | null;
  status: InvoiceStatus;
  errors: ComplianceIssue[];
  warnings: ComplianceIssue[];
  /** Present only for the live documents adapter; invoice issuance is not inferred. */
  document?: ZatcaDocumentItem;
  recordedAt?: string;
  sourceStatus?: string;
}
export interface SubmissionAttempt {
  /** Stable unique attempt ID. Each real retry gets its own ID. */
  id: string;
  invoiceId: string;
  submittedAt: string;
  status: InvoiceStatus;
  errors: ComplianceIssue[];
  warnings: ComplianceIssue[];
}
export interface ComplianceSnapshot {
  source?: 'documents';
  undatedCount?: number;
  schemaVersion: 1;
  /** Must be true: partial pages must never be represented as complete totals. */
  complete: true;
  generatedAt: string;
  branches: ComplianceBranch[];
  invoices: ComplianceInvoice[];
  attempts: SubmissionAttempt[];
}
export interface DashboardFilters {
  from: string; // inclusive Saudi calendar date YYYY-MM-DD
  to: string; // inclusive Saudi calendar date YYYY-MM-DD
  branchId: string;
  invoiceType: InvoiceType | 'ALL';
}
export type DeadlineBucket = 'remaining' | 'dueSoon' | 'overdue';
export type WorklistFilter =
  | 'all'
  | 'success'
  | 'pending'
  | 'failed'
  | 'notReported'
  | DeadlineBucket;
export interface InvoiceRow {
  invoice: ComplianceInvoice;
  status: CurrentStatus;
  attempts: SubmissionAttempt[];
  latestAttempt?: SubmissionAttempt;
  errors: ComplianceIssue[];
  warnings: ComplianceIssue[];
  deadline?: { at: number; remainingMs: number; bucket: DeadlineBucket };
}
export interface ChartData {
  unit?: 'documents';
  title: string;
  subtitle: string;
  type: 'line' | 'donut' | 'bar';
  horizontal?: boolean;
  stacked?: boolean;
  categories: string[];
  series: { name: string; data: number[] }[];
  colors: string[];
}
export interface DashboardSummary {
  rows: InvoiceRow[];
  total: number;
  success: number;
  pending: number;
  failed: number;
  notReported: number;
  recentNotReported: InvoiceRow[];
  reported: number;
  cleared: number;
  successRate: number | null;
  deadlines: Record<DeadlineBucket, InvoiceRow[]>;
  recentFailed: InvoiceRow[];
  charts: ChartData[];
}
