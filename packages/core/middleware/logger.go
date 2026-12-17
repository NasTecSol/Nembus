package middleware

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/telemetry"
	"github.com/gin-gonic/gin"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/trace"
)

// LoggerMiddleware provides structured request logging and OpenTelemetry tracing.
func LoggerMiddleware() gin.HandlerFunc {
	return OTelGinMiddleware("nembus-http")
}

// OTelGinMiddleware extracts W3C trace context, starts a server span per HTTP
// request, propagates trace/tenant attributes to downstream handlers and logs,
// sets X-Trace-ID on responses, and records HTTP request metrics.
func OTelGinMiddleware(serviceName string) gin.HandlerFunc {
	if strings.TrimSpace(serviceName) == "" {
		serviceName = "nembus-http"
	}

	return func(c *gin.Context) {
		start := time.Now()
		method := c.Request.Method
		rawPath := c.Request.URL.Path
		rawQuery := c.Request.URL.RawQuery

		ctx := otel.GetTextMapPropagator().Extract(c.Request.Context(), propagation.HeaderCarrier(c.Request.Header))
		if tenantHeader := strings.TrimSpace(c.GetHeader("x-tenant-id")); tenantHeader != "" {
			ctx = telemetry.WithTenantSlug(ctx, tenantHeader)
		}

		ctx, span := telemetry.Tracer("nembus/http-server").Start(
			ctx,
			fmt.Sprintf("%s %s", method, rawPath),
			trace.WithSpanKind(trace.SpanKindServer),
			trace.WithAttributes(
				attribute.String("http.service", serviceName),
				attribute.String("http.request.method", method),
				attribute.String("url.path", rawPath),
			),
		)
		defer span.End()

		if sc := span.SpanContext(); sc.IsValid() {
			c.Writer.Header().Set("X-Trace-ID", sc.TraceID().String())
		}

		c.Request = c.Request.WithContext(ctx)
		captureWriter := &errorBodyCaptureWriter{ResponseWriter: c.Writer, maxBytes: 512}
		c.Writer = captureWriter
		c.Next()

		latency := time.Since(start)
		latencyMs := float64(latency.Microseconds()) / 1000.0
		route := c.FullPath()
		if route == "" {
			route = normalizeUnmatchedRoute(rawPath)
		} else {
			span.SetName(fmt.Sprintf("%s %s", method, route))
		}

		reqCtx := c.Request.Context()
		tenantSlug := telemetry.TenantSlugFromContext(reqCtx)
		statusCode := c.Writer.Status()
		errorMessage := strings.TrimSpace(c.Errors.ByType(gin.ErrorTypePrivate).String())
		if statusCode >= 500 && errorMessage == "" {
			errorMessage = extractCapturedError(captureWriter.buf.Bytes())
		}
		clientIP := c.ClientIP()

		spanAttrs := []attribute.KeyValue{
			attribute.String("http.route", route),
			attribute.Int("http.response.status_code", statusCode),
		}
		if tenantSlug != "" {
			spanAttrs = append(spanAttrs, attribute.String("nembus.tenant.slug", tenantSlug))
		}
		span.SetAttributes(spanAttrs...)

		if statusCode >= 500 || errorMessage != "" {
			span.SetStatus(codes.Error, errorMessage)
		}

		metricRoute := route
		if c.FullPath() == "" && statusCode == http.StatusNotFound {
			metricRoute = "/unmatched"
		}
		isSSE := strings.HasSuffix(route, "/events") || strings.Contains(strings.ToLower(c.Writer.Header().Get("Content-Type")), "text/event-stream")
		if !isSSE {
			telemetry.RecordHTTPRequest(reqCtx, serviceName, method, metricRoute, tenantSlug, statusCode, latencyMs)
		}

		fullPath := rawPath
		if rawQuery != "" {
			fullPath = rawPath + "?" + redactSensitiveQuery(rawQuery)
		}

		logAttrs := []slog.Attr{
			slog.String("http.service", serviceName),
			slog.String("http.method", method),
			slog.String("http.route", route),
			slog.String("http.path", fullPath),
			slog.Int("http.status_code", statusCode),
			slog.Float64("duration_ms", latencyMs),
			slog.String("client_ip", clientIP),
		}
		if tenantSlug != "" {
			logAttrs = append(logAttrs, slog.String("nembus.tenant.slug", tenantSlug))
		}

		if statusCode >= 500 || errorMessage != "" {
			if errorMessage != "" {
				logAttrs = append(logAttrs, slog.String("error", errorMessage))
			}
			telemetry.LogError(reqCtx, "http request failed", nil, logAttrs...)
		} else if route == "/api/ws/notifications" && statusCode == http.StatusNotFound && c.GetBool(TenantNotFoundThrottledKey) {
			// Throttled invalid-tenant WebSocket reconnect noise: OTel metrics/spans
			// are still emitted above, but suppress duplicate structured log lines.
		} else if !isQuietHealthOrPollRoute(route) || statusCode >= 400 || latency >= time.Second {
			telemetry.LogInfo(reqCtx, "http request completed", logAttrs...)
		}
	}
}

