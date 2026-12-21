package transport

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/NasTecSol/nembus-core/telemetry"
	"github.com/NasTecSol/nembus-sap-agent/internal/config"
	"github.com/NasTecSol/nembus-sap/contracts"
)

const (
	maxRetries    = 3
	retryBaseWait = time.Second
)

// CloudClient handles all outbound HTTP communication with the Nembus cloud server.
type CloudClient struct {
	cfg            config.CloudConfig
	httpClient     *http.Client
	mu             sync.RWMutex
	jwtMu          sync.RWMutex
	cachedJWT      string
	cachedJWTExp   time.Time
	cachedJWTKey   string
	cachedJWTTen   string
	cachedJWTOrgID int
}

func NewCloudClient(cfg config.CloudConfig) *CloudClient {
	timeout := time.Duration(cfg.TimeoutSeconds) * time.Second
	if timeout <= 0 {
		timeout = 60 * time.Second
	}

	return &CloudClient{
		cfg: cfg,
		httpClient: telemetry.WrapHTTPClient(&http.Client{
			Timeout: timeout,
		}),
	}
}

// BaseURL returns the currently configured Cloud API base URL.
func (c *CloudClient) BaseURL() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.cfg.BaseURL
}

func (c *CloudClient) StockConfirmationTargets(ctx context.Context) ([]contracts.SAPStockConfirmationTarget, error) {
	cfg := c.Config()
	base := strings.TrimRight(cfg.BaseURL, "/")
	if base == "" {
		base = strings.TrimRight(config.Get().Cloud.BaseURL, "/")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+"/api/v1/migration/stock-confirmation-targets", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("x-organization-id", fmt.Sprint(cfg.OrganizationID))
	if slug := strings.TrimSpace(config.Get().TenantSlug); slug != "" {
		req.Header.Set("x-tenant-slug", slug)
	}
	if cfg.APIKey != "" {
		req.Header.Set("Authorization", "Bearer "+cfg.APIKey)
		req.Header.Set("x-api-key", cfg.APIKey)
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("stock confirmation targets: HTTP %d", resp.StatusCode)
	}
	var targets []contracts.SAPStockConfirmationTarget
	if err := json.NewDecoder(resp.Body).Decode(&targets); err != nil {
		return nil, err
	}
	return targets, nil
}

// Config returns the current CloudConfig snapshot.
func (c *CloudClient) Config() config.CloudConfig {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.cfg
}

// UpdateConfig updates the cloud configuration (e.g. when modified via Wizard or Settings).
func (c *CloudClient) UpdateConfig(cfg config.CloudConfig) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.cfg = cfg
	timeout := time.Duration(cfg.TimeoutSeconds) * time.Second
	if timeout <= 0 {
		timeout = 60 * time.Second
	}
	c.httpClient.Timeout = timeout
	c.jwtMu.Lock()
	c.cachedJWT = ""
	c.cachedJWTExp = time.Time{}
	c.cachedJWTKey = ""
	c.jwtMu.Unlock()
}

// isRetryableStatus returns true for HTTP status codes that indicate a
// transient failure which may succeed on a subsequent attempt.
func isRetryableStatus(code int) bool {
	return code == 429 || code == 500 || code == 502 || code == 503 || code == 504
}

// SendBatch compresses and posts a migration batch payload to the cloud server.
// Deprecated: prefer SendBatchWithRetry for production migrations.
func (c *CloudClient) SendBatch(ctx context.Context, payload *contracts.MigrationBatchPayload) (*contracts.MigrationBatchResponse, error) {
	return c.sendOnce(ctx, payload, uuid.New().String())
}

// SendBatchWithRetry posts a migration batch with automatic retry on transient
// failures. It makes up to maxRetries attempts with exponential backoff
// (1s → 2s → 4s). 4xx client errors are never retried.
func (c *CloudClient) SendBatchWithRetry(ctx context.Context, payload *contracts.MigrationBatchPayload) (*contracts.MigrationBatchResponse, error) {
	requestID := uuid.New().String()
	var lastErr error

	for attempt := 0; attempt < maxRetries; attempt++ {
		if attempt > 0 {
			// Exponential backoff: 1s, 2s, 4s
			wait := retryBaseWait * time.Duration(1<<(attempt-1))
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(wait):
			}
		}

		resp, retryable, err := c.sendOnceClassified(ctx, payload, requestID)
		if err == nil {
			return resp, nil
		}

		lastErr = err
		if !retryable {
			return nil, lastErr
		}
		// retryable error — loop to next attempt
	}

	return nil, fmt.Errorf("batch send failed after %d attempts: %w", maxRetries, lastErr)
}

