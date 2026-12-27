package middleware

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

const UserIDKey contextKey = "user_id"
const OrgIDKey contextKey = "organization_id"
const ClaimsKey contextKey = "jwt_claims"

type M2MClient struct {
	ClientID   string   `json:"client_id"`
	ClientName string   `json:"client_name"`
	TenantID   string   `json:"tenant_id"`
	Scopes     []string `json:"scopes"`
	IsActive   bool     `json:"is_active"`
	Token      string   `json:"token"`
}

type M2MRegistry struct {
	Clients []M2MClient `json:"clients"`
}

var m2mMutex sync.RWMutex

// loadM2MClients reads the JSON configuration file
func loadM2MClients() ([]M2MClient, error) {
	filePath := "config/m2m_clients.json"
	data, err := os.ReadFile(filePath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}

	var registry M2MRegistry
	if err := json.Unmarshal(data, &registry); err != nil {
		return nil, err
	}
	return registry.Clients, nil
}

// LoadM2MClients safely loads M2M clients
func LoadM2MClients() ([]M2MClient, error) {
	m2mMutex.RLock()
	defer m2mMutex.RUnlock()
	return loadM2MClients()
}

// SaveM2MClient registers or rotates only the matching tenant/client pair.
func SaveM2MClient(client M2MClient) error {
	m2mMutex.Lock()
	defer m2mMutex.Unlock()

	clients, err := loadM2MClients()
	if err != nil {
		return err
	}

	updated := false
	for i, c := range clients {
		if c.TenantID == client.TenantID && c.ClientID == client.ClientID {
			clients[i] = client
			updated = true
			break
		}
	}

	if !updated {
		clients = append(clients, client)
	}

	registry := M2MRegistry{
		Clients: clients,
	}

	data, err := json.MarshalIndent(registry, "", "  ")
	if err != nil {
		return err
	}

	// Ensure config dir exists
	err = os.MkdirAll("config", 0755)
	if err != nil {
		return err
	}

	return os.WriteFile("config/m2m_clients.json", data, 0600)
}

