package manager

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/telemetry"
	orderautomationschema "github.com/NasTecSol/nembus-core/zatca/schema"

	"github.com/jackc/pgx/v5/pgxpool"
)

const negativeTenantCacheTTL = 60 * time.Second

type negativeTenantEntry struct {
	err       error
	expiresAt time.Time
}

type Manager struct {
	masterRepo       *repository.Queries
	pools            sync.Map
	negCache         sync.Map
	poolMu           sync.Mutex
	singleTenantMode bool
	singleTenantPool *pgxpool.Pool
	singleTenantSlug string
}

func NewManager(repo *repository.Queries) *Manager {
	return &Manager{masterRepo: repo}
}

// NewSingleTenantManager returns a Manager bound directly to one local tenant
// pool, bypassing masterRepo lookups and secondary pgxpool creation. Used by
// single-tenant offline hosts (e.g., mobile POS on PGlite with MaxConns=1).
// If tenantSlug is empty, any requested tenant slug resolves to tenantPool.
func NewSingleTenantManager(tenantPool *pgxpool.Pool, tenantSlug string) *Manager {
	return &Manager{
		singleTenantMode: true,
		singleTenantPool: tenantPool,
		singleTenantSlug: strings.TrimSpace(tenantSlug),
	}
}

// InvalidateNegativeCache removes a slug from the negative lookup cache (e.g. after activating a tenant).
func (m *Manager) InvalidateNegativeCache(slug string) {
	if m == nil {
		return
	}
	m.negCache.Delete(slug)
}

func (m *Manager) GetPool(ctx context.Context, slug string) (*pgxpool.Pool, error) {
	if m.singleTenantMode {
		if m.singleTenantPool == nil {
			return nil, fmt.Errorf("single-tenant pool is not initialized")
		}
		if m.singleTenantSlug != "" && !strings.EqualFold(strings.TrimSpace(slug), m.singleTenantSlug) {
			return nil, fmt.Errorf("tenant '%s' does not match active local tenant '%s'", slug, m.singleTenantSlug)
		}
		return m.singleTenantPool, nil
	}

	// Fast path: pool is already cached (avoid global mutex contention on hot path).
	if val, ok := m.pools.Load(slug); ok {
		return val.(*pgxpool.Pool), nil
	}

	// Fast path: negative cache for recently-failed unknown/inactive slugs.
	if val, ok := m.negCache.Load(slug); ok {
		entry := val.(negativeTenantEntry)
		if time.Now().Before(entry.expiresAt) {
			return nil, entry.err
		}
		m.negCache.Delete(slug)
	}

	// Tenant pool setup changes shared database objects. Serialize creation so
	// concurrent first requests cannot install the same triggers at once.
	m.poolMu.Lock()
	defer m.poolMu.Unlock()

	// Double-check after acquiring lock
	if val, ok := m.pools.Load(slug); ok {
		return val.(*pgxpool.Pool), nil
	}
	if val, ok := m.negCache.Load(slug); ok {
		entry := val.(negativeTenantEntry)
		if time.Now().Before(entry.expiresAt) {
			return nil, entry.err
		}
		m.negCache.Delete(slug)
	}

	// This calls the Master DB to get the connection string
	// GetTenantBySlug only returns active tenants (WHERE is_active = true)
	tenant, err := m.masterRepo.GetTenantBySlug(ctx, slug)
	if err != nil {
		// Provide a more helpful error message
		// The error could be: tenant not found, tenant inactive, or database error
		wrapped := fmt.Errorf("tenant '%s' not found or inactive: %w (hint: check if slug matches exactly and is_active = true)", slug, err)
		m.negCache.Store(slug, negativeTenantEntry{
			err:       wrapped,
			expiresAt: time.Now().Add(negativeTenantCacheTTL),
		})
		return nil, wrapped
	}

	// Verify tenant is active (double check, though query already filters)
	if !tenant.IsActive.Bool || !tenant.IsActive.Valid {
		wrapped := fmt.Errorf("tenant '%s' is not active (is_active = false or NULL)", slug)
		m.negCache.Store(slug, negativeTenantEntry{
			err:       wrapped,
			expiresAt: time.Now().Add(negativeTenantCacheTTL),
		})
		return nil, wrapped
	}

	// Create connection pool for tenant database with OpenTelemetry PGX tracing
	poolCfg, err := pgxpool.ParseConfig(tenant.DbConnStr)
	if err != nil {
		return nil, fmt.Errorf("failed to parse tenant database DSN for '%s': %w", slug, err)
	}
	poolRole := "tenant:" + slug
	telemetry.AttachPoolTracer(poolCfg, poolRole)

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		return nil, fmt.Errorf("failed to connect to tenant database for '%s' using connection string: %w", slug, err)
	}
	telemetry.RegisterPoolMetrics(pool, poolRole)

	// Ensure required columns / schema patches exist
	if err := PatchDatabase(ctx, pool); err != nil {
		pool.Close()
		return nil, err
	}

	// Cache the pool for future use
	m.pools.Store(slug, pool)
	return pool, nil
}

