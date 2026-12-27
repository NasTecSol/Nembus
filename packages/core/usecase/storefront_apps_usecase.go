package usecase

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"net/url"
	"strings"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// StorefrontAPIKeyScheme is the visible prefix of every storefront API key.
// Only the SHA-256 digest of the full key is persisted.
const StorefrontAPIKeyScheme = "sf_live_"

// StorefrontAPIKeyPrefixLen is how much of the key is kept in plaintext for
// identification in the admin UI (scheme + 8 secret characters).
const StorefrontAPIKeyPrefixLen = len(StorefrontAPIKeyScheme) + 8

var (
	// ErrStorefrontAppNotFound is returned when an app id does not belong to the caller's tenant.
	ErrStorefrontAppNotFound = errors.New("storefront app not found")
	// ErrStorefrontAppNameRequired is returned for an empty app name.
	ErrStorefrontAppNameRequired = errors.New("storefront app name is required")
	// ErrStorefrontAppNameTooLong is returned when the name exceeds the column limit.
	ErrStorefrontAppNameTooLong = errors.New("storefront app name must be at most 255 characters")
	// ErrStorefrontAppScopeUnknown is returned for a scope outside the supported set.
	ErrStorefrontAppScopeUnknown = errors.New("unsupported storefront scope")
	// ErrStorefrontAppOriginInvalid is returned for a malformed allowed origin.
	ErrStorefrontAppOriginInvalid = errors.New("allowed origin must be an absolute http(s) origin")
)

// storefrontSupportedScopes is the closed set of scopes an app may request.
var storefrontSupportedScopes = map[string]bool{
	middleware.StorefrontCatalogReadScope: true,
}

// StorefrontAppStore is the subset of the master repository used by the admin
// storefront app management surface. *repository.Queries satisfies it.
type StorefrontAppStore interface {
	ListStorefrontAppsByTenant(ctx context.Context, tenantID uuid.UUID) ([]repository.StorefrontApp, error)
	CreateStorefrontApp(ctx context.Context, arg repository.CreateStorefrontAppParams) (repository.StorefrontApp, error)
	GetStorefrontAppByID(ctx context.Context, arg repository.GetStorefrontAppByIDParams) (repository.StorefrontApp, error)
	DeactivateStorefrontApp(ctx context.Context, id int32) (repository.StorefrontApp, error)
	DeleteStorefrontApp(ctx context.Context, id int32) error
	RotateStorefrontApp(ctx context.Context, arg repository.RotateStorefrontAppParams) (repository.StorefrontApp, error)
}

// StorefrontAppsUseCase owns storefront app lifecycle: one-time key issuance,
// SHA-256-only storage, and tenant-scoped revocation.
type StorefrontAppsUseCase struct {
	store StorefrontAppStore
}

// NewStorefrontAppsUseCase constructs a StorefrontAppsUseCase.
func NewStorefrontAppsUseCase(store StorefrontAppStore) *StorefrontAppsUseCase {
	return &StorefrontAppsUseCase{store: store}
}

// CreateStorefrontAppInput is the validated admin input for a new app.
type CreateStorefrontAppInput struct {
	TenantID       uuid.UUID
	OrganizationID int32
	Name           string
	Scopes         []string
	AllowedOrigins []string
}

// IssuedStorefrontApp carries the app row plus the one-time plaintext key.
// APIKey is never stored and cannot be retrieved again.
type IssuedStorefrontApp struct {
	App    repository.StorefrontApp
	APIKey string
}

// List returns every storefront app of a tenant, active or not.
func (uc *StorefrontAppsUseCase) List(ctx context.Context, tenantID uuid.UUID) ([]repository.StorefrontApp, error) {
	return uc.store.ListStorefrontAppsByTenant(ctx, tenantID)
}

