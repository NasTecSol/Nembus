package mobileengine

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"
)

const (
	cloudAuthTimeout       = 8 * time.Second
	localOfflineJWTTTL     = 24 * time.Hour
	localHMACSecretSize    = 32
	offlineRequiredMessage = "OFFLINE_REQUIRED_ONLINE"
)

type loginRequest struct {
	UserLogin  string `json:"user_login"`
	Username   string `json:"username"`
	Email      string `json:"email"`
	Password   string `json:"password"`
	TenantSlug string `json:"tenant_slug"`
	TenantID   string `json:"tenant_id"`
}

// registerAuthRoutes mounts the online-first + offline-bcrypt fallback auth
// endpoints onto the authenticated /api router group.
func (e *EngineInstance) registerAuthRoutes(api *gin.RouterGroup) {
	if db := e.dbConn(); db != nil {
		_, _ = ensureLocalHMACSecret(context.Background(), db)
	}

	auth := api.Group("/auth")
	auth.POST("/login", e.handleAuthLogin)
	auth.POST("/reauth", e.handleAuthReauth)
}

func (e *EngineInstance) handleAuthLogin(c *gin.Context) {
	rawBody, req, ok := parseLoginRequest(c)
	if !ok {
		return
	}

	cloudBase := strings.TrimRight(strings.TrimSpace(e.CloudURL()), "/")
	if cloudBase != "" {
		respBody, statusCode, contentType, err := e.forwardCloudLogin(c, cloudBase, rawBody, req)
		if err == nil {
			if statusCode == http.StatusUnauthorized || statusCode == http.StatusForbidden {
				writeSanitizedUpstreamResponse(c, statusCode, contentType, respBody)
				return
			}
			if statusCode >= 200 && statusCode < 300 {
				if db := e.dbConn(); db != nil {
					_ = e.cacheOnlineLoginUser(c.Request.Context(), db, req, respBody)
				}
				if tok := extractTokenFromAuthResponse(respBody); tok != "" {
					e.SetSyncAuthToken(tok)
				}
				writeSanitizedUpstreamResponse(c, statusCode, contentType, respBody)
				return
			}
			writeSanitizedUpstreamResponse(c, statusCode, contentType, respBody)
			return
		}
		// Upstream is unreachable (network error / timeout) -> fall through to offline cache.
	}

	e.handleOfflineLoginFallback(c, req)
}

func (e *EngineInstance) handleAuthReauth(c *gin.Context) {
	rawBody, req, ok := parseLoginRequest(c)
	if !ok {
		return
	}

	cloudBase := strings.TrimRight(strings.TrimSpace(e.CloudURL()), "/")
	if cloudBase == "" {
		c.JSON(http.StatusServiceUnavailable, apiResponse{
			Code:    http.StatusServiceUnavailable,
			Message: offlineRequiredMessage,
			Data:    nil,
		})
		return
	}

	respBody, statusCode, contentType, err := e.forwardCloudLogin(c, cloudBase, rawBody, req)
	if err != nil {
		c.JSON(http.StatusServiceUnavailable, apiResponse{
			Code:    http.StatusServiceUnavailable,
			Message: offlineRequiredMessage,
			Data:    nil,
		})
		return
	}

	if statusCode >= 200 && statusCode < 300 {
		if db := e.dbConn(); db != nil {
			_ = e.cacheOnlineLoginUser(c.Request.Context(), db, req, respBody)
		}
		if tok := extractTokenFromAuthResponse(respBody); tok != "" {
			e.SetSyncAuthToken(tok)
		}
	}
	writeSanitizedUpstreamResponse(c, statusCode, contentType, respBody)
}

