package fiscal

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// TenantFiscalConfig is the minimal fiscal config read from tenant_fiscal_config.
type TenantFiscalConfig struct {
	OrganizationID int32
	CountryCode    string
	FiscalRegime   string
	IsActive       bool
	RegimeConfig   []byte
}

// ConfigRepository loads the active fiscal regime for an organization.
// Driven strictly by tenant_fiscal_config.fiscal_regime.
type ConfigRepository interface {
	GetActiveFiscalConfig(ctx context.Context, orgID int32) (TenantFiscalConfig, error)
}

// PoolConfigRepository reads tenant_fiscal_config from a tenant DB pool.
type PoolConfigRepository struct {
	Pool *pgxpool.Pool
}

func (r PoolConfigRepository) GetActiveFiscalConfig(ctx context.Context, orgID int32) (TenantFiscalConfig, error) {
	if r.Pool == nil {
		return TenantFiscalConfig{}, fmt.Errorf("fiscal: tenant pool is required")
	}
	const q = `SELECT organization_id, country_code, fiscal_regime, is_active, regime_config
FROM tenant_fiscal_config
WHERE organization_id = $1 AND is_active = true
ORDER BY updated_at DESC, id DESC
LIMIT 1`
	var cfg TenantFiscalConfig
	err := r.Pool.QueryRow(ctx, q, orgID).Scan(&cfg.OrganizationID, &cfg.CountryCode, &cfg.FiscalRegime, &cfg.IsActive, &cfg.RegimeConfig)
	if err != nil {
		if err == pgx.ErrNoRows {
			return TenantFiscalConfig{}, ErrNotConfigured
		}
		return TenantFiscalConfig{}, fmt.Errorf("fiscal: load tenant_fiscal_config: %w", err)
	}
	cfg.FiscalRegime = NormalizedRegime(cfg.FiscalRegime)
	cfg.CountryCode = strings.ToUpper(strings.TrimSpace(cfg.CountryCode))
	return cfg, nil
}

// Router resolves fiscal regime adapters. It contains no country conditionals;
// dispatch is driven by the configured regime identifier.
type Router struct {
	registry map[string]RegimeAdapter
	fallback RegimeAdapter
}

func NewRouter() *Router {
	return &Router{
		registry: map[string]RegimeAdapter{},
		fallback: &noopAdapter{},
	}
}

func (r *Router) Register(regime string, adapter RegimeAdapter) {
	if r == nil || adapter == nil {
		return
	}
	if r.registry == nil {
		r.registry = map[string]RegimeAdapter{}
	}
	r.registry[NormalizedRegime(regime)] = adapter
}

func (r *Router) SetFallback(adapter RegimeAdapter) {
	if r == nil || adapter == nil {
		return
	}
	r.fallback = adapter
}

// Resolve returns the adapter for an explicit regime identifier.
// Unknown regimes return (nil, ErrUnknownRegime) so callers do not silently
// dispatch to the wrong fiscal authority.
func (r *Router) Resolve(regime string) (RegimeAdapter, error) {
	if r == nil {
		return nil, fmt.Errorf("fiscal: router is nil")
	}
	regime = NormalizedRegime(regime)
	if regime == "" {
		return nil, ErrMissingRegime
	}
	if a, ok := r.registry[regime]; ok {
		return a, nil
	}
	// Explicit opt-in "noop" fallback only when registered/selected; unknown
	// regimes are rejected.
	if regime == RegimeNoop && r.fallback != nil {
		return r.fallback, nil
	}
	return nil, fmt.Errorf("%w: %s", ErrUnknownRegime, regime)
}

// ResolveForTenant loads the active tenant_fiscal_config row and resolves its
// fiscal_regime. This is the canonical dispatch entry point.
func (r *Router) ResolveForTenant(ctx context.Context, repo ConfigRepository, orgID int32) (RegimeAdapter, TenantFiscalConfig, error) {
	if r == nil {
		return nil, TenantFiscalConfig{}, fmt.Errorf("fiscal: router is nil")
	}
	if repo == nil {
		return nil, TenantFiscalConfig{}, fmt.Errorf("fiscal: config repository is required")
	}
	cfg, err := repo.GetActiveFiscalConfig(ctx, orgID)
	if err != nil {
		return nil, TenantFiscalConfig{}, err
	}
	if !cfg.IsActive {
		return nil, cfg, ErrRegimeInactive
	}
	adapter, err := r.Resolve(cfg.FiscalRegime)
	if err != nil {
		return nil, cfg, err
	}
	return adapter, cfg, nil
}

