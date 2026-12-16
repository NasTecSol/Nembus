package telemetry

import (
	"context"
	"sync/atomic"

	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
)

type metricInstruments struct {
	httpDurationMs            metric.Float64Histogram
	httpRequestsTotal         metric.Int64Counter
	dbDurationMs              metric.Float64Histogram
	dbErrorsTotal             metric.Int64Counter
	rpcServerDurationMs       metric.Float64Histogram
	rpcServerRequestsTotal    metric.Int64Counter
	rpcClientDurationMs       metric.Float64Histogram
	rpcClientRequestsTotal    metric.Int64Counter
	syncEventsTotal           metric.Int64Counter
	syncDurationMs            metric.Float64Histogram
	posOutboxPending          metric.Int64Gauge
	posOutboxQuarantined      metric.Int64Gauge
	posSyncLagSeconds         metric.Float64Gauge
	zatcaSubmissionsTotal     metric.Int64Counter
	zatcaDurationMs           metric.Float64Histogram
	sapETLRowsTotal           metric.Int64Counter
	sapETLBatchesTotal        metric.Int64Counter
	sapETLDurationMs          metric.Float64Histogram
	biometricCapturesTotal    metric.Int64Counter
	biometricDurationMs       metric.Float64Histogram
	biometricDevicesConnected metric.Int64Gauge
	wsClientsActive            metric.Int64Gauge
	notificationsTotal         metric.Int64Counter
	mobileCloneTotal           metric.Int64Counter
	mobileCloneDurationMs      metric.Float64Histogram
	mobilePrintTotal           metric.Int64Counter
	mobilePrintDurationMs      metric.Float64Histogram
	mobilePGliteInitMs         metric.Float64Histogram
	mobileAnalyticsEventsTotal metric.Int64Counter
	mobileUIErrorsTotal        metric.Int64Counter
	mobileCheckoutsTotal       metric.Int64Counter
}

var instrumentsPtr atomic.Pointer[metricInstruments]

func init() {
	refreshInstruments()
}

// Compact explicit bucket boundaries (6 bounds = 7 buckets instead of OTel's
// default 16) to keep Grafana Cloud active series well under Free-tier limits
// while preserving accurate p50/p95/p99 quantiles on Nembus dashboards.
var (
	fastLatencyBucketsMs  = []float64{25, 100, 250, 500, 1000, 5000}
	batchLatencyBucketsMs = []float64{100, 500, 1000, 2500, 5000, 15000}
)