func parseLoginRequest(c *gin.Context) ([]byte, loginRequest, bool) {
	rawBody, err := io.ReadAll(io.LimitReader(c.Request.Body, 1<<20))
	if err != nil {
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "INVALID_REQUEST_BODY",
			Data:    nil,
		})
		return nil, loginRequest{}, false
	}

	var req loginRequest
	if err := json.Unmarshal(rawBody, &req); err != nil {
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "INVALID_JSON_PAYLOAD",
			Data:    nil,
		})
		return nil, loginRequest{}, false
	}

	req.UserLogin = strings.TrimSpace(req.UserLogin)
	req.Username = strings.TrimSpace(req.Username)
	req.Email = strings.TrimSpace(req.Email)
	req.TenantSlug = strings.TrimSpace(req.TenantSlug)
	req.TenantID = strings.TrimSpace(req.TenantID)

	if req.Username == "" && req.UserLogin != "" {
		req.Username = req.UserLogin
	}
	if req.Email == "" && strings.Contains(req.UserLogin, "@") {
		req.Email = req.UserLogin
	}

	if (req.Username == "" && req.Email == "") || req.Password == "" {
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "USERNAME_AND_PASSWORD_REQUIRED",
			Data:    nil,
		})
		return nil, loginRequest{}, false
	}

	return rawBody, req, true
}

func (e *EngineInstance) forwardCloudLogin(c *gin.Context, cloudBase string, rawBody []byte, req loginRequest) ([]byte, int, string, error) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), cloudAuthTimeout)
	defer cancel()

	targetURL := cloudBase + "/api/auth/login"
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, targetURL, bytes.NewReader(rawBody))
	if err != nil {
		return nil, 0, "", err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "application/json")

	tenantID := strings.TrimSpace(c.GetHeader("x-tenant-id"))
	if tenantID == "" {
		tenantID = req.TenantID
	}
	tenantSlug := strings.TrimSpace(c.GetHeader("x-tenant-slug"))
	if tenantSlug == "" {
		tenantSlug = req.TenantSlug
	}
	if tenantID != "" {
		httpReq.Header.Set("x-tenant-id", tenantID)
	}
	if tenantSlug != "" {
		httpReq.Header.Set("x-tenant-slug", tenantSlug)
	}

	client := &http.Client{Timeout: cloudAuthTimeout}
	resp, err := client.Do(httpReq)
	if err != nil {
		return nil, 0, "", err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, 0, "", err
	}
	return body, resp.StatusCode, resp.Header.Get("Content-Type"), nil
}

func writeSanitizedUpstreamResponse(c *gin.Context, statusCode int, contentType string, rawBody []byte) {
	if len(rawBody) == 0 {
		c.Status(statusCode)
		return
	}

	var parsed interface{}
	if err := json.Unmarshal(rawBody, &parsed); err == nil {
		stripSensitiveFields(parsed)
		c.JSON(statusCode, parsed)
		return
	}

	if contentType == "" {
		contentType = "application/json; charset=utf-8"
	}
	c.Data(statusCode, contentType, rawBody)
}

func stripSensitiveFields(v interface{}) {
	switch node := v.(type) {
	case map[string]interface{}:
		delete(node, "password_hash")
		delete(node, "offline_password_hash")
		delete(node, "offline_pin_hash")
		delete(node, "password")
		for _, child := range node {
			stripSensitiveFields(child)
		}
	case []interface{}:
		for _, item := range node {
			stripSensitiveFields(item)
		}
	}
}