// GenerateM2MToken generates a long-lived JWT token for M2M communication
func GenerateM2MToken(clientID, clientName, tenantID string, scopes []string, durationYears int) (string, error) {
	jwtSecret := os.Getenv("JWT_SECRET")
	if jwtSecret == "" {
		return "", errors.New("JWT_SECRET not configured")
	}

	expirationTime := time.Now().AddDate(durationYears, 0, 0)

	claims := jwt.MapClaims{
		"iss":         "nembus-api",
		"sub":         clientID,
		"client_id":   clientID,
		"client_name": clientName,
		"tenant_id":   tenantID,
		"scopes":      scopes,
		"is_m2m":      true,
		"exp":         expirationTime.Unix(),
		"iat":         time.Now().Unix(),
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString([]byte(jwtSecret))
}

// JWTAuthMiddleware validates JWT tokens from the Authorization header
func JWTAuthMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		// Get the Authorization header or token query parameter (useful for WebSocket connections)
		authHeader := c.GetHeader("Authorization")
		var tokenString string
		if authHeader != "" {
			parts := strings.SplitN(authHeader, " ", 2)
			if len(parts) == 2 && parts[0] == "Bearer" {
				tokenString = parts[1]
			}
		}
		if tokenString == "" {
			tokenString = c.Query("token")
		}

		if tokenString == "" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Authorization header or token parameter required"})
			c.Abort()
			return
		}

		// Get JWT secret from environment
		jwtSecret := os.Getenv("JWT_SECRET")
		if jwtSecret == "" {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "JWT_SECRET not configured"})
			c.Abort()
			return
		}

		// Parse and validate the token
		token, err := jwt.Parse(tokenString, func(token *jwt.Token) (interface{}, error) {
			// Validate the signing method
			if _, ok := token.Method.(*jwt.SigningMethodHMAC); !ok {
				return nil, errors.New("unexpected signing method")
			}
			return []byte(jwtSecret), nil
		})

		if err != nil {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid token", "details": err.Error()})
			c.Abort()
			return
		}

		if !token.Valid {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid token"})
			c.Abort()
			return
		}

		// Extract claims
		claims, ok := token.Claims.(jwt.MapClaims)
		if !ok {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid token claims"})
			c.Abort()
			return
		}

		// Check token type - enforce strict identity isolation
	tokenType, _ := claims["token_type"].(string)
	if tokenType == "storefront_customer" {
		// Reject storefront_customer tokens from staff/admin pathways
		path := c.Request.URL.Path
		isStaffPath := strings.HasPrefix(path, "/api/admin") || strings.HasPrefix(path, "/api/internal")
		if isStaffPath {
			c.JSON(http.StatusForbidden, gin.H{"error": "Forbidden: storefront_customer tokens are not accepted in staff pathways. Use M2M or user JWT."})
			c.Abort()
			return
		}
		// For storefront customer paths, still set basic context but don't treat as M2M/user
		c.Set("is_m2m", false)
		c.Set("is_storefront_customer", true)
		// Extract customer identity for storefront use
		if sub, ok := claims["sub"].(string); ok {
			c.Set("customer_id", sub)
		}
		if orgID, ok := claims["organization_id"].(float64); ok {
			c.Set("organization_id", int32(orgID))
		}
		// Skip the rest of the M2M/user logic for storefront_customer tokens
		// that are used in storefront pathways
		c.Next()
		return
	}

	// Check if it's an M2M Token
	if isM2M, ok := claims["is_m2m"].(bool); ok && isM2M {
		clientID, _ := claims["client_id"].(string)
		if clientID == "" {
			clientID, _ = claims["sub"].(string)
		}

		if clientID == "" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid M2M token: missing client_id/sub"})
			c.Abort()
			return
		}

		// Tenant identity comes from the signed JWT, never the request header.
		tenantID, _ := claims["tenant_id"].(string)
		if tenantID == "" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid M2M token: missing tenant_id"})
			c.Abort()
			return
		}

		// Load clients from config (thread-safe)
		clients, err := LoadM2MClients()
		if err != nil {
			log.Printf("Error loading M2M clients: %v", err)
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Internal server error"})
			c.Abort()
			return
		}

		var matchedClient *M2MClient
		for _, client := range clients {
			if client.TenantID == tenantID && client.ClientID == clientID {
				matchedClient = &client
				break
			}
		}

		if matchedClient == nil {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized client"})
			c.Abort()
			return
		}

		if !matchedClient.IsActive {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Client is inactive"})
			c.Abort()
			return
		}

		// If client has a specific whitelisted token, check if it matches
		if matchedClient.Token != "" && matchedClient.Token != tokenString {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Token has been rotated/revoked"})
			c.Abort()
			return
		}

		// Inject client info into context
		c.Set("is_m2m", true)
		c.Set("client_id", matchedClient.ClientID)
		c.Set("client_name", matchedClient.ClientName)
		c.Set("scopes", matchedClient.Scopes)

		// Dynamically set x-tenant-id header so TenantMiddleware resolves it
		c.Request.Header.Set("x-tenant-id", matchedClient.TenantID)
	} else {
		// Standard User authentication
		c.Set("is_m2m", false)
		if userID, ok := claims["user_id"].(string); ok {
			c.Set(string(UserIDKey), userID)
		}
		if orgID, ok := claims["organization_id"]; ok {
			switch v := orgID.(type) {
			case float64:
				c.Set(string(OrgIDKey), int32(v))
			case int32:
				c.Set(string(OrgIDKey), v)
			case int:
				c.Set(string(OrgIDKey), int32(v))
			case int64:
				c.Set(string(OrgIDKey), int32(v))
			case string:
				if id, err := strconv.ParseInt(v, 10, 32); err == nil {
					c.Set(string(OrgIDKey), int32(id))
				}
			}
		}
	}

		c.Set(string(ClaimsKey), claims)
		if tokenUse, _ := claims["token_use"].(string); tokenUse == "kitchen_station" {
			allowed := (c.Request.Method == http.MethodGet && c.Request.URL.Path == "/api/kitchen/display/tasks") ||
				(c.Request.Method == http.MethodPatch && strings.HasPrefix(c.Request.URL.Path, "/api/kitchen/display/tasks/") && strings.HasSuffix(c.Request.URL.Path, "/status"))
			if !allowed {
				c.JSON(http.StatusForbidden, gin.H{"error": "station session is limited to its kitchen display"})
				c.Abort()
				return
			}
		}

		c.Next()
	}
}

// GetUserIDFromContext extracts user ID from Gin context
func GetUserIDFromContext(c *gin.Context) (string, bool) {
	userID, exists := c.Get(string(UserIDKey))
	if !exists {
		return "", false
	}
	userIDStr, ok := userID.(string)
	return userIDStr, ok
}

// GetOrganizationIDFromContext extracts organization ID from Gin context
func GetOrganizationIDFromContext(c *gin.Context) (int32, bool) {
	orgID, exists := c.Get(string(OrgIDKey))
	if !exists {
		return 0, false
	}
	orgIDInt, ok := orgID.(int32)
	return orgIDInt, ok
}

// GetClaimsFromContext extracts JWT claims from Gin context
func GetClaimsFromContext(c *gin.Context) (jwt.MapClaims, bool) {
	claims, exists := c.Get(string(ClaimsKey))
	if !exists {
		return nil, false
	}
	claimsMap, ok := claims.(jwt.MapClaims)
	return claimsMap, ok
}