func refreshInstruments() {
	m := Meter("nembus/metrics")
	inst := &metricInstruments{}
	fastBuckets := metric.WithExplicitBucketBoundaries(fastLatencyBucketsMs...)
	batchBuckets := metric.WithExplicitBucketBoundaries(batchLatencyBucketsMs...)

	inst.httpDurationMs, _ = m.Float64Histogram("http.server.request.duration_ms", metric.WithUnit("ms"), fastBuckets)
	inst.httpRequestsTotal, _ = m.Int64Counter("http.server.requests_total")
	inst.dbDurationMs, _ = m.Float64Histogram("db.client.operation.duration_ms", metric.WithUnit("ms"), fastBuckets)
	inst.dbErrorsTotal, _ = m.Int64Counter("db.client.operation.errors_total")
	inst.rpcServerDurationMs, _ = m.Float64Histogram("rpc.server.duration_ms", metric.WithUnit("ms"), fastBuckets)
	inst.rpcServerRequestsTotal, _ = m.Int64Counter("rpc.server.requests_total")
	inst.rpcClientDurationMs, _ = m.Float64Histogram("rpc.client.duration_ms", metric.WithUnit("ms"), fastBuckets)
	inst.rpcClientRequestsTotal, _ = m.Int64Counter("rpc.client.requests_total")

	inst.syncEventsTotal, _ = m.Int64Counter("nembus.sync.events_total")
	inst.syncDurationMs, _ = m.Float64Histogram("nembus.sync.duration_ms", metric.WithUnit("ms"), batchBuckets)

	inst.posOutboxPending, _ = m.Int64Gauge("nembus.pos.outbox.pending_rows")
	inst.posOutboxQuarantined, _ = m.Int64Gauge("nembus.pos.outbox.quarantined_rows")
	inst.posSyncLagSeconds, _ = m.Float64Gauge("nembus.pos.sync.lag_seconds", metric.WithUnit("s"))

	inst.zatcaSubmissionsTotal, _ = m.Int64Counter("nembus.zatca.submissions_total")
	inst.zatcaDurationMs, _ = m.Float64Histogram("nembus.zatca.submission.duration_ms", metric.WithUnit("ms"), batchBuckets)

	inst.sapETLRowsTotal, _ = m.Int64Counter("nembus.sap.etl.rows_total")
	inst.sapETLBatchesTotal, _ = m.Int64Counter("nembus.sap.etl.batches_total")
	inst.sapETLDurationMs, _ = m.Float64Histogram("nembus.sap.etl.batch.duration_ms", metric.WithUnit("ms"), batchBuckets)

	inst.biometricCapturesTotal, _ = m.Int64Counter("nembus.biometric.captures_total")
	inst.biometricDurationMs, _ = m.Float64Histogram("nembus.biometric.capture.duration_ms", metric.WithUnit("ms"), batchBuckets)
	inst.biometricDevicesConnected, _ = m.Int64Gauge("nembus.biometric.devices_connected")

	inst.wsClientsActive, _ = m.Int64Gauge("nembus.websocket.clients_active")
	inst.notificationsTotal, _ = m.Int64Counter("nembus.notifications.dispatched_total")

	inst.mobileCloneTotal, _ = m.Int64Counter("nembus.mobile.clone_total")
	inst.mobileCloneDurationMs, _ = m.Float64Histogram("nembus.mobile.clone.duration_ms", metric.WithUnit("ms"), batchBuckets)
	inst.mobilePrintTotal, _ = m.Int64Counter("nembus.mobile.print_total")
	inst.mobilePrintDurationMs, _ = m.Float64Histogram("nembus.mobile.print.duration_ms", metric.WithUnit("ms"), fastBuckets)
	inst.mobilePGliteInitMs, _ = m.Float64Histogram("nembus.mobile.pglite.init.duration_ms", metric.WithUnit("ms"), batchBuckets)
	inst.mobileAnalyticsEventsTotal, _ = m.Int64Counter("nembus.mobile.analytics.events_total")
	inst.mobileUIErrorsTotal, _ = m.Int64Counter("nembus.mobile.ui.errors_total")
	inst.mobileCheckoutsTotal, _ = m.Int64Counter("nembus.mobile.checkouts_total")

	instrumentsPtr.Store(inst)
}

func getInstruments() *metricInstruments {
	inst := instrumentsPtr.Load()
	if inst == nil {
		refreshInstruments()
		inst = instrumentsPtr.Load()
	}
	return inst
}

// RecordHTTPRequest records server HTTP request count and duration.
// Duration omits status-code labels (kept on the cheaper request counter) so
// every distinct HTTP status does not multiply histogram bucket series.
func RecordHTTPRequest(ctx context.Context, serviceName, method, route, tenantSlug string, statusCode int, durationMs float64) {
	inst := getInstruments()
	if inst.httpDurationMs != nil {
		durationAttrs := metric.WithAttributes(
			attribute.String("http.request.method", method),
			attribute.String("http.route", route),
			attribute.String("nembus.tenant.slug", tenantSlug),
		)
		inst.httpDurationMs.Record(ctx, durationMs, durationAttrs)
	}
	if inst.httpRequestsTotal != nil {
		countAttrs := metric.WithAttributes(
			attribute.String("http.service", serviceName),
			attribute.String("http.request.method", method),
			attribute.String("http.route", route),
			attribute.Int("http.response.status_code", statusCode),
			attribute.Int("status_class", statusCode/100*100),
			attribute.String("nembus.tenant.slug", tenantSlug),
		)
		inst.httpRequestsTotal.Add(ctx, 1, countAttrs)
	}
}