// PatchDatabase applies non-destructive idempotent schema patches to ensure
// compatibility across existing tenant and master databases.
func PatchDatabase(ctx context.Context, pool *pgxpool.Pool) error {
	if pool == nil {
		return nil
	}
	queries := []string{
		`ALTER TABLE IF EXISTS transfer_requests ADD COLUMN IF NOT EXISTS is_stock_reserved BOOLEAN NOT NULL DEFAULT false;`,
		`CREATE TABLE IF NOT EXISTS rfqs (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
			store_id INTEGER REFERENCES stores(id) ON DELETE SET NULL,
			rfq_number VARCHAR(50) UNIQUE NOT NULL,
			vendor_name VARCHAR(255) NOT NULL DEFAULT '',
			title VARCHAR(255) NOT NULL,
			description TEXT,
			status VARCHAR(50) NOT NULL DEFAULT 'draft',
			token VARCHAR(255) UNIQUE NOT NULL,
			token_valid_from TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
			token_expires_at TIMESTAMP NOT NULL,
			invited_partner_id INTEGER REFERENCES business_partners(id) ON DELETE SET NULL,
			created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
			metadata JSONB DEFAULT '{}',
			created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
			updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
		);`,
		`ALTER TABLE IF EXISTS rfqs ADD COLUMN IF NOT EXISTS vendor_name VARCHAR(255) NOT NULL DEFAULT '';`,
		`CREATE TABLE IF NOT EXISTS rfq_items (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			rfq_id UUID NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
			product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
			product_variant_id INTEGER REFERENCES product_variants(id) ON DELETE SET NULL,
			item_name VARCHAR(255) NOT NULL,
			item_description TEXT,
			quantity DECIMAL(15,3) NOT NULL CHECK (quantity > 0),
			uom_id INTEGER REFERENCES units_of_measure(id) ON DELETE SET NULL,
			target_price NUMERIC(19,6),
			line_number INTEGER NOT NULL,
			notes TEXT,
			created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
		);`,
		`CREATE TABLE IF NOT EXISTS rfq_responses (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			rfq_id UUID NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
			organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
			partner_id INTEGER REFERENCES business_partners(id) ON DELETE SET NULL,
			is_registered_supplier BOOLEAN NOT NULL DEFAULT false,
			supplier_name VARCHAR(255) NOT NULL,
			supplier_email VARCHAR(255),
			supplier_phone VARCHAR(50),
			response_status VARCHAR(50) NOT NULL DEFAULT 'submitted',
			total_quoted_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
			valid_until DATE,
			notes TEXT,
			metadata JSONB DEFAULT '{}',
			submitted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
			created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
			updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
		);`,
		`CREATE TABLE IF NOT EXISTS rfq_response_items (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			rfq_response_id UUID NOT NULL REFERENCES rfq_responses(id) ON DELETE CASCADE,
			rfq_item_id UUID REFERENCES rfq_items(id) ON DELETE SET NULL,
			uom_id INTEGER NOT NULL REFERENCES units_of_measure(id) ON DELETE RESTRICT,
			quantity DECIMAL(15,3) NOT NULL CHECK (quantity > 0),
			unit_price NUMERIC(19,6) NOT NULL DEFAULT 0.000000,
			tax_amount DECIMAL(15,2) DEFAULT 0.00,
			line_total DECIMAL(15,2) NOT NULL DEFAULT 0.00,
			delivery_lead_time_days INTEGER,
			notes TEXT,
			created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
		);`,
		`ALTER TABLE IF EXISTS rfq_response_items ADD COLUMN IF NOT EXISTS uom_id INTEGER REFERENCES units_of_measure(id) ON DELETE RESTRICT;`,
		`ALTER TABLE IF EXISTS pos_transactions ADD COLUMN IF NOT EXISTS sales_order_id UUID;`,
		`ALTER TABLE IF EXISTS pos_transactions ADD COLUMN IF NOT EXISTS source_cart_id UUID;`,
		`ALTER TABLE IF EXISTS customers ADD COLUMN IF NOT EXISTS loyalty_tier VARCHAR(20) DEFAULT 'bronze';`,
		`INSERT INTO notification_event_types (id, category, description) VALUES ('customer.created', 'crm', 'New Customer Onboarded / Created') ON CONFLICT (id) DO NOTHING;`,
		`UPDATE public.business_partners AS partner
			SET currency_code = NULL
			WHERE partner.currency_code IS NOT NULL
			  AND EXISTS (SELECT 1 FROM public.currencies)
			  AND NOT EXISTS (
			      SELECT 1 FROM public.currencies AS currency
			      WHERE currency.code = partner.currency_code
			  );`,
	}
	for _, q := range queries {
		_, _ = pool.Exec(ctx, q)
	}
	// The shared patch also runs against the master database, which has no
	// order tables. Install order automation only for databases that contain
	// both order tables, before exposing their pool to API handlers.
	var hasOrderTables bool
	if err := pool.QueryRow(ctx, `SELECT to_regclass('public.sales_orders_v2') IS NOT NULL
		AND to_regclass('public.sales_order_lines_v2') IS NOT NULL`).Scan(&hasOrderTables); err != nil {
		return fmt.Errorf("check tenant order tables before installing order automation: %w", err)
	}
	if hasOrderTables {
		if _, err := pool.Exec(ctx, orderautomationschema.DDL); err != nil {
			return fmt.Errorf("install automatic ZATCA order jobs: %w", err)
		}
	}
	return RepairNullTaxOrderTotals(ctx, pool)
}

// GetTenantDSN returns the raw connection string (DSN) for a tenant without
// creating a connection pool. This is used by the gRPC backup service to pass
// the DSN directly to pg_dump.
func (m *Manager) GetTenantDSN(ctx context.Context, slug string) (string, error) {
	tenant, err := m.masterRepo.GetTenantBySlug(ctx, slug)
	if err != nil {
		return "", fmt.Errorf("tenant '%s' not found or inactive: %w", slug, err)
	}
	if !tenant.IsActive.Bool || !tenant.IsActive.Valid {
		return "", fmt.Errorf("tenant '%s' is not active", slug)
	}
	return tenant.DbConnStr, nil
}

// EvictPool removes and closes a cached connection pool for a tenant slug.
func (m *Manager) EvictPool(slug string) {
	m.poolMu.Lock()
	defer m.poolMu.Unlock()
	if val, ok := m.pools.LoadAndDelete(slug); ok {
		if pool, ok := val.(*pgxpool.Pool); ok && pool != nil {
			pool.Close()
		}
	}
}