func (e *EngineInstance) cacheOnlineLoginUser(ctx context.Context, db *sql.DB, req loginRequest, respBody []byte) error {
	hashBytes, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		return fmt.Errorf("bcrypt hash: %w", err)
	}
	offlineHash := string(hashBytes)

	profile := extractUserProfileFromCloudResponse(respBody)

	username := firstNonEmpty(stringVal(profile["username"]), req.Username)
	email := firstNonEmpty(stringVal(profile["email"]), req.Email)
	if username == "" {
		username = email
	}
	firstName := stringVal(profile["first_name"])
	lastName := stringVal(profile["last_name"])
	role := firstNonEmpty(stringVal(profile["role"]), extractRoleFromNested(profile))
	tenantID := firstNonEmpty(stringVal(profile["tenant_id"]), req.TenantID, req.TenantSlug)
	orgID := int64Val(profile["organization_id"])
	if orgID <= 0 {
		orgID = 1
	}
	cloudUserID := int64Val(profile["id"])
	now := time.Now().UTC().Format(time.RFC3339)

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// Look up existing user by username or email.
	var existingID int64
	var existingMeta sql.NullString
	lookupErr := tx.QueryRowContext(ctx, `
		SELECT id, COALESCE(metadata, '{}')
		FROM users
		WHERE (username != '' AND LOWER(username) = LOWER(?))
		   OR (? != '' AND email != '' AND LOWER(email) = LOWER(?))
		LIMIT 1
	`, username, email, email).Scan(&existingID, &existingMeta)

	meta := map[string]interface{}{}
	if existingMeta.Valid && strings.TrimSpace(existingMeta.String) != "" {
		_ = json.Unmarshal([]byte(existingMeta.String), &meta)
	}
	if role != "" {
		meta["role"] = role
	}
	metaBytes, _ := json.Marshal(meta)

	if lookupErr == nil && existingID > 0 {
		_, err = tx.ExecContext(ctx, `
			UPDATE users
			SET offline_password_hash = ?,
			    tenant_id = CASE WHEN ? != '' THEN ? ELSE tenant_id END,
			    email = CASE WHEN ? != '' THEN ? ELSE email END,
			    first_name = CASE WHEN ? != '' THEN ? ELSE first_name END,
			    last_name = CASE WHEN ? != '' THEN ? ELSE last_name END,
			    metadata = ?,
			    last_online_login_at = ?,
			    updated_at = ?
			WHERE id = ?
		`, offlineHash, tenantID, tenantID, email, email, firstName, firstName, lastName, lastName, string(metaBytes), now, now, existingID)
		if err != nil {
			return err
		}
		return tx.Commit()
	}

	// Ensure referenced organization exists before inserting user.
	if _, err := tx.ExecContext(ctx, `
		INSERT OR IGNORE INTO organizations (id, name, code, is_active)
		VALUES (?, ?, ?, 1)
	`, orgID, fmt.Sprintf("Organization %d", orgID), fmt.Sprintf("ORG-%d", orgID)); err != nil {
		return err
	}

	if cloudUserID > 0 {
		_, err = tx.ExecContext(ctx, `
			INSERT INTO users (
				id, organization_id, username, email, password_hash,
				first_name, last_name, is_active, metadata,
				offline_password_hash, tenant_id, last_online_login_at,
				created_at, updated_at
			) VALUES (?, ?, ?, ?, '', ?, ?, 1, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(id) DO UPDATE SET
				username = excluded.username,
				email = CASE WHEN excluded.email != '' THEN excluded.email ELSE users.email END,
				first_name = CASE WHEN excluded.first_name != '' THEN excluded.first_name ELSE users.first_name END,
				last_name = CASE WHEN excluded.last_name != '' THEN excluded.last_name ELSE users.last_name END,
				metadata = excluded.metadata,
				offline_password_hash = excluded.offline_password_hash,
				tenant_id = CASE WHEN excluded.tenant_id != '' THEN excluded.tenant_id ELSE users.tenant_id END,
				last_online_login_at = excluded.last_online_login_at,
				updated_at = excluded.updated_at
		`, cloudUserID, orgID, username, email, firstName, lastName, string(metaBytes), offlineHash, tenantID, now, now, now)
	} else {
		_, err = tx.ExecContext(ctx, `
			INSERT INTO users (
				organization_id, username, email, password_hash,
				first_name, last_name, is_active, metadata,
				offline_password_hash, tenant_id, last_online_login_at,
				created_at, updated_at
			) VALUES (?, ?, ?, '', ?, ?, 1, ?, ?, ?, ?, ?, ?)
		`, orgID, username, email, firstName, lastName, string(metaBytes), offlineHash, tenantID, now, now, now)
	}
	if err != nil {
		return err
	}

	return tx.Commit()
}