// RecordSyncBatch records gRPC sync push/pull event counts and latency.
func RecordSyncBatch(ctx context.Context, direction, tenantSlug, entityType, status string, count int64, durationMs float64) {
	inst := getInstruments()
	attrs := metric.WithAttributes(
		attribute.String("direction", direction),
		attribute.String("nembus.tenant.slug", tenantSlug),
		attribute.String("entity_type", entityType),
		attribute.String("status", status),
	)
	if count > 0 && inst.syncEventsTotal != nil {
		inst.syncEventsTotal.Add(ctx, count, attrs)
	}
	if inst.syncDurationMs != nil {
		inst.syncDurationMs.Record(ctx, durationMs, attrs)
	}
}

// RecordPOSOutboxGauge records current local POS outbox queue depth and sync lag.
func RecordPOSOutboxGauge(ctx context.Context, tenantSlug string, pendingCount, quarantinedCount int64, lagSeconds float64) {
	inst := getInstruments()
	attrs := metric.WithAttributes(attribute.String("nembus.tenant.slug", tenantSlug))
	if inst.posOutboxPending != nil {
		inst.posOutboxPending.Record(ctx, pendingCount, attrs)
	}
	if inst.posOutboxQuarantined != nil {
		inst.posOutboxQuarantined.Record(ctx, quarantinedCount, attrs)
	}
	if inst.posSyncLagSeconds != nil {
		inst.posSyncLagSeconds.Record(ctx, lagSeconds, attrs)
	}
}

// RecordZatcaSubmission records automated or interactive ZATCA Phase 2 submission metrics.
func RecordZatcaSubmission(ctx context.Context, appName, tenantSlug, status string, durationMs float64) {
	inst := getInstruments()
	attrs := metric.WithAttributes(
		attribute.String("app", appName),
		attribute.String("nembus.tenant.slug", tenantSlug),
		attribute.String("status", status),
	)
	if inst.zatcaSubmissionsTotal != nil {
		inst.zatcaSubmissionsTotal.Add(ctx, 1, attrs)
	}
	if inst.zatcaDurationMs != nil {
		inst.zatcaDurationMs.Record(ctx, durationMs, attrs)
	}
}

// RecordSAPETLBatch records SAP agent downstream/upstream ETL row and batch metrics.
func RecordSAPETLBatch(ctx context.Context, tenantSlug, direction, entity, status string, rows int64, durationMs float64) {
	inst := getInstruments()
	attrs := metric.WithAttributes(
		attribute.String("nembus.tenant.slug", tenantSlug),
		attribute.String("direction", direction),
		attribute.String("entity", entity),
		attribute.String("status", status),
	)
	if rows > 0 && inst.sapETLRowsTotal != nil {
		inst.sapETLRowsTotal.Add(ctx, rows, attrs)
	}
	if inst.sapETLBatchesTotal != nil {
		inst.sapETLBatchesTotal.Add(ctx, 1, attrs)
	}
	if inst.sapETLDurationMs != nil {
		inst.sapETLDurationMs.Record(ctx, durationMs, attrs)
	}
}

// RecordBiometricCapture records biometric capture status, duration, and connected devices.
func RecordBiometricCapture(ctx context.Context, status string, durationMs float64, connectedDevices int64) {
	inst := getInstruments()
	attrs := metric.WithAttributes(attribute.String("status", status))
	if status != "" {
		if inst.biometricCapturesTotal != nil {
			inst.biometricCapturesTotal.Add(ctx, 1, attrs)
		}
		if inst.biometricDurationMs != nil {
			inst.biometricDurationMs.Record(ctx, durationMs, attrs)
		}
	}
	if connectedDevices >= 0 && inst.biometricDevicesConnected != nil {
		inst.biometricDevicesConnected.Record(ctx, connectedDevices)
	}
}

// RecordWSClients records the active WebSocket client connection count.
func RecordWSClients(ctx context.Context, activeClients int64) {
	inst := getInstruments()
	if inst.wsClientsActive != nil {
		inst.wsClientsActive.Record(ctx, activeClients)
	}
}