// GenerateJWTToken generates a JWT token for a user with optional organization ID
func GenerateJWTToken(userID string, userLogin string, orgID ...int32) (string, error) {
	jwtSecret := os.Getenv("JWT_SECRET")
	if jwtSecret == "" {
		return "", errors.New("JWT_SECRET not configured")
	}

	// Set token expiration (24 hours)
	expirationTime := time.Now().Add(24 * time.Hour)

	var organizationID int32
	if len(orgID) > 0 {
		organizationID = orgID[0]
	}

	// Create claims
	claims := jwt.MapClaims{
		"user_id":         userID,
		"user_login":      userLogin,
		"organization_id": organizationID,
		"exp":             expirationTime.Unix(),
		"iat":             time.Now().Unix(),
	}
	return signUserClaims(claims)
}

// GenerateJWTTokenForTenant issues a user token bound to the tenant that authenticated the login.
func GenerateJWTTokenForTenant(userID string, userLogin string, tenantID string, orgID int32) (string, error) {
	jwtSecret := os.Getenv("JWT_SECRET")
	if jwtSecret == "" {
		return "", errors.New("JWT_SECRET not configured")
	}

	expirationTime := time.Now().Add(24 * time.Hour)
	claims := jwt.MapClaims{
		"user_id":         userID,
		"user_login":      userLogin,
		"organization_id": orgID,
		"tenant_id":       strings.ToLower(strings.TrimSpace(tenantID)),
		"exp":             expirationTime.Unix(),
		"iat":             time.Now().Unix(),
	}
	return signUserClaims(claims)
}

func signUserClaims(claims jwt.MapClaims) (string, error) {
	jwtSecret := os.Getenv("JWT_SECRET")
	if jwtSecret == "" {
		return "", errors.New("JWT_SECRET not configured")
	}

	// Create token
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)

	// Sign token with secret
	tokenString, err := token.SignedString([]byte(jwtSecret))
	if err != nil {
		return "", err
	}

	return tokenString, nil
}

// GenerateDevToken generates a development token with custom user ID and login
// This is a convenience function for testing
func GenerateDevToken(userID, userLogin string) (string, error) {
	return GenerateJWTToken(userID, userLogin)
}

// GenerateAuthorizationToken mints a short-lived JWT for supervisor override actions.
// The token is scoped to a specific permission code and optionally to a cashier ID.
// Default expiry is 5 minutes — enough time for the cashier to complete the action.
func GenerateAuthorizationToken(supervisorID int32, supervisorLogin, permissionCode string, cashierID *int32) (string, error) {
	jwtSecret := os.Getenv("JWT_SECRET")
	if jwtSecret == "" {
		return "", errors.New("JWT_SECRET not configured")
	}

	expiresAt := time.Now().Add(5 * time.Minute)

	claims := jwt.MapClaims{
		"is_authorization_token": true,
		"authorized_by_user_id":  supervisorID,
		"authorized_by_login":    supervisorLogin,
		"permission_code":        permissionCode,
		"exp":                    expiresAt.Unix(),
		"iat":                    time.Now().Unix(),
	}
	if cashierID != nil {
		claims["cashier_id"] = *cashierID
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString([]byte(jwtSecret))
}

// RequireAuthorizationToken returns a Gin middleware that enforces the presence of a valid
// supervisor authorization token in the X-Authorization-Token header.
// It checks:
//  1. The token is a valid JWT signed with JWT_SECRET
//  2. The claim "is_authorization_token" is true
//  3. The claim "permission_code" matches the required code
//  4. The token has not expired
//
// On success it stores "authorized_by_user_id" and "authorized_by_login" in the Gin context.
func RequireAuthorizationToken(permissionCode string) gin.HandlerFunc {
	return func(c *gin.Context) {
		tokenString := c.GetHeader("X-Authorization-Token")
		if tokenString == "" {
			c.JSON(http.StatusForbidden, gin.H{
				"error": "supervisor authorization required — provide X-Authorization-Token header",
			})
			c.Abort()
			return
		}

		jwtSecret := os.Getenv("JWT_SECRET")
		if jwtSecret == "" {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "JWT_SECRET not configured"})
			c.Abort()
			return
		}

		token, err := jwt.Parse(tokenString, func(token *jwt.Token) (interface{}, error) {
			if _, ok := token.Method.(*jwt.SigningMethodHMAC); !ok {
				return nil, errors.New("unexpected signing method")
			}
			return []byte(jwtSecret), nil
		})
		if err != nil || !token.Valid {
			c.JSON(http.StatusForbidden, gin.H{"error": "invalid or expired authorization token"})
			c.Abort()
			return
		}

		claims, ok := token.Claims.(jwt.MapClaims)
		if !ok {
			c.JSON(http.StatusForbidden, gin.H{"error": "malformed authorization token"})
			c.Abort()
			return
		}

		// Must be an authorization token, not a regular user session token
		isAuthToken, _ := claims["is_authorization_token"].(bool)
		if !isAuthToken {
			c.JSON(http.StatusForbidden, gin.H{"error": "token is not a supervisor authorization token"})
			c.Abort()
			return
		}

		// Permission code in the token must match the required code for this route
		tokenPermCode, _ := claims["permission_code"].(string)
		if tokenPermCode != permissionCode {
			c.JSON(http.StatusForbidden, gin.H{
				"error":        "authorization token does not cover the required permission",
				"required":     permissionCode,
				"token_covers": tokenPermCode,
			})
			c.Abort()
			return
		}

		// Inject supervisor context for downstream handlers / audit logging
		if userID, ok := claims["authorized_by_user_id"].(float64); ok {
			c.Set("authorized_by_user_id", int32(userID))
		}
		if login, ok := claims["authorized_by_login"].(string); ok {
			c.Set("authorized_by_login", login)
		}
		if cashierID, ok := claims["cashier_id"].(float64); ok {
			c.Set("authorization_cashier_id", int32(cashierID))
		}

		c.Next()
	}
}

