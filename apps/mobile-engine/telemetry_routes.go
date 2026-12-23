package mobileengine

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/NasTecSol/nembus-core/telemetry"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const (
	mobileServiceName         = "nembus-mobile-engine"
	mobileMaxSpoolBytes int64 = 15 * 1024 * 1024 // 15 MB bounded offline spool
	maxTelemetryBodyBytes     = 256 * 1024       // 256 KB per batch
	maxTelemetryEventsPerReq  = 50
	maxLogFieldBytes          = 2048
	deviceInstanceIDFile      = "device_instance_id"
)

// Build-time injectable OpenTelemetry configuration (set via -ldflags in
// build-mobile-engine.sh and .github/workflows/mobile-build.yml).
// Kept unexported so gomobile bind does not expose them to Objective-C/Java.
var (
	otelEndpoint       = "https://otlp-gateway-prod-us-west-0.grafana.net/otlp"
	otelToken          = "Authorization=Basic%20MTkyNDg0OTpnbGNfZXlKdklqb2lNVGs1TWpBNE9DSXNJbTRpT2lKemRHRmpheTB4T1RJME9EUTVMVzkwYkhBdGQzSnBkR1V0Ylc5aUxYUnZhMlZ1SWl3aWF5STZJbmN6WTFORlRISmhhVEUxTVRWUVJURTFTelJJTlRaYWVTSXNJbTBpT25zaWNpSTZJbkJ5YjJRdGRYTXRkMlZ6ZEMwd0luMTk="
	serviceVersion     = "dev"
	serviceEnvironment = "production"
)

type mobileTelemetryEvent struct {
	Name          string                 `json:"name"`
	Category      string                 `json:"category,omitempty"`
	Status        string                 `json:"status,omitempty"`
	Platform      string                 `json:"platform,omitempty"`
	AppVersion    string                 `json:"app_version,omitempty"`
	Screen        string                 `json:"screen,omitempty"`
	TenantSlug    string                 `json:"tenant_slug,omitempty"`
	DurationMs    float64                `json:"duration_ms,omitempty"`
	Mode          string                 `json:"mode,omitempty"`
	PaymentMethod string                 `json:"payment_method,omitempty"`
	Transport     string                 `json:"transport,omitempty"`
	Offline       bool                   `json:"offline,omitempty"`
	ErrorType     string                 `json:"error_type,omitempty"`
	ErrorMessage  string                 `json:"error_message,omitempty"`
	Stack         string                 `json:"stack,omitempty"`
	Properties    map[string]interface{} `json:"properties,omitempty"`
}

type mobileTelemetryBatchRequest struct {
	Events []mobileTelemetryEvent `json:"events"`
}