func (e *EngineInstance) handleOfflineLoginFallback(c *gin.Context, req loginRequest) {
	db := e.dbConn()
	if db == nil {
		c.JSON(http.StatusServiceUnavailable, apiResponse{
			Code:    http.StatusServiceUnavailable,
			Message: "DB_NOT_READY",
			Data:    nil,
		})
		return
	}

	identifier := firstNonEmpty(req.Username, req.Email)
	tenantFilter := firstNonEmpty(strings.TrimSpace(c.GetHeader("x-tenant-id")), strings.TrimSpace(c.GetHeader("x-tenant-slug")), req.TenantID, req.TenantSlug)

	var (
		userID        int64
		username      string
		email         sql.NullString
		firstName     sql.NullString
		lastName      sql.NullString
		isActive      bool
		tenantID      sql.NullString
		offlineHash   sql.NullString
		metadataRaw   sql.NullString
		roleFromTable sql.NullString
	)

	query := `
		SELECT
			u.id,
			u.username,
			u.email,
			u.first_name,
			u.last_name,
			u.is_active,
			u.tenant_id,
			u.offline_password_hash,
			u.metadata,
			COALESCE((
				SELECT r.code
				FROM user_roles ur
				JOIN roles r ON r.id = ur.role_id
				WHERE ur.user_id = u.id
				ORDER BY ur.id ASC
				LIMIT 1
			), '') AS role_code
		FROM users u
		WHERE u.is_active = 1
		  AND (LOWER(u.username) = LOWER(?) OR (u.email != '' AND LOWER(u.email) = LOWER(?)))
		  AND (? = '' OR u.tenant_id = '' OR LOWER(u.tenant_id) = LOWER(?))
		LIMIT 1
	`
	err := db.QueryRowContext(c.Request.Context(), query, identifier, identifier, tenantFilter, tenantFilter).Scan(
		&userID, &username, &email, &firstName, &lastName,
		&isActive, &tenantID, &offlineHash, &metadataRaw, &roleFromTable,
	)
	if errors.Is(err, sql.ErrNoRows) {
		c.JSON(http.StatusUnauthorized, apiResponse{
			Code:    http.StatusUnauthorized,
			Message: "INVALID_CREDENTIALS",
			Data:    nil,
		})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, apiResponse{
			Code:    http.StatusInternalServerError,
			Message: "OFFLINE_AUTH_QUERY_FAILED",
			Data:    nil,
		})
		return
	}

	if strings.TrimSpace(offlineHash.String) == "" {
		c.JSON(http.StatusUnauthorized, apiResponse{
			Code:    http.StatusUnauthorized,
			Message: "OFFLINE_CREDENTIALS_NOT_CACHED",
			Data:    nil,
		})
		return
	}

	if err := bcrypt.CompareHashAndPassword([]byte(offlineHash.String), []byte(req.Password)); err != nil {
		c.JSON(http.StatusUnauthorized, apiResponse{
			Code:    http.StatusUnauthorized,
			Message: "INVALID_CREDENTIALS",
			Data:    nil,
		})
		return
	}

	role := resolveUserRole(roleFromTable.String, metadataRaw.String)
	resolvedTenant := firstNonEmpty(tenantID.String, tenantFilter)

	now := time.Now().UTC()
	claims := map[string]interface{}{
		"sub":       strconv.FormatInt(userID, 10),
		"user_id":   userID,
		"username":  username,
		"role":      role,
		"tenant_id": resolvedTenant,
		"offline":   true,
		"iat":       now.Unix(),
		"exp":       now.Add(localOfflineJWTTTL).Unix(),
	}

	tokenStr, err := signLocalOfflineJWT(c.Request.Context(), db, claims)
	if err != nil {
		c.JSON(http.StatusInternalServerError, apiResponse{
			Code:    http.StatusInternalServerError,
			Message: "LOCAL_JWT_SIGN_FAILED",
			Data:    nil,
		})
		return
	}

	e.PauseSyncForAuth("offline session requires online re-authentication before cloud sync")

	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data: map[string]interface{}{
			"token":   tokenStr,
			"offline": true,
			"user": map[string]interface{}{
				"id":         userID,
				"username":   username,
				"email":      email.String,
				"first_name": firstName.String,
				"last_name":  lastName.String,
				"role":       role,
				"is_active":  isActive,
				"tenant_id":  resolvedTenant,
			},
		},
	})
}