// RecordNotificationDispatched records outbound notification delivery counts by channel and status.
func RecordNotificationDispatched(ctx context.Context, channel, status string) {
	inst := getInstruments()
	if inst.notificationsTotal != nil {
		inst.notificationsTotal.Add(ctx, 1, metric.WithAttributes(
			attribute.String("channel", channel),
			attribute.String("status", status),
		))
	}
}

// RecordMobileClone records mobile PGlite initial branch clone outcomes and duration.
func RecordMobileClone(ctx context.Context, tenantSlug, status string, durationMs float64) {
	inst := getInstruments()
	attrs := metric.WithAttributes(
		attribute.String("nembus.tenant.slug", tenantSlug),
		attribute.String("status", status),
	)
	if inst.mobileCloneTotal != nil {
		inst.mobileCloneTotal.Add(ctx, 1, attrs)
	}
	if inst.mobileCloneDurationMs != nil {
		inst.mobileCloneDurationMs.Record(ctx, durationMs, attrs)
	}
}

// RecordMobilePrint records mobile receipt printing (Bluetooth ESC/POS or LAN TCP) outcomes and latency.
func RecordMobilePrint(ctx context.Context, tenantSlug, transport, status string, durationMs float64) {
	inst := getInstruments()
	attrs := metric.WithAttributes(
		attribute.String("nembus.tenant.slug", tenantSlug),
		attribute.String("transport", transport),
		attribute.String("status", status),
	)
	if inst.mobilePrintTotal != nil {
		inst.mobilePrintTotal.Add(ctx, 1, attrs)
	}
	if inst.mobilePrintDurationMs != nil {
		inst.mobilePrintDurationMs.Record(ctx, durationMs, attrs)
	}
}

// RecordMobilePGliteInit records WebView PGlite bootstrap + migration duration.
func RecordMobilePGliteInit(ctx context.Context, tenantSlug, status string, durationMs float64) {
	inst := getInstruments()
	attrs := metric.WithAttributes(
		attribute.String("nembus.tenant.slug", tenantSlug),
		attribute.String("status", status),
	)
	if inst.mobilePGliteInitMs != nil {
		inst.mobilePGliteInitMs.Record(ctx, durationMs, attrs)
	}
}

// RecordMobileAnalyticsEvent records a bounded-cardinality mobile UI analytics event counter.
func RecordMobileAnalyticsEvent(ctx context.Context, tenantSlug, platform, category, eventName, status string) {
	inst := getInstruments()
	if inst.mobileAnalyticsEventsTotal != nil {
		inst.mobileAnalyticsEventsTotal.Add(ctx, 1, metric.WithAttributes(
			attribute.String("nembus.tenant.slug", tenantSlug),
			attribute.String("platform", platform),
			attribute.String("category", category),
			attribute.String("event_name", eventName),
			attribute.String("status", status),
		))
	}
}

// RecordMobileCheckout records mobile POS checkout counts broken down by mode, payment method, and offline state.
func RecordMobileCheckout(ctx context.Context, tenantSlug, platform, mode, paymentMethod string, offline bool, status string) {
	inst := getInstruments()
	if inst.mobileCheckoutsTotal != nil {
		offlineLabel := "online"
		if offline {
			offlineLabel = "offline"
		}
		inst.mobileCheckoutsTotal.Add(ctx, 1, metric.WithAttributes(
			attribute.String("nembus.tenant.slug", tenantSlug),
			attribute.String("platform", platform),
			attribute.String("mode", mode),
			attribute.String("payment_method", paymentMethod),
			attribute.String("connectivity", offlineLabel),
			attribute.String("status", status),
		))
	}
}

// RecordMobileUIError records unhandled frontend/WebView error counts by platform and error category.
func RecordMobileUIError(ctx context.Context, tenantSlug, platform, errorType string) {
	inst := getInstruments()
	if inst.mobileUIErrorsTotal != nil {
		inst.mobileUIErrorsTotal.Add(ctx, 1, metric.WithAttributes(
			attribute.String("nembus.tenant.slug", tenantSlug),
			attribute.String("platform", platform),
			attribute.String("error_type", errorType),
		))
	}
}