func resolveMobileTelemetryConfig(dataDir string) telemetry.Config {
	endpoint := strings.TrimSpace(otelEndpoint)
	if endpoint == "" {
		endpoint = strings.TrimSpace(os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT"))
	}
	token := strings.TrimSpace(otelToken)
	if token == "" {
		token = strings.TrimSpace(os.Getenv("OTEL_INGEST_TOKEN"))
	}
	env := strings.TrimSpace(os.Getenv("ENV"))
	if env == "" {
		env = strings.TrimSpace(serviceEnvironment)
	}
	if env == "" {
		env = "production"
	}
	ver := strings.TrimSpace(serviceVersion)
	if ver == "" {
		ver = "dev"
	}

	// NewDiskSpoolRoundTripper appends "otel-spool" under SpoolDir, so pass
	// dataDir directly to avoid creating <dataDir>/otel-spool/otel-spool.
	return telemetry.Config{
		ServiceName:    mobileServiceName,
		ServiceVersion: ver,
		Environment:    env,
		InstanceID:     resolveMobileInstanceID(dataDir),
		OTLPEndpoint:   endpoint,
		IngestToken:    token,
		SpoolDir:       dataDir,
		MaxSpoolBytes:  mobileMaxSpoolBytes,
	}
}

func resolveMobileInstanceID(dataDir string) string {
	if dataDir != "" {
		idPath := filepath.Join(dataDir, deviceInstanceIDFile)
		if raw, err := os.ReadFile(idPath); err == nil {
			if id := strings.TrimSpace(string(raw)); id != "" {
				return id
			}
		}
		id := "mob-" + uuid.NewString()
		_ = os.WriteFile(idPath, []byte(id), 0o600)
		return id
	}
	return "mob-" + uuid.NewString()
}

func initMobileTelemetry(dataDir string) func(context.Context) error {
	cfg := resolveMobileTelemetryConfig(dataDir)
	if cfg.OTLPEndpoint != "" && cfg.IngestToken == "" && strings.HasPrefix(strings.ToLower(cfg.OTLPEndpoint), "https://") {
		log.Printf("[MobileTelemetry] Warning: OTLP endpoint %q is configured without OTEL_INGEST_TOKEN; exports to authenticated gateways (e.g. otel.nashrms.com) will fail with HTTP 401", cfg.OTLPEndpoint)
	}
	shutdown, err := telemetry.Init(context.Background(), cfg)
	if err != nil {
		log.Printf("[MobileTelemetry] Warning: OpenTelemetry init failed: %v", err)
		return nil
	}
	return shutdown
}

func (e *EngineInstance) registerTelemetryRoutes(api *gin.RouterGroup) {
	if api == nil {
		return
	}
	api.POST("/mobile/telemetry/events", e.handleTelemetryEvents)
}

func (e *EngineInstance) handleTelemetryEvents(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxTelemetryBodyBytes)
	bodyBytes, err := io.ReadAll(c.Request.Body)
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			c.JSON(http.StatusRequestEntityTooLarge, apiResponse{
				Code:    http.StatusRequestEntityTooLarge,
				Message: "TELEMETRY_PAYLOAD_TOO_LARGE",
				Data:    nil,
			})
			return
		}
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "INVALID_TELEMETRY_BODY",
			Data:    nil,
		})
		return
	}

	var batch mobileTelemetryBatchRequest
	if err := json.Unmarshal(bodyBytes, &batch); err != nil {
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "INVALID_TELEMETRY_JSON",
			Data:    nil,
		})
		return
	}

	events := batch.Events
	if len(events) == 0 {
		var single mobileTelemetryEvent
		if err := json.Unmarshal(bodyBytes, &single); err == nil && strings.TrimSpace(single.Name) != "" {
			events = []mobileTelemetryEvent{single}
		}
	}

	if len(events) == 0 {
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "NO_TELEMETRY_EVENTS",
			Data:    nil,
		})
		return
	}
	if len(events) > maxTelemetryEventsPerReq {
		events = events[:maxTelemetryEventsPerReq]
	}

	headerTenant := strings.TrimSpace(c.GetHeader("x-tenant-id"))
	accepted := 0
	for _, ev := range events {
		name := sanitizeMetricLabel(ev.Name, 48, "")
		if name == "" {
			continue
		}
		tenant := strings.TrimSpace(ev.TenantSlug)
		if tenant == "" {
			tenant = headerTenant
		}
		if tenant == "" {
			tenant = telemetry.DynamicTenantSlug()
		}

		platform := normalizeMobilePlatform(ev.Platform)
		category := normalizeMobileCategory(ev.Category, name)
		status := normalizeMobileStatus(ev.Status, category)
		ctx := telemetry.WithTenantSlug(c.Request.Context(), tenant)

		attrs := []slog.Attr{
			slog.String("event.source", "mobile_ui"),
			slog.String("event.name", name),
			slog.String("event.category", category),
			slog.String("event.status", status),
			slog.String("mobile.platform", platform),
		}
		if v := truncateString(strings.TrimSpace(ev.AppVersion), 64); v != "" {
			attrs = append(attrs, slog.String("mobile.app_version", v))
		}
		if v := truncateString(strings.TrimSpace(ev.Screen), 160); v != "" {
			attrs = append(attrs, slog.String("mobile.screen", v))
		}
		if ev.DurationMs > 0 {
			attrs = append(attrs, slog.Float64("duration_ms", ev.DurationMs))
		}
		if len(ev.Properties) > 0 {
			if rawProps, err := json.Marshal(ev.Properties); err == nil {
				attrs = append(attrs, slog.String("event.properties", truncateString(string(rawProps), maxLogFieldBytes)))
			}
		}

		switch {
		case category == "error" || name == "ui_error" || name == "unhandled_error" || name == "unhandled_rejection":
			errType := sanitizeMetricLabel(ev.ErrorType, 40, "js_error")
			telemetry.RecordMobileUIError(ctx, tenant, platform, errType)
			telemetry.RecordMobileAnalyticsEvent(ctx, tenant, platform, "error", name, "error")
			attrs = append(attrs, slog.String("error.type", errType))
			if msg := truncateString(strings.TrimSpace(ev.ErrorMessage), maxLogFieldBytes); msg != "" {
				attrs = append(attrs, slog.String("error.message", msg))
			}
			if stack := truncateString(strings.TrimSpace(ev.Stack), maxLogFieldBytes); stack != "" {
				attrs = append(attrs, slog.String("error.stack", stack))
			}
			telemetry.LogError(ctx, "mobile_ui_error", nil, attrs...)

		case name == "checkout_completed" || name == "checkout_failed":
			mode := sanitizeMetricLabel(ev.Mode, 24, "retail")
			payMethod := sanitizeMetricLabel(ev.PaymentMethod, 24, "other")
			checkoutStatus := "ok"
			if name == "checkout_failed" || status == "error" {
				checkoutStatus = "error"
			}
			telemetry.RecordMobileCheckout(ctx, tenant, platform, mode, payMethod, ev.Offline, checkoutStatus)
			telemetry.RecordMobileAnalyticsEvent(ctx, tenant, platform, "checkout", name, checkoutStatus)
			attrs = append(attrs,
				slog.String("checkout.mode", mode),
				slog.String("checkout.payment_method", payMethod),
				slog.Bool("checkout.offline", ev.Offline),
			)
			telemetry.LogInfo(ctx, "mobile_analytics_event", attrs...)

		case name == "receipt_printed":
			transport := sanitizeMetricLabel(ev.Transport, 24, "bluetooth")
			telemetry.RecordMobilePrint(ctx, tenant, transport, status, ev.DurationMs)
			telemetry.RecordMobileAnalyticsEvent(ctx, tenant, platform, "hardware", name, status)
			attrs = append(attrs, slog.String("print.transport", transport))
			telemetry.LogInfo(ctx, "mobile_analytics_event", attrs...)

		default:
			telemetry.RecordMobileAnalyticsEvent(ctx, tenant, platform, category, name, status)
			telemetry.LogInfo(ctx, "mobile_analytics_event", attrs...)
		}

		accepted++
	}

	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data: gin.H{
			"accepted": accepted,
		},
	})
}

