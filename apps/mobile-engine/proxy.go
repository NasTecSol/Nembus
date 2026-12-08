package mobileengine

import (
	"crypto/tls"
	"io"
	"net"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

const (
	defaultProxyTimeout     = 60 * time.Second
	zatcaOnboardTimeout     = 300 * time.Second
	offlineRequiredErrorMsg = "OFFLINE_REQUIRED_ONLINE"
)

var (
	sharedProxyTransport = &http.Transport{
		Proxy: http.ProxyFromEnvironment,
		DialContext: (&net.Dialer{
			Timeout:   10 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          64,
		MaxIdleConnsPerHost:   16,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
		TLSClientConfig: &tls.Config{
			MinVersion: tls.VersionTLS12,
		},
	}

	defaultProxyClient = &http.Client{
		Transport:     sharedProxyTransport,
		Timeout:       defaultProxyTimeout,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}

	zatcaOnboardProxyClient = &http.Client{
		Transport:     sharedProxyTransport,
		Timeout:       zatcaOnboardTimeout,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}

	// Explicitly allowlisted request headers forwarded to Cloud upstream.
	// X-Local-Engine-Token is intentionally excluded and also explicitly stripped.
	proxyForwardRequestHeaders = []string{
		"Authorization",
		"x-tenant-id",
		"x-tenant-slug",
		"Content-Type",
		"Accept",
		"Accept-Language",
	}

	hopByHopHeaders = map[string]bool{
		"connection":          true,
		"keep-alive":          true,
		"proxy-authenticate":  true,
		"proxy-authorization": true,
		"te":                  true,
		"trailers":            true,
		"transfer-encoding":   true,
		"upgrade":             true,
	}
)

// registerProxyRoutes registers Tier-2 transparent reverse proxy routes on the /api
// group and installs a NoRoute fallback that proxies any unmatched /api/* paths to Cloud.
func (e *EngineInstance) registerProxyRoutes(router *gin.Engine, api *gin.RouterGroup) {
	if api != nil {
		for _, prefix := range []string{"/tenants", "/zatca", "/organizations", "/reports"} {
			api.Any(prefix, e.handleCloudProxy)
			api.Any(prefix+"/*path", e.handleCloudProxy)
		}
	}

	if router != nil {
		router.NoRoute(func(c *gin.Context) {
			reqPath := c.Request.URL.Path
			if strings.HasPrefix(reqPath, "/api/") || reqPath == "/api" {
				e.handleCloudProxy(c)
				return
			}
			c.JSON(http.StatusNotFound, apiResponse{
				Code:    http.StatusNotFound,
				Message: "NOT_FOUND",
				Data:    nil,
			})
		})
	}
}

func proxyTimeoutForPath(path string) time.Duration {
	lower := strings.ToLower(path)
	if strings.HasPrefix(lower, "/api/zatca/") && strings.Contains(lower, "/onboard") {
		return zatcaOnboardTimeout
	}
	return defaultProxyTimeout
}

func proxyClientForPath(path string) *http.Client {
	if proxyTimeoutForPath(path) == zatcaOnboardTimeout {
		return zatcaOnboardProxyClient
	}
	return defaultProxyClient
}

func writeOfflineProxyError(c *gin.Context) {
	c.JSON(http.StatusServiceUnavailable, apiResponse{
		Code:    http.StatusServiceUnavailable,
		Message: offlineRequiredErrorMsg,
		Data:    nil,
	})
}

func (e *EngineInstance) handleCloudProxy(c *gin.Context) {
	rawPath := c.Request.URL.Path
	escapedPath := c.Request.URL.EscapedPath()
	lowerRaw := strings.ToLower(rawPath)
	lowerEscaped := strings.ToLower(escapedPath)
	lowerRawPath := strings.ToLower(c.Request.URL.RawPath)
	if strings.Contains(lowerRaw, "..") || strings.Contains(lowerRaw, "%2e%2e") ||
		strings.Contains(lowerEscaped, "..") || strings.Contains(lowerEscaped, "%2e%2e") ||
		strings.Contains(lowerRawPath, "..") || strings.Contains(lowerRawPath, "%2e%2e") {
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "INVALID_PROXY_PATH",
			Data:    nil,
		})
		return
	}

	cleaned := path.Clean(rawPath)
	if cleaned != "/api" && !strings.HasPrefix(cleaned, "/api/") {
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "INVALID_PROXY_PATH",
			Data:    nil,
		})
		return
	}

	cloudBase := strings.TrimRight(strings.TrimSpace(e.CloudURL()), "/")
	if cloudBase == "" {
		writeOfflineProxyError(c)
		return
	}

	parsedBase, err := url.Parse(cloudBase)
	if err != nil || parsedBase.Scheme == "" || parsedBase.Host == "" {
		writeOfflineProxyError(c)
		return
	}

	targetURL := cloudBase + cleaned
	if rawQuery := c.Request.URL.RawQuery; rawQuery != "" {
		targetURL += "?" + rawQuery
	}

	upstreamReq, err := http.NewRequestWithContext(c.Request.Context(), c.Request.Method, targetURL, c.Request.Body)
	if err != nil {
		writeOfflineProxyError(c)
		return
	}
	if c.Request.ContentLength > 0 {
		upstreamReq.ContentLength = c.Request.ContentLength
	}

	for _, hdr := range proxyForwardRequestHeaders {
		for _, val := range c.Request.Header.Values(hdr) {
			if val != "" {
				upstreamReq.Header.Add(hdr, val)
			}
		}
	}

	// CRITICAL SECURITY: Ensure the local engine secret NEVER leaves the device.
	upstreamReq.Header.Del(localEngineTokenHeader)
	upstreamReq.Header.Del("x-local-engine-token")

	client := proxyClientForPath(cleaned)
	resp, err := client.Do(upstreamReq)
	if err != nil {
		writeOfflineProxyError(c)
		return
	}
	defer resp.Body.Close()

	dstHeaders := c.Writer.Header()
	for k, vals := range resp.Header {
		lowerK := strings.ToLower(k)
		if hopByHopHeaders[lowerK] || strings.HasPrefix(lowerK, "access-control-") || lowerK == "vary" {
			continue
		}
		for _, v := range vals {
			dstHeaders.Add(k, v)
		}
	}

	c.Status(resp.StatusCode)
	_, _ = io.Copy(c.Writer, resp.Body)
}
