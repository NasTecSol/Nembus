# ZATCA documents dashboard

The existing `/zatca/dashboard` route now uses **GET `/api/zatca/documents`** through
`ZatcaService.getDocuments()`. It no longer requests `/api/zatca/dashboard` and requires
no new reporting endpoint. Existing document listing/submission behavior is unchanged.

## Loading and pagination

The endpoint's existing response is:

```json
{
  "statusCode": 200,
  "message": "OK",
  "data": {
    "documents": [],
    "page": 1,
    "limit": 100,
    "total": 0,
    "total_pages": 0,
    "has_next_page": false
  }
}
```

- Start at page 1, request up to 100 records per page, and continue while
  `has_next_page` is true or the reported page count indicates more pages.
- Fetch all pages before publishing KPI/chart totals. Show progress while loading.
- Deduplicate overlapping records by stable document `id`; keep the newest updated
  version. Distinct document IDs remain distinct even if they share an entity ID.
- A failed page, invalid pagination, repeated page with no progress, or final unique
  count inconsistent with `total` fails the refresh. Partial totals are never shown.
  If records change during loading, the user can refresh. The API has no snapshot token.
- A page times out after 30 seconds. Superseded requests stop scheduling further pages.
  A defensive 5,000-page limit produces an explicit error rather than silent truncation.
- Reuse the existing ZATCA service authentication and headers. No separate dashboard
  permission gate is added. Existing parent authentication and server authorization apply.
- The API supports store/terminal query parameters, but not documented date parameters.
  Dashboard date/branch filters run locally after every page has been collected.

## Reporting rule

**Only `zatca_status.zatca_doc_status = reported` is successful. Every other status
is not reported.** Status comparison trims whitespace and ignores case.

- `cleared`, `reported_with_warnings`, unknown, and absent statuses are not reported
  for this endpoint, following the requested business rule.
- `valid` is separate validation information; a record whose status is `reported`
  remains reported even if its `valid` flag is false.
- Pending/queued/processing and rejected/failed/error cards are subsets of not reported.
  Unknown statuses are not silently classified as pending or failed.
- Reported rate = reported / all unique documents matching the current filters.
- The donut shows reported vs not reported. The bar chart preserves original statuses.
- Counts describe saved document records, not the total population of eligible invoices.
  The API does not identify retry events, so no retry attempts are invented.

## Dates and supported fields

All dates use Saudi Arabia time (Asia/Riyadh, UTC+03:00). Filters use inclusive Saudi
calendar dates with an exclusive next-midnight endpoint, limited to 366 days.

- Record date is `created_at`, falling back to `submitted_at`. It is explicitly labeled
  as a document record date, not invoice issuance.
- The daily chart groups each document's current reporting outcome by that record date.
  It is not historical daily submission-attempt activity.
- Timezone-free/invalid dates are not interpreted in the user's browser timezone.
  Records with no usable date are excluded from date-filtered metrics and their count
  is displayed in a notice.
- Branch options are derived from actual `store_id` values, labeled Store #ID.
- Detail dialogs show document ID, entity type/ID, ICV, ZATCA UUID, terminal, submitted
  timestamp, validation flag, and the raw escaped gateway response.
- Structured `validationResults.errorMessages` and `warningMessages` are retained.
  Plain-text or other response shapes remain visible without pretending to parse them.

The declared document response does **not** provide invoice number, invoice type,
invoice issuance timestamp, or SAR amount. Those values display as unavailable;
invoice type filtering is disabled. The unavailable deadline panel explains why the
24-hour simplified invoice monitor cannot be calculated from creation/submission dates.
The dashboard makes no additional invoice/health-check calls and does not invent them.
These widgets can be populated when the document response supplies explicit invoice data.

## Presentation and development preview

Angular 19 standalone components, signals, existing ng-apexcharts/ApexCharts, ERP theme
variables, loading/error/empty states, accessible chart data tables, responsive layouts,
and native invoice/document detail dialogs are reused. Charts observe `.dark` or
`data-theme="dark"` on html/body. No global theme or unrelated ERP module is modified.

Development preview remains an explicit Angular-development-mode action using isolated
sample invoice fixtures. It is prominently labeled, never persisted, and never used as an
HTTP-error fallback. Its invoice-specific features are separate from live document metrics.

## Verification

- `npm run test:zatca-dashboard`: domain aggregation, document adapter, pagination,
  cancellation, all-status classification, filtering, and completeness tests.
- `node node_modules/typescript/bin/tsc --noEmit --project tsconfig.zatca-dashboard.spec.json`
- `node node_modules/@angular/compiler-cli/bundles/src/bin/ngc.js --noEmit --project tsconfig.app.json`
- `node node_modules/@angular/cli/bin/ng.js build --configuration development`
