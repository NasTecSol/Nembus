package appclip

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrTokenNotFound = errors.New("app clip token not found")
	ErrTokenExpired  = errors.New("app clip token expired or revoked")
)

const (
	TokenTypeOrder      = "order"
	TokenTypePriceCheck = "price_check"
)

// TokenRecord represents a row in master DB table app_clip_tokens.
type TokenRecord struct {
	Token        string          `json:"token"`
	TokenType    string          `json:"token_type"`
	TenantSlug   string          `json:"tenant_slug"`
	StoreID      int64           `json:"store_id"`
	OrderID      string          `json:"order_id,omitempty"`
	OrderNumber  string          `json:"order_number,omitempty"`
	ShopName     string          `json:"shop_name,omitempty"`
	Currency     string          `json:"currency,omitempty"`
	SnapshotJSON json.RawMessage `json:"snapshot_json,omitempty"`
	CreatedAt    time.Time       `json:"created_at"`
	ExpiresAt    *time.Time      `json:"expires_at,omitempty"`
	RevokedAt    *time.Time      `json:"revoked_at,omitempty"`
}

// CreateOrderTokenInput captures POS checkout metadata for an order tracking token.
type CreateOrderTokenInput struct {
	TenantSlug   string
	StoreID      int64
	OrderID      string
	OrderNumber  string
	ShopName     string
	Currency     string
	SnapshotJSON json.RawMessage
	TTL          time.Duration
}

// Store defines persistence operations for App Clip tokens and Live Activity push tokens.
type Store interface {
	EnsureSchema(ctx context.Context) error
	CreateOrderToken(ctx context.Context, in CreateOrderTokenInput) (*TokenRecord, error)
	GetActiveToken(ctx context.Context, token string, expectedType string) (*TokenRecord, error)
	GetOrCreatePriceCheckToken(ctx context.Context, tenantSlug string, storeID int64, shopName, currency string) (*TokenRecord, error)
	RegeneratePriceCheckToken(ctx context.Context, tenantSlug string, storeID int64, shopName, currency string) (*TokenRecord, error)
	UpsertPushToken(ctx context.Context, orderToken, pushToken, platform, environment string) error
}

// PGStore implements Store backed by the master PostgreSQL pool.
type PGStore struct {
	pool *pgxpool.Pool
}

func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

// EnsureSchema creates master-DB tables for App Clip tokens idempotently.
func (s *PGStore) EnsureSchema(ctx context.Context) error {
	if s.pool == nil {
		return errors.New("master pool is nil")
	}
	const ddl = `
CREATE TABLE IF NOT EXISTS app_clip_tokens (
	token TEXT PRIMARY KEY,
	token_type TEXT NOT NULL CHECK (token_type IN ('order', 'price_check')),
	tenant_slug TEXT NOT NULL,
	store_id BIGINT NOT NULL DEFAULT 0,
	order_id TEXT NOT NULL DEFAULT '',
	order_number TEXT NOT NULL DEFAULT '',
	shop_name TEXT NOT NULL DEFAULT '',
	currency TEXT NOT NULL DEFAULT 'SAR',
	snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	expires_at TIMESTAMPTZ,
	revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_app_clip_tokens_tenant_store_type
	ON app_clip_tokens (tenant_slug, store_id, token_type)
	WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_app_clip_tokens_tenant_order
	ON app_clip_tokens (tenant_slug, order_id)
	WHERE token_type = 'order' AND revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS app_clip_push_tokens (
	id BIGSERIAL PRIMARY KEY,
	order_token TEXT NOT NULL REFERENCES app_clip_tokens(token) ON DELETE CASCADE,
	push_token TEXT NOT NULL,
	platform TEXT NOT NULL DEFAULT 'live_activity',
	environment TEXT NOT NULL DEFAULT 'production',
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	UNIQUE (order_token, push_token)
);
`
	_, err := s.pool.Exec(ctx, ddl)
	return err
}