// Create issues a new sf_live_* key and stores only its SHA-256 digest.
func (uc *StorefrontAppsUseCase) Create(ctx context.Context, in CreateStorefrontAppInput) (*IssuedStorefrontApp, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, ErrStorefrontAppNameRequired
	}
	if len(name) > 255 {
		return nil, ErrStorefrontAppNameTooLong
	}

	scopes := in.Scopes
	if len(scopes) == 0 {
		scopes = []string{middleware.StorefrontCatalogReadScope}
	}
	for _, s := range scopes {
		if !storefrontSupportedScopes[s] {
			return nil, fmt.Errorf("%w: %q", ErrStorefrontAppScopeUnknown, s)
		}
	}

	origins := make([]string, 0, len(in.AllowedOrigins))
	for _, raw := range in.AllowedOrigins {
		origin := strings.TrimSpace(raw)
		if origin == "" {
			continue
		}
		u, err := url.Parse(origin)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.Path != "" {
			return nil, fmt.Errorf("%w: %q", ErrStorefrontAppOriginInvalid, raw)
		}
		origins = append(origins, u.Scheme+"://"+u.Host)
	}

	apiKey, prefix, err := generateStorefrontAPIKey()
	if err != nil {
		return nil, err
	}

	app, err := uc.store.CreateStorefrontApp(ctx, repository.CreateStorefrontAppParams{
		TenantID:       in.TenantID,
		OrganizationID: in.OrganizationID,
		Name:           name,
		ApiKeyHash:     middleware.HashStorefrontKey(apiKey),
		ApiKeyPrefix:   prefix,
		Scopes:         scopes,
		AllowedOrigins: origins,
	})
	if err != nil {
		return nil, err
	}
	return &IssuedStorefrontApp{App: app, APIKey: apiKey}, nil
}

// Revoke deactivates an app owned by the tenant (soft delete, audit preserved).
func (uc *StorefrontAppsUseCase) Revoke(ctx context.Context, tenantID uuid.UUID, id int32) (repository.StorefrontApp, error) {
	if _, err := uc.store.GetStorefrontAppByID(ctx, repository.GetStorefrontAppByIDParams{ID: id, TenantID: tenantID}); err != nil {
		return repository.StorefrontApp{}, mapStorefrontLookupErr(err)
	}
	return uc.store.DeactivateStorefrontApp(ctx, id)
}

// Rotate generates a new API key for an existing storefront app, keeping the
// same app ID. The previous key is invalidated; only the new key can be used.
func (uc *StorefrontAppsUseCase) Rotate(ctx context.Context, tenantID uuid.UUID, id int32) (repository.StorefrontApp, string, error) {
	app, err := uc.store.GetStorefrontAppByID(ctx, repository.GetStorefrontAppByIDParams{ID: id, TenantID: tenantID})
	if err != nil {
		return repository.StorefrontApp{}, "", mapStorefrontLookupErr(err)
	}
	newKey, prefix, err := generateStorefrontAPIKey()
	if err != nil {
		return repository.StorefrontApp{}, "", err
	}
	_, err = uc.store.RotateStorefrontApp(ctx, repository.RotateStorefrontAppParams{
		ID:           app.ID,
		ApiKeyHash:   middleware.HashStorefrontKey(newKey),
		ApiKeyPrefix: prefix,
	})
	if err != nil {
		return repository.StorefrontApp{}, "", err
	}
	return app, newKey, nil
}

// Purge hard-deletes an app owned by the tenant.
func (uc *StorefrontAppsUseCase) Purge(ctx context.Context, tenantID uuid.UUID, id int32) error {
	if _, err := uc.store.GetStorefrontAppByID(ctx, repository.GetStorefrontAppByIDParams{ID: id, TenantID: tenantID}); err != nil {
		return mapStorefrontLookupErr(err)
	}
	return uc.store.DeleteStorefrontApp(ctx, id)
}

func mapStorefrontLookupErr(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrStorefrontAppNotFound
	}
	return err
}

// generateStorefrontAPIKey returns a fresh sf_live_* key and its stored prefix.
func generateStorefrontAPIKey() (key string, prefix string, err error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", "", err
	}
	key = StorefrontAPIKeyScheme + base64.RawURLEncoding.EncodeToString(buf)
	return key, key[:StorefrontAPIKeyPrefixLen], nil
}