// ParseOptionalAuthorizationToken extracts the supervisor user ID from X-Authorization-Token
// if the header is present and valid.
func ParseOptionalAuthorizationToken(c *gin.Context) (int32, bool) {
	if authUserID, exists := c.Get("authorized_by_user_id"); exists {
		if id, ok := authUserID.(int32); ok && id > 0 {
			return id, true
		}
	}
	tokenString := c.GetHeader("X-Authorization-Token")
	if tokenString == "" {
		return 0, false
	}
	jwtSecret := os.Getenv("JWT_SECRET")
	if jwtSecret == "" {
		return 0, false
	}
	token, err := jwt.Parse(tokenString, func(token *jwt.Token) (interface{}, error) {
		if _, ok := token.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("unexpected signing method")
		}
		return []byte(jwtSecret), nil
	})
	if err != nil || !token.Valid {
		return 0, false
	}
	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok {
		return 0, false
	}
	isAuthToken, _ := claims["is_authorization_token"].(bool)
	if !isAuthToken {
		return 0, false
	}
	if userID, ok := claims["authorized_by_user_id"].(float64); ok && int32(userID) > 0 {
		return int32(userID), true
	}
	return 0, false
}

// AgentAPIKeyMiddleware authenticates automated agents (such as sap-agent)
// using AGENT_API_KEY, MIGRATION_API_KEY, x-api-key header, or Bearer JWT token with Migrator/auto-user identity.
func AgentAPIKeyMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		apiKey := c.GetHeader("x-api-key")
		if apiKey == "" {
			apiKey = c.GetHeader("X-Agent-Key")
		}

		authHeader := c.GetHeader("Authorization")
		bearerToken := ""
		if strings.HasPrefix(authHeader, "Bearer ") {
			bearerToken = strings.TrimPrefix(authHeader, "Bearer ")
		}

		expectedKey := os.Getenv("AGENT_API_KEY")
		if expectedKey == "" {
			expectedKey = os.Getenv("MIGRATION_API_KEY")
		}

		// 1. Check direct API Key
		if expectedKey != "" && apiKey != "" && apiKey == expectedKey {
			c.Set("agent_authenticated", true)
			c.Set("agent_identity", "sap-agent-system")
			c.Next()
			return
		}

		// 2. Check Bearer Token (JWT for Migrator / auto-user / service user)
		if bearerToken != "" {
			jwtSecret := os.Getenv("JWT_SECRET")
			if jwtSecret != "" {
				token, err := jwt.Parse(bearerToken, func(token *jwt.Token) (interface{}, error) {
					if _, ok := token.Method.(*jwt.SigningMethodHMAC); !ok {
						return nil, errors.New("unexpected signing method")
					}
					return []byte(jwtSecret), nil
				})

				if err == nil && token.Valid {
					if claims, ok := token.Claims.(jwt.MapClaims); ok {
						c.Set(string(ClaimsKey), claims)
						if login, ok := claims["user_login"].(string); ok {
							c.Set("user_login", login)
						}
						c.Set("agent_authenticated", true)
						c.Next()
						return
					}
				}
			}
		}

		// 3. Fallback in development mode if no key configured
		env := os.Getenv("ENV")
		if expectedKey == "" && (env == "development" || env == "dev" || env == "") {
			c.Set("agent_authenticated", true)
			c.Set("agent_identity", "sap-agent-dev")
			c.Next()
			return
		}

		c.JSON(http.StatusUnauthorized, gin.H{
			"error": "Unauthorized: valid x-api-key or Migrator Bearer token required for agent operations",
		})
		c.Abort()
	}
}