func ensureLocalHMACSecret(ctx context.Context, db *sql.DB) ([]byte, error) {
	if db == nil {
		return nil, errors.New("db is nil")
	}

	if _, err := db.ExecContext(ctx, `
		CREATE TABLE IF NOT EXISTS local_auth_secrets (
			id INTEGER PRIMARY KEY CHECK (id = 1),
			hmac_secret BLOB NOT NULL,
			created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
		)
	`); err != nil {
		return nil, fmt.Errorf("create local_auth_secrets: %w", err)
	}

	var secret []byte
	err := db.QueryRowContext(ctx, `SELECT hmac_secret FROM local_auth_secrets WHERE id = 1`).Scan(&secret)
	if err == nil && len(secret) == localHMACSecretSize {
		return secret, nil
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, fmt.Errorf("query local_auth_secrets: %w", err)
	}

	newSecret := make([]byte, localHMACSecretSize)
	if _, err := rand.Read(newSecret); err != nil {
		return nil, fmt.Errorf("generate random hmac secret: %w", err)
	}

	if _, err := db.ExecContext(ctx, `
		INSERT OR IGNORE INTO local_auth_secrets (id, hmac_secret) VALUES (1, ?)
	`, newSecret); err != nil {
		return nil, fmt.Errorf("insert local_auth_secrets: %w", err)
	}

	if err := db.QueryRowContext(ctx, `SELECT hmac_secret FROM local_auth_secrets WHERE id = 1`).Scan(&secret); err != nil {
		return nil, fmt.Errorf("reload local_auth_secrets: %w", err)
	}
	if len(secret) != localHMACSecretSize {
		return nil, errors.New("invalid local hmac secret length")
	}
	return secret, nil
}

func signLocalOfflineJWT(ctx context.Context, db *sql.DB, claims map[string]interface{}) (string, error) {
	secret, err := ensureLocalHMACSecret(ctx, db)
	if err != nil {
		return "", err
	}

	headerBytes, err := json.Marshal(map[string]string{
		"alg": "HS256",
		"typ": "JWT",
	})
	if err != nil {
		return "", err
	}
	payloadBytes, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}

	enc := base64.RawURLEncoding
	signingInput := enc.EncodeToString(headerBytes) + "." + enc.EncodeToString(payloadBytes)

	mac := hmac.New(sha256.New, secret)
	_, _ = mac.Write([]byte(signingInput))
	sig := enc.EncodeToString(mac.Sum(nil))

	return signingInput + "." + sig, nil
}

// VerifyLocalOfflineJWT validates a device-local HS256 JWT issued by offline
// login against the 32-byte random secret stored in SQLite local_auth_secrets.
func VerifyLocalOfflineJWT(db *sql.DB, tokenStr string) (map[string]interface{}, error) {
	if db == nil {
		return nil, errors.New("db is nil")
	}
	parts := strings.Split(strings.TrimSpace(tokenStr), ".")
	if len(parts) != 3 {
		return nil, errors.New("invalid jwt format")
	}

	enc := base64.RawURLEncoding
	headerBytes, err := enc.DecodeString(parts[0])
	if err != nil {
		return nil, fmt.Errorf("decode jwt header: %w", err)
	}
	var header map[string]interface{}
	if err := json.Unmarshal(headerBytes, &header); err != nil {
		return nil, fmt.Errorf("parse jwt header: %w", err)
	}
	if stringVal(header["alg"]) != "HS256" {
		return nil, fmt.Errorf("unsupported jwt alg: %v", header["alg"])
	}

	var secret []byte
	if err := db.QueryRow(`SELECT hmac_secret FROM local_auth_secrets WHERE id = 1`).Scan(&secret); err != nil {
		return nil, fmt.Errorf("load local hmac secret: %w", err)
	}
	if len(secret) != localHMACSecretSize {
		return nil, errors.New("invalid local hmac secret")
	}

	providedSig, err := enc.DecodeString(parts[2])
	if err != nil {
		return nil, fmt.Errorf("decode jwt signature: %w", err)
	}

	signingInput := parts[0] + "." + parts[1]
	mac := hmac.New(sha256.New, secret)
	_, _ = mac.Write([]byte(signingInput))
	expectedSig := mac.Sum(nil)
	if !hmac.Equal(providedSig, expectedSig) {
		return nil, errors.New("invalid jwt signature")
	}

	payloadBytes, err := enc.DecodeString(parts[1])
	if err != nil {
		return nil, fmt.Errorf("decode jwt payload: %w", err)
	}
	var claims map[string]interface{}
	if err := json.Unmarshal(payloadBytes, &claims); err != nil {
		return nil, fmt.Errorf("parse jwt payload: %w", err)
	}

	exp := int64Val(claims["exp"])
	if exp <= 0 {
		return nil, errors.New("jwt missing exp claim")
	}
	if time.Now().UTC().Unix() >= exp {
		return nil, errors.New("jwt expired")
	}

	return claims, nil
}