// isQuietHealthOrPollRoute returns true for high-frequency health-check and UI
// status-polling routes whose routine 2xx/3xx responses should still emit OTel
// metrics and traces but should not flood structured INFO log streams.
func isQuietHealthOrPollRoute(route string) bool {
	switch route {
	case "/",
		"/health",
		"/ready",
		"/metrics",
		"/api/notifications/unread-count",
		"/api/kitchen/print-jobs/claim",
		"/api/v1/logs",
		"/api/v1/migration/status",
		"/api/v1/sync/status",
		"/api/v1/updates/check",
		"/api/pos/returns/unposted",
		"/api/orders/unposted-sap",
		"/api/pos/stores/:store_id/transactions/unposted":
		return true
	default:
		return false
	}
}

// normalizeUnmatchedRoute replaces UUID and numeric path segments with :id
// so unmatched 404 routes do not leak high-cardinality IDs into http.route.
func normalizeUnmatchedRoute(path string) string {
	if path == "" || path == "/" {
		return path
	}
	parts := strings.Split(path, "/")
	changed := false
	for i, p := range parts {
		if p == "" {
			continue
		}
		if isUUIDSegment(p) || isNumericSegment(p) {
			parts[i] = ":id"
			changed = true
		}
	}
	if !changed {
		return path
	}
	return strings.Join(parts, "/")
}

func isUUIDSegment(s string) bool {
	if len(s) != 36 || s[8] != '-' || s[13] != '-' || s[18] != '-' || s[23] != '-' {
		return false
	}
	for i := 0; i < len(s); i++ {
		if i == 8 || i == 13 || i == 18 || i == 23 {
			continue
		}
		c := s[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
			return false
		}
	}
	return true
}

func isNumericSegment(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	return len(s) > 0
}

// errorBodyCaptureWriter buffers up to maxBytes of the HTTP response body only
// when the status code is >= 500, so handlers that write JSON 500 responses
// without calling c.Error(err) still surface their error reason in OTel logs.
type errorBodyCaptureWriter struct {
	gin.ResponseWriter
	buf      bytes.Buffer
	maxBytes int
}

func (w *errorBodyCaptureWriter) Write(p []byte) (int, error) {
	if w.Status() >= http.StatusInternalServerError && w.buf.Len() < w.maxBytes {
		rem := w.maxBytes - w.buf.Len()
		if len(p) > rem {
			w.buf.Write(p[:rem])
		} else {
			w.buf.Write(p)
		}
	}
	return w.ResponseWriter.Write(p)
}

func (w *errorBodyCaptureWriter) WriteString(s string) (int, error) {
	if w.Status() >= http.StatusInternalServerError && w.buf.Len() < w.maxBytes {
		rem := w.maxBytes - w.buf.Len()
		if len(s) > rem {
			w.buf.WriteString(s[:rem])
		} else {
			w.buf.WriteString(s)
		}
	}
	return w.ResponseWriter.WriteString(s)
}

func extractCapturedError(body []byte) string {
	trimmed := strings.TrimSpace(string(body))
	if trimmed == "" {
		return ""
	}
	var payload map[string]interface{}
	if err := json.Unmarshal([]byte(trimmed), &payload); err == nil {
		for _, key := range []string{"error", "message", "details"} {
			if v, ok := payload[key]; ok {
				if s := strings.TrimSpace(fmt.Sprint(v)); s != "" && s != "<nil>" {
					return s
				}
			}
		}
	}
	return trimmed
}

// redactSensitiveQuery masks secret-bearing query parameters (e.g. WebSocket JWTs)
// before writing http.path into structured logs or OTel exporters.
func redactSensitiveQuery(rawQuery string) string {
	vals, err := url.ParseQuery(rawQuery)
	if err != nil {
		return "[redacted]"
	}
	redacted := false
	for k := range vals {
		switch strings.ToLower(k) {
		case "token", "access_token", "refresh_token", "jwt", "api_key", "apikey", "key", "password", "secret", "authorization":
			vals.Set(k, "REDACTED")
			redacted = true
		}
	}
	if !redacted {
		return rawQuery
	}
	return vals.Encode()
}
