package payment

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/NasTecSol/nembus-core/payment/geidea"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// AdapterFactory constructs a GatewayAdapter from a resolved tenant configuration.
type AdapterFactory func(cfg AdapterConfig) (GatewayAdapter, error)

// AdapterConfig is the resolved, tenant-scoped configuration handed to an adapter factory.
// Credentials are already decrypted in memory and must never be serialized or logged.
type AdapterConfig struct {
	OrganizationID    int32
	Provider          string
	CountryCode       string
	MethodCode        string
	ClearingRoleKey   string
	SettlementRoleKey string
	GatewayFeeRoleKey string
	EndpointURL       string
	TestMode          bool
	Extra             map[string]string
	Credentials       Credentials
	HTTPClient        *http.Client
	// DriverFactory optionally overrides the Geidea terminal driver (tests / custom transports).
	DriverFactory func(meta map[string]interface{}) (geidea.TerminalDriver, error)
	// Now optionally overrides the clock for deterministic request timestamps.
	Now func() time.Time
}

type registryEntry struct {
	country string
	factory AdapterFactory
}

// Registry maps provider identifiers to GatewayAdapter factories and their country scope.
type Registry struct {
	mu      sync.RWMutex
	entries map[string]registryEntry
}

// NewRegistry creates a registry pre-populated with the built-in adapters:
// Geidea (SA), JazzCash (PK), Easypaisa (PK).
func NewRegistry() *Registry {
	r := &Registry{entries: map[string]registryEntry{}}
	r.Register(ProviderGeidea, "SA", newGeideaAdapter)
	r.Register(ProviderJazzCash, "PK", newJazzCashAdapter)
	r.Register(ProviderEasypaisa, "PK", newEasypaisaAdapter)
	return r
}

// Register adds or replaces a provider adapter factory and its supported country.
func (r *Registry) Register(provider, countryCode string, factory AdapterFactory) {
	if r == nil || factory == nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.entries == nil {
		r.entries = map[string]registryEntry{}
	}
	r.entries[normalizeProvider(provider)] = registryEntry{
		country: strings.ToUpper(strings.TrimSpace(countryCode)),
		factory: factory,
	}
}

// Has reports whether a provider is registered.
func (r *Registry) Has(provider string) bool {
	if r == nil {
		return false
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	_, ok := r.entries[normalizeProvider(provider)]
	return ok
}

// ProviderCountry returns the ISO country code a provider serves (or "" if unknown).
func (r *Registry) ProviderCountry(provider string) string {
	if r == nil {
		return ""
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	entry, ok := r.entries[normalizeProvider(provider)]
	if !ok {
		return ""
	}
	return entry.country
}

// Providers returns the registered provider identifiers in sorted order.
func (r *Registry) Providers() []string {
	if r == nil {
		return nil
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]string, 0, len(r.entries))
	for p := range r.entries {
		out = append(out, p)
	}
	sort.Strings(out)
	return out
}

// Resolve builds a GatewayAdapter for the given resolved configuration.
func (r *Registry) Resolve(cfg AdapterConfig) (GatewayAdapter, error) {
	if r == nil {
		return nil, ErrNotConfigured
	}
	provider := normalizeProvider(cfg.Provider)
	r.mu.RLock()
	entry, ok := r.entries[provider]
	r.mu.RUnlock()
	if !ok {
		return nil, fmt.Errorf("%w: %s", ErrUnknownProvider, provider)
	}
	if entry.country != "" && cfg.CountryCode != "" && !strings.EqualFold(entry.country, cfg.CountryCode) {
		return nil, fmt.Errorf("%w: %s serves %s, tenant is %s", ErrCountryMismatch, provider, entry.country, cfg.CountryCode)
	}
	cfg.Provider = provider
	if cfg.CountryCode == "" {
		cfg.CountryCode = entry.country
	}
	return entry.factory(cfg)
}

// TenantPaymentMethod is the subset of tenant_payment_methods plus the tenant country
// needed to resolve a tenant-scoped gateway adapter.
type TenantPaymentMethod struct {
	OrganizationID  int32
	Code            string
	Provider        string
	CountryCode     string
	IsGateway       bool
	IsEnabled       bool
	IsActive        bool
	ClearingRoleKey string
	Config          json.RawMessage
}

// MethodRepository resolves tenant payment methods for the Router.
type MethodRepository interface {
	GetTenantPaymentMethod(ctx context.Context, organizationID int32, code string) (*TenantPaymentMethod, error)
}

// PoolMethodRepository reads tenant_payment_methods + organizations.country_code from the tenant pool.
type PoolMethodRepository struct {
	Pool *pgxpool.Pool
}

const getTenantPaymentMethodForPaymentSQL = `
SELECT tpm.organization_id,
       tpm.code,
       COALESCE(tpm.provider, ''),
       COALESCE(o.country_code, ''),
       tpm.is_gateway,
       tpm.is_enabled,
       tpm.is_active,
       COALESCE(tpm.clearing_role_key, ''),
       COALESCE(tpm.config, '{}'::jsonb)
FROM tenant_payment_methods tpm
JOIN organizations o ON o.id = tpm.organization_id
WHERE tpm.organization_id = $1 AND tpm.code = $2
LIMIT 1`

// GetTenantPaymentMethod loads a tenant payment method scoped to the tenant's country.
func (r *PoolMethodRepository) GetTenantPaymentMethod(ctx context.Context, organizationID int32, code string) (*TenantPaymentMethod, error) {
	if r == nil || r.Pool == nil {
		return nil, fmt.Errorf("%w: tenant pool unavailable", ErrNotConfigured)
	}
	var m TenantPaymentMethod
	var cfg []byte
	err := r.Pool.QueryRow(ctx, getTenantPaymentMethodForPaymentSQL, organizationID, strings.TrimSpace(code)).Scan(
		&m.OrganizationID,
		&m.Code,
		&m.Provider,
		&m.CountryCode,
		&m.IsGateway,
		&m.IsEnabled,
		&m.IsActive,
		&m.ClearingRoleKey,
		&cfg,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("%w: %s", ErrMethodNotFound, code)
		}
		return nil, err
	}
	m.Config = json.RawMessage(cfg)
	return &m, nil
}