func generateShortToken() (string, error) {
	b := make([]byte, 9) // 12 base64url chars
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func (s *PGStore) CreateOrderToken(ctx context.Context, in CreateOrderTokenInput) (*TokenRecord, error) {
	if in.TenantSlug == "" {
		return nil, errors.New("tenant_slug is required")
	}
	if in.OrderID == "" && in.OrderNumber == "" {
		return nil, errors.New("order_id or order_number is required")
	}
	ttl := in.TTL
	if ttl <= 0 {
		ttl = 24 * time.Hour
	}
	currency := in.Currency
	if currency == "" {
		currency = "SAR"
	}
	snapshot := in.SnapshotJSON
	if len(snapshot) == 0 {
		snapshot = json.RawMessage(`{}`)
	}

	// Reuse existing active token if the same order already has one.
	if in.OrderID != "" {
		var existing TokenRecord
		err := s.pool.QueryRow(ctx, `
			SELECT token, token_type, tenant_slug, store_id, order_id, order_number, shop_name, currency, snapshot_json, created_at, expires_at, revoked_at
			FROM app_clip_tokens
			WHERE tenant_slug = $1 AND order_id = $2 AND token_type = 'order'
			  AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())
			ORDER BY created_at DESC
			LIMIT 1
		`, in.TenantSlug, in.OrderID).Scan(
			&existing.Token, &existing.TokenType, &existing.TenantSlug, &existing.StoreID,
			&existing.OrderID, &existing.OrderNumber, &existing.ShopName, &existing.Currency,
			&existing.SnapshotJSON, &existing.CreatedAt, &existing.ExpiresAt, &existing.RevokedAt,
		)
		if err == nil {
			return &existing, nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("check existing order token: %w", err)
		}
	}

	tok, err := generateShortToken()
	if err != nil {
		return nil, err
	}
	expiresAt := time.Now().UTC().Add(ttl)

	var rec TokenRecord
	err = s.pool.QueryRow(ctx, `
		INSERT INTO app_clip_tokens (
			token, token_type, tenant_slug, store_id, order_id, order_number, shop_name, currency, snapshot_json, expires_at
		) VALUES ($1, 'order', $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
		RETURNING token, token_type, tenant_slug, store_id, order_id, order_number, shop_name, currency, snapshot_json, created_at, expires_at, revoked_at
	`, tok, in.TenantSlug, in.StoreID, in.OrderID, in.OrderNumber, in.ShopName, currency, string(snapshot), expiresAt).Scan(
		&rec.Token, &rec.TokenType, &rec.TenantSlug, &rec.StoreID,
		&rec.OrderID, &rec.OrderNumber, &rec.ShopName, &rec.Currency,
		&rec.SnapshotJSON, &rec.CreatedAt, &rec.ExpiresAt, &rec.RevokedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("insert order token: %w", err)
	}
	return &rec, nil
}

func (s *PGStore) GetActiveToken(ctx context.Context, token string, expectedType string) (*TokenRecord, error) {
	var rec TokenRecord
	err := s.pool.QueryRow(ctx, `
		SELECT token, token_type, tenant_slug, store_id, order_id, order_number, shop_name, currency, snapshot_json, created_at, expires_at, revoked_at
		FROM app_clip_tokens
		WHERE token = $1 AND token_type = $2
	`, token, expectedType).Scan(
		&rec.Token, &rec.TokenType, &rec.TenantSlug, &rec.StoreID,
		&rec.OrderID, &rec.OrderNumber, &rec.ShopName, &rec.Currency,
		&rec.SnapshotJSON, &rec.CreatedAt, &rec.ExpiresAt, &rec.RevokedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrTokenNotFound
	}
	if err != nil {
		return nil, err
	}
	if rec.RevokedAt != nil {
		return nil, ErrTokenExpired
	}
	if rec.ExpiresAt != nil && time.Now().UTC().After(*rec.ExpiresAt) {
		return nil, ErrTokenExpired
	}
	return &rec, nil
}

func (s *PGStore) GetOrCreatePriceCheckToken(ctx context.Context, tenantSlug string, storeID int64, shopName, currency string) (*TokenRecord, error) {
	if tenantSlug == "" || storeID <= 0 {
		return nil, errors.New("tenant_slug and positive store_id are required")
	}
	if currency == "" {
		currency = "SAR"
	}

	var rec TokenRecord
	err := s.pool.QueryRow(ctx, `
		SELECT token, token_type, tenant_slug, store_id, order_id, order_number, shop_name, currency, snapshot_json, created_at, expires_at, revoked_at
		FROM app_clip_tokens
		WHERE tenant_slug = $1 AND store_id = $2 AND token_type = 'price_check' AND revoked_at IS NULL
		ORDER BY created_at DESC
		LIMIT 1
	`, tenantSlug, storeID).Scan(
		&rec.Token, &rec.TokenType, &rec.TenantSlug, &rec.StoreID,
		&rec.OrderID, &rec.OrderNumber, &rec.ShopName, &rec.Currency,
		&rec.SnapshotJSON, &rec.CreatedAt, &rec.ExpiresAt, &rec.RevokedAt,
	)
	if err == nil {
		// Refresh cached store metadata if newly provided.
		if (shopName != "" && shopName != rec.ShopName) || (currency != "" && currency != rec.Currency) {
			_, _ = s.pool.Exec(ctx, `UPDATE app_clip_tokens SET shop_name = COALESCE(NULLIF($2, ''), shop_name), currency = COALESCE(NULLIF($3, ''), currency) WHERE token = $1`, rec.Token, shopName, currency)
			if shopName != "" {
				rec.ShopName = shopName
			}
			if currency != "" {
				rec.Currency = currency
			}
		}
		return &rec, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}

	return s.insertPriceCheckToken(ctx, tenantSlug, storeID, shopName, currency)
}

func (s *PGStore) RegeneratePriceCheckToken(ctx context.Context, tenantSlug string, storeID int64, shopName, currency string) (*TokenRecord, error) {
	if tenantSlug == "" || storeID <= 0 {
		return nil, errors.New("tenant_slug and positive store_id are required")
	}
	if currency == "" {
		currency = "SAR"
	}

	_, err := s.pool.Exec(ctx, `
		UPDATE app_clip_tokens
		SET revoked_at = NOW()
		WHERE tenant_slug = $1 AND store_id = $2 AND token_type = 'price_check' AND revoked_at IS NULL
	`, tenantSlug, storeID)
	if err != nil {
		return nil, fmt.Errorf("revoke existing price-check token: %w", err)
	}

	return s.insertPriceCheckToken(ctx, tenantSlug, storeID, shopName, currency)
}

func (s *PGStore) insertPriceCheckToken(ctx context.Context, tenantSlug string, storeID int64, shopName, currency string) (*TokenRecord, error) {
	tok, err := generateShortToken()
	if err != nil {
		return nil, err
	}
	var rec TokenRecord
	err = s.pool.QueryRow(ctx, `
		INSERT INTO app_clip_tokens (
			token, token_type, tenant_slug, store_id, shop_name, currency
		) VALUES ($1, 'price_check', $2, $3, $4, $5)
		RETURNING token, token_type, tenant_slug, store_id, order_id, order_number, shop_name, currency, snapshot_json, created_at, expires_at, revoked_at
	`, tok, tenantSlug, storeID, shopName, currency).Scan(
		&rec.Token, &rec.TokenType, &rec.TenantSlug, &rec.StoreID,
		&rec.OrderID, &rec.OrderNumber, &rec.ShopName, &rec.Currency,
		&rec.SnapshotJSON, &rec.CreatedAt, &rec.ExpiresAt, &rec.RevokedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("insert price-check token: %w", err)
	}
	return &rec, nil
}

func (s *PGStore) UpsertPushToken(ctx context.Context, orderToken, pushToken, platform, environment string) error {
	if orderToken == "" || pushToken == "" {
		return errors.New("orderToken and pushToken are required")
	}
	if platform == "" {
		platform = "live_activity"
	}
	if environment == "" {
		environment = "production"
	}
	_, err := s.pool.Exec(ctx, `
		INSERT INTO app_clip_push_tokens (order_token, push_token, platform, environment, updated_at)
		VALUES ($1, $2, $3, $4, NOW())
		ON CONFLICT (order_token, push_token)
		DO UPDATE SET platform = EXCLUDED.platform, environment = EXCLUDED.environment, updated_at = NOW()
	`, orderToken, pushToken, platform, environment)
	return err
}