// sendOnce performs a single HTTP POST attempt and returns the parsed response.
func (c *CloudClient) sendOnce(ctx context.Context, payload *contracts.MigrationBatchPayload, requestID string) (*contracts.MigrationBatchResponse, error) {
	resp, _, err := c.sendOnceClassified(ctx, payload, requestID)
	return resp, err
}

// sendOnceClassified performs a single HTTP POST attempt.
// Returns (response, isRetryable, error).
func (c *CloudClient) sendOnceClassified(ctx context.Context, payload *contracts.MigrationBatchPayload, requestID string) (*contracts.MigrationBatchResponse, bool, error) {
	started := time.Now()
	tenantSlug := strings.TrimSpace(config.Get().TenantSlug)
	telemetry.SetDynamicTenantSlug(tenantSlug)
	ctx = telemetry.WithTenantSlug(ctx, tenantSlug)

	var entityName string
	var rowCount int64
	if payload != nil {
		entityName = string(payload.Domain)
		rowCount = int64(payload.RecordCount())
	}
	etlStatus := "error"
	defer func() {
		telemetry.RecordSAPETLBatch(ctx, tenantSlug, "upstream", entityName, etlStatus, rowCount, float64(time.Since(started).Microseconds())/1000.0)
	}()

	jsonData, err := json.Marshal(payload)
	if err != nil {
		return nil, false, fmt.Errorf("failed to marshal batch payload: %w", err)
	}

	// Gzip compress the JSON payload
	var compressed bytes.Buffer
	gz := gzip.NewWriter(&compressed)
	if _, err := gz.Write(jsonData); err != nil {
		return nil, false, fmt.Errorf("failed to gzip batch payload: %w", err)
	}
	if err := gz.Close(); err != nil {
		return nil, false, fmt.Errorf("failed to finalize gzip stream: %w", err)
	}

	c.mu.RLock()
	cfg := c.cfg
	c.mu.RUnlock()

	baseURL := strings.TrimRight(cfg.BaseURL, "/")
	if baseURL == "" {
		baseURL = strings.TrimRight(config.Get().Cloud.BaseURL, "/")
	}

	url := fmt.Sprintf("%s/api/v1/migration/batch", baseURL)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, &compressed)
	if err != nil {
		return nil, false, fmt.Errorf("failed to create http request: %w", err)
	}

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Content-Encoding", "gzip")
	req.Header.Set("X-Request-ID", requestID)

	if tenantSlug != "" {
		req.Header.Set("x-tenant-slug", tenantSlug)
		req.Header.Set("x-tenant-id", tenantSlug)
	} else {
		req.Header.Set("x-tenant-id", fmt.Sprintf("%d", cfg.OrganizationID))
	}
	req.Header.Set("x-organization-id", fmt.Sprintf("%d", cfg.OrganizationID))

	if cfg.APIKey != "" {
		req.Header.Set("Authorization", fmt.Sprintf("Bearer %s", cfg.APIKey))
		req.Header.Set("x-api-key", cfg.APIKey)
	}

	httpResp, err := c.httpClient.Do(req)
	if err != nil {
		// Network/timeout errors are always retryable
		return nil, true, fmt.Errorf("failed to dispatch request to cloud server %s: %w", url, err)
	}
	defer httpResp.Body.Close()

	bodyBytes, err := io.ReadAll(httpResp.Body)
	if err != nil {
		return nil, true, fmt.Errorf("failed to read cloud response: %w", err)
	}

	if httpResp.StatusCode < 200 || httpResp.StatusCode >= 300 {
		retryable := isRetryableStatus(httpResp.StatusCode)
		return nil, retryable, fmt.Errorf("cloud server returned error status %d: %s", httpResp.StatusCode, string(bodyBytes))
	}

	var batchResp contracts.MigrationBatchResponse
	if err := json.Unmarshal(bodyBytes, &batchResp); err != nil {
		return nil, false, fmt.Errorf("failed to decode cloud response JSON: %w (raw: %s)", err, string(bodyBytes))
	}

	etlStatus = "ok"
	return &batchResp, false, nil
}

// PingCloud tests connectivity and authentication against the cloud server.
func (c *CloudClient) PingCloud(ctx context.Context) (bool, string, error) {
	c.mu.RLock()
	baseURL := strings.TrimRight(c.cfg.BaseURL, "/")
	c.mu.RUnlock()

	if baseURL == "" {
		baseURL = strings.TrimRight(config.Get().Cloud.BaseURL, "/")
	}

	url := fmt.Sprintf("%s/health", baseURL)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return false, "", err
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return false, "", fmt.Errorf("cloud endpoint unreachable: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return false, fmt.Sprintf("Status %d", resp.StatusCode), nil
	}
	return true, "Connected", nil
}