func normalizeMobilePlatform(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "ios":
		return "ios"
	case "android":
		return "android"
	case "web":
		return "web"
	default:
		return "unknown"
	}
}

func normalizeMobileCategory(raw, eventName string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "lifecycle", "navigation", "checkout", "hardware", "sync", "auth", "error", "custom":
		return strings.ToLower(strings.TrimSpace(raw))
	}
	if strings.Contains(eventName, "error") {
		return "error"
	}
	if strings.Contains(eventName, "checkout") {
		return "checkout"
	}
	if strings.Contains(eventName, "print") || strings.Contains(eventName, "barcode") {
		return "hardware"
	}
	if strings.Contains(eventName, "sync") || strings.Contains(eventName, "clone") {
		return "sync"
	}
	if strings.Contains(eventName, "screen") {
		return "navigation"
	}
	return "custom"
}

func normalizeMobileStatus(raw, category string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "ok", "error", "cancelled", "offline", "online", "info":
		return strings.ToLower(strings.TrimSpace(raw))
	}
	if category == "error" {
		return "error"
	}
	return "ok"
}

func sanitizeMetricLabel(raw string, maxLen int, fallback string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	if s == "" {
		return fallback
	}
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		switch {
		case (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '_' || r == '-' || r == '.':
			b.WriteRune(r)
		case r == ' ' || r == '/' || r == ':':
			b.WriteByte('_')
		}
		if b.Len() >= maxLen {
			break
		}
	}
	out := strings.Trim(b.String(), "_-.")
	if out == "" {
		return fallback
	}
	return out
}

func truncateString(s string, maxBytes int) string {
	if len(s) <= maxBytes {
		return s
	}
	return s[:maxBytes]
}