// Router resolves tenant-scoped GatewayAdapters from encrypted credentials stored in
// tenant_payment_methods.config, enforcing gateway enablement and country isolation.
type Router struct {
	Registry  *Registry
	MasterKey []byte
	Methods   MethodRepository
}

// NewRouter creates a tenant payment router backed by a registry and method repository.
func NewRouter(registry *Registry, masterKey []byte, methods MethodRepository) *Router {
	if registry == nil {
		registry = NewRegistry()
	}
	return &Router{Registry: registry, MasterKey: masterKey, Methods: methods}
}

// Resolve loads the tenant payment method and returns its adapter.
func (r *Router) Resolve(ctx context.Context, organizationID int32, methodCode string) (GatewayAdapter, *TenantPaymentMethod, error) {
	if r == nil || r.Methods == nil {
		return nil, nil, ErrNotConfigured
	}
	method, err := r.Methods.GetTenantPaymentMethod(ctx, organizationID, methodCode)
	if err != nil {
		return nil, nil, err
	}
	adapter, err := r.ResolveMethod(method)
	if err != nil {
		return nil, method, err
	}
	return adapter, method, nil
}

// ResolveMethod resolves an adapter from an already-loaded tenant payment method.
func (r *Router) ResolveMethod(method *TenantPaymentMethod) (GatewayAdapter, error) {
	if method == nil {
		return nil, fmt.Errorf("%w: nil payment method", ErrInvalidRequest)
	}
	if !method.IsGateway || !method.IsActive || !method.IsEnabled {
		return nil, fmt.Errorf("%w: method %q (gateway=%t active=%t enabled=%t)", ErrGatewayDisabled, method.Code, method.IsGateway, method.IsActive, method.IsEnabled)
	}
	if r == nil || r.Registry == nil {
		return nil, ErrNotConfigured
	}
	provider := normalizeProvider(method.Provider)
	if provider == "" {
		return nil, fmt.Errorf("%w: method %q has no provider", ErrUnknownProvider, method.Code)
	}
	expectedCountry := r.Registry.ProviderCountry(provider)
	if expectedCountry == "" {
		return nil, fmt.Errorf("%w: %s", ErrUnknownProvider, provider)
	}
	if tenantCountry := strings.ToUpper(strings.TrimSpace(method.CountryCode)); tenantCountry != "" && tenantCountry != expectedCountry {
		return nil, fmt.Errorf("%w: %s serves %s, tenant country is %s", ErrCountryMismatch, provider, expectedCountry, tenantCountry)
	}
	cfg, err := r.adapterConfig(method, provider, expectedCountry)
	if err != nil {
		return nil, err
	}
	return r.Registry.Resolve(cfg)
}

func (r *Router) adapterConfig(method *TenantPaymentMethod, provider, country string) (AdapterConfig, error) {
	public := map[string]any{}
	if len(method.Config) > 0 {
		if err := json.Unmarshal(method.Config, &public); err != nil {
			return AdapterConfig{}, fmt.Errorf("%w: invalid payment method config JSON", ErrInvalidRequest)
		}
		if public == nil {
			public = map[string]any{}
		}
	}
	var creds Credentials
	if raw, ok := public[SealedCredentialsKey]; ok && raw != nil {
		sealed, err := decodeSealedSecret(raw)
		if err != nil {
			return AdapterConfig{}, err
		}
		creds, err = OpenCredentials(r.MasterKey, method.OrganizationID, provider, sealed)
		if err != nil {
			return AdapterConfig{}, err
		}
	}
	if creds.Provider == "" {
		creds.Provider = provider
	}
	if strings.TrimSpace(creds.MerchantID) == "" {
		creds.MerchantID = firstNonEmpty(stringValue(public["merchant_id"]), stringValue(public["store_id"]))
	}
	extra := map[string]string{}
	for _, key := range []string{"terminal_ip", "timeout_seconds", "retrieval_reference_no", "channel", "sub_merchant_id"} {
		if v := stringValue(public[key]); v != "" {
			extra[key] = v
		}
	}
	for k, v := range creds.Extra {
		if _, exists := extra[k]; !exists && strings.TrimSpace(v) != "" {
			extra[k] = v
		}
	}
	return AdapterConfig{
		OrganizationID:    method.OrganizationID,
		Provider:          provider,
		CountryCode:       country,
		MethodCode:        method.Code,
		ClearingRoleKey:   firstNonEmpty(method.ClearingRoleKey, stringValue(public["clearing_role_key"])),
		SettlementRoleKey: stringValue(public["settlement_role_key"]),
		GatewayFeeRoleKey: stringValue(public["gateway_fee_role_key"]),
		EndpointURL:       stringValue(public["endpoint_url"]),
		TestMode:          boolValue(public["is_test_mode"]) || boolValue(public["test_mode"]),
		Extra:             extra,
		Credentials:       creds,
	}, nil
}