// DispatchSubmitInvoice resolves the regime adapter and submits an invoice.
func (r *Router) DispatchSubmitInvoice(ctx context.Context, repo ConfigRepository, orgID int32, invoice *InvoiceContext) (string, error) {
	adapter, cfg, err := r.ResolveForTenant(ctx, repo, orgID)
	if err != nil {
		return "", err
	}
	if invoice == nil {
		invoice = &InvoiceContext{}
	}
	if invoice.OrganizationID == 0 {
		invoice.OrganizationID = orgID
	}
	if invoice.OrganizationID != orgID {
		return "", fmt.Errorf("%w: organization mismatch", ErrInvalidContext)
	}
	if err := invoice.Validate(); err != nil {
		return "", err
	}
	if invoice.CountryCode == "" {
		invoice.CountryCode = cfg.CountryCode
	}
	if len(invoice.RegimeConfig) == 0 && len(cfg.RegimeConfig) > 0 {
		invoice.RegimeConfig = decodeRegimeConfig(cfg.RegimeConfig)
	}
	return cfg.FiscalRegime, adapter.SubmitInvoice(ctx, invoice)
}

// DispatchSubmitCreditNote resolves the regime adapter and submits a credit note.
func (r *Router) DispatchSubmitCreditNote(ctx context.Context, repo ConfigRepository, orgID int32, note *InvoiceContext) (string, error) {
	adapter, cfg, err := r.ResolveForTenant(ctx, repo, orgID)
	if err != nil {
		return "", err
	}
	if note == nil {
		note = &InvoiceContext{}
	}
	if note.OrganizationID == 0 {
		note.OrganizationID = orgID
	}
	if note.OrganizationID != orgID {
		return "", fmt.Errorf("%w: organization mismatch", ErrInvalidContext)
	}
	if err := note.Validate(); err != nil {
		return "", err
	}
	if note.CountryCode == "" {
		note.CountryCode = cfg.CountryCode
	}
	if len(note.RegimeConfig) == 0 && len(cfg.RegimeConfig) > 0 {
		note.RegimeConfig = decodeRegimeConfig(cfg.RegimeConfig)
	}
	return cfg.FiscalRegime, adapter.SubmitCreditNote(ctx, note)
}

// DispatchCheckStatus resolves regime and checks submission status.
func (r *Router) DispatchCheckStatus(ctx context.Context, repo ConfigRepository, orgID int32, submissionID string) (StatusResponse, error) {
	adapter, cfg, err := r.ResolveForTenant(ctx, repo, orgID)
	if err != nil {
		return StatusResponse{}, err
	}
	submissionID = strings.TrimSpace(submissionID)
	if submissionID == "" {
		return StatusResponse{}, fmt.Errorf("%w: submission id is required", ErrInvalidContext)
	}
	resp, err := adapter.CheckStatus(ctx, submissionID)
	if err != nil {
		return StatusResponse{}, err
	}
	if resp.Regime == "" {
		resp.Regime = cfg.FiscalRegime
	}
	return resp, nil
}

// DispatchValidateConfig resolves regime and validates its config.
func (r *Router) DispatchValidateConfig(ctx context.Context, repo ConfigRepository, orgID int32) (string, error) {
	adapter, cfg, err := r.ResolveForTenant(ctx, repo, orgID)
	if err != nil {
		return "", err
	}
	return cfg.FiscalRegime, adapter.ValidateConfig(ctx, orgID)
}

func decodeRegimeConfig(raw []byte) map[string]any {
	if len(raw) == 0 || string(raw) == "null" || string(raw) == "{}" {
		return nil
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil
	}
	return m
}
