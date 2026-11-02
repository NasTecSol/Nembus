import type {
  ZatcaDocumentItem,
  ZatcaDocumentsQuery,
  ZatcaDocumentsResponse,
} from '../../../core/services/zatca.service';
import {
  ComplianceIssue,
  ComplianceSnapshot,
  InvoiceStatus,
} from './zatca-dashboard.models';

export interface DocumentsLoadProgress {
  page: number;
  pages: number;
  loaded: number;
  total: number;
}
export type FetchDocumentsPage = (
  query: ZatcaDocumentsQuery,
) => Promise<ZatcaDocumentsResponse>;

/** Pages are collected before publishing any totals. Duplicate page records count once by document ID. */
export async function fetchAllDocuments(
  fetchPage: FetchDocumentsPage,
  progress: (value: DocumentsLoadProgress) => void = () => {},
  isCurrent: () => boolean = () => true,
  storeId?: number,
): Promise<ZatcaDocumentItem[]> {
  const documents = new Map<number, ZatcaDocumentItem>();
  for (let page = 1; page <= 5000; page++) {
    if (!isCurrent()) throw new Error('Document loading cancelled.');
    const query: ZatcaDocumentsQuery = { page, limit: 100 };
    if (
      storeId !== undefined &&
      storeId !== null &&
      Number.isFinite(storeId) &&
      storeId > 0
    ) {
      query.store_id = storeId;
    }
    const response = await fetchPage(query);
    if (!isCurrent()) throw new Error('Document loading cancelled.');
    const data = response?.data;
    if (
      !data ||
      !Array.isArray(data.documents) ||
      data.page !== page ||
      !Number.isInteger(data.total) ||
      data.total < 0 ||
      !Number.isInteger(data.total_pages) ||
      data.total_pages < 0 ||
      typeof data.has_next_page !== 'boolean'
    ) {
      throw new Error(
        'The document listing returned invalid pagination. Please refresh.',
      );
    }
    const before = documents.size;
    for (const document of data.documents) {
      if (!Number.isSafeInteger(document.id) || document.id <= 0)
        throw new Error('A document is missing its record ID.');
      const previous = documents.get(document.id);
      const modified = (item: ZatcaDocumentItem): number =>
        Date.parse(item.updated_at || item.created_at || item.submitted_at) ||
        0;
      if (!previous || modified(document) >= modified(previous))
        documents.set(document.id, document);
    }
    progress({
      page,
      pages: data.total_pages,
      loaded: documents.size,
      total: data.total,
    });
    const more = data.has_next_page || page < data.total_pages;
    if (!more) {
      if (documents.size !== data.total)
        throw new Error(
          'The document list changed during loading. Refresh to load complete totals.',
        );
      return [...documents.values()];
    }
    if (documents.size === before)
      throw new Error(
        'Document pagination did not advance. Refresh to try again.',
      );
  }
  throw new Error(
    'The document listing exceeds the supported page limit. Please contact your administrator.',
  );
}

/** Never interpret a timezone-free timestamp in the browser's local timezone. */
function timestamp(value: string | undefined): string | undefined {
  return value &&
    /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
    ? value
    : undefined;
}

export function documentStatus(document: ZatcaDocumentItem): {
  raw: string;
  status: InvoiceStatus;
} {
  const raw = String(document.zatca_status?.zatca_doc_status || '')
    .trim()
    .toLowerCase();
  // This endpoint's business rule: ONLY the exact reported status is successful.
  const status: InvoiceStatus =
    raw === 'reported'
      ? 'REPORTED'
      : ['failed', 'rejected', 'error'].includes(raw)
        ? 'FAILED'
        : ['pending', 'processing', 'queued'].includes(raw)
          ? 'PENDING'
          : 'NOT_REPORTED';
  return { raw: raw || 'unknown', status };
}

function responseIssues(value: unknown): ComplianceIssue[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const issue = item as Record<string, unknown>;
    return typeof issue['message'] === 'string'
      ? [
          {
            code: String(issue['code'] || ''),
            category: String(issue['category'] || 'Uncategorized'),
            message: issue['message'],
          },
        ]
      : [];
  });
}

/** Maps saved documents, without inventing invoice issuance, amount, type, or retry history. */
export function documentsSnapshot(
  documents: ZatcaDocumentItem[],
  now: number,
): ComplianceSnapshot {
  const branches = new Map<string, string>();
  let undatedCount = 0;
  const invoices = documents.map((document) => {
    const branchId =
      document.store_id == null ? 'unknown' : String(document.store_id);
    branches.set(
      branchId,
      document.store_id == null
        ? 'Branch unavailable'
        : `Store #${document.store_id}`,
    );
    const recordedAt =
      timestamp(document.created_at) || timestamp(document.submitted_at);
    if (!recordedAt) undatedCount++;
    const { raw, status } = documentStatus(document);
    let response: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(document.zatca_response || '{}');
      if (parsed && typeof parsed === 'object')
        response = parsed as Record<string, unknown>;
    } catch {
      /* The raw gateway response remains available in document details. */
    }
    const validation = response['validationResults'];
    const result =
      validation && typeof validation === 'object'
        ? (validation as Record<string, unknown>)
        : response;
    return {
      id: String(document.id),
      invoiceNumber: `Document #${document.id}`,
      issuedAt: '',
      recordedAt,
      updatedAt: timestamp(document.updated_at) || recordedAt || '',
      branchId,
      invoiceType: 'UNKNOWN' as const,
      eligible: true,
      amountSar: null,
      status,
      sourceStatus: raw,
      errors: responseIssues(result['errorMessages']),
      warnings: responseIssues(result['warningMessages']),
      document,
    };
  });
  return {
    source: 'documents',
    undatedCount,
    schemaVersion: 1,
    complete: true,
    generatedAt: new Date(now).toISOString(),
    branches: [...branches].map(([id, name]) => ({ id, name })),
    invoices,
    attempts: [],
  };
}