func extractTokenFromAuthResponse(respBody []byte) string {
	var root map[string]interface{}
	if err := json.Unmarshal(respBody, &root); err != nil {
		return ""
	}
	if dataStr, ok := root["data"].(string); ok {
		if trimmed := strings.TrimSpace(dataStr); trimmed != "" {
			return trimmed
		}
	}
	if dataMap, ok := root["data"].(map[string]interface{}); ok {
		if tok := firstNonEmpty(
			stringVal(dataMap["token"]),
			stringVal(dataMap["access_token"]),
			stringVal(dataMap["jwt"]),
		); tok != "" {
			return tok
		}
	}
	return firstNonEmpty(
		stringVal(root["token"]),
		stringVal(root["access_token"]),
		stringVal(root["jwt"]),
	)
}

func decodeJWTPayloadClaims(token string) map[string]interface{} {
	parts := strings.Split(strings.TrimSpace(token), ".")
	if len(parts) != 3 {
		return nil
	}
	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil
	}
	var claims map[string]interface{}
	if err := json.Unmarshal(payloadBytes, &claims); err != nil {
		return nil
	}
	return claims
}

func extractUserProfileFromCloudResponse(respBody []byte) map[string]interface{} {
	var root map[string]interface{}
	if err := json.Unmarshal(respBody, &root); err != nil {
		return map[string]interface{}{}
	}
	if dataStr, ok := root["data"].(string); ok {
		if claims := decodeJWTPayloadClaims(dataStr); claims != nil {
			if _, hasID := claims["id"]; !hasID {
				if uid, ok := claims["user_id"]; ok {
					claims["id"] = uid
				}
			}
			return claims
		}
	}
	if dataMap, ok := root["data"].(map[string]interface{}); ok {
		if userMap, ok := dataMap["user"].(map[string]interface{}); ok {
			return userMap
		}
		return dataMap
	}
	if userMap, ok := root["user"].(map[string]interface{}); ok {
		return userMap
	}
	return root
}

func extractRoleFromNested(profile map[string]interface{}) string {
	if roles, ok := profile["roles"].([]interface{}); ok && len(roles) > 0 {
		if s, ok := roles[0].(string); ok {
			return strings.TrimSpace(s)
		}
		if rm, ok := roles[0].(map[string]interface{}); ok {
			return firstNonEmpty(stringVal(rm["code"]), stringVal(rm["name"]))
		}
	}
	return ""
}

func resolveUserRole(roleFromTable, metadataRaw string) string {
	if r := strings.TrimSpace(roleFromTable); r != "" {
		return r
	}
	if strings.TrimSpace(metadataRaw) != "" {
		var meta map[string]interface{}
		if err := json.Unmarshal([]byte(metadataRaw), &meta); err == nil {
			if r := stringVal(meta["role"]); r != "" {
				return r
			}
		}
	}
	return ""
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if trimmed := strings.TrimSpace(v); trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func stringVal(v interface{}) string {
	switch x := v.(type) {
	case string:
		return strings.TrimSpace(x)
	case fmt.Stringer:
		return strings.TrimSpace(x.String())
	default:
		return ""
	}
}

func int64Val(v interface{}) int64 {
	switch x := v.(type) {
	case int64:
		return x
	case int:
		return int64(x)
	case float64:
		return int64(x)
	case json.Number:
		n, _ := x.Int64()
		return n
	case string:
		n, _ := strconv.ParseInt(strings.TrimSpace(x), 10, 64)
		return n
	default:
		return 0
	}
}
