package tenantprovision

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

const catalogMetaKey = "catalog"
const catalogMetaGolden = "golden"

// Service provisions tenants from published master catalog releases.
type Service struct {
	MasterPool          *pgxpool.Pool
	MasterRepo          *repository.Queries
	MigrationsDir       string
	DBNamePrefix        string
	AtlasTimeout        time.Duration
	OnTenantCreated     func(slug string)
	InjectFailAfterStep string // test hook: fail after completing this step to verify kill-mid-run + resume
	jobSignal           chan struct{}
}

type SAPStoreMapping struct {
	Warehouse    string `json:"warehouse,omitempty"`
	TaxCode      string `json:"tax_code,omitempty"`
	CustomerCode string `json:"customer_code,omitempty"`
	Series       string `json:"series,omitempty"`
}

type StoreInput struct {
	Name          string           `json:"name"`
	Code          string           `json:"code"`
	StoreType     string           `json:"store_type"`
	Address       string           `json:"address,omitempty"`
	TerminalCount int              `json:"terminal_count,omitempty"`
	PriceList     string           `json:"price_list,omitempty"`
	SAP           *SAPStoreMapping `json:"sap,omitempty"`
}

type Request struct {
	TenantName       string                    `json:"tenant_name"`
	Slug             string                    `json:"slug"`
	Profile          tenantcatalog.ProfileCode `json:"profile"`
	CountryCode      string                    `json:"country_code,omitempty"` // LocalePack code (SA | PK); default SA
	OrganizationName string                    `json:"organization_name"`
	OrganizationCode string                    `json:"organization_code"`
	TaxID            string                    `json:"tax_id,omitempty"`
	CurrencyCode     string                    `json:"currency_code,omitempty"`
	Timezone         string                    `json:"timezone,omitempty"`
	Stores           []StoreInput              `json:"stores"`
	AdminUsername    string                    `json:"admin_username"`
	AdminEmail       string                    `json:"admin_email"`
	EnableSAP        bool                      `json:"enable_sap"`
	EnableZATCA      bool                      `json:"enable_zatca"`
	// EnabledIntegrations are the explicit opt-in integration packs for the tenant:
	// any subset of "zatca", "fbr", "sap". Legacy EnableZATCA/EnableSAP flags are
	// merged into this set for backwards compatibility. Disabled packs get zero
	// modules, permissions, policies or notifications.
	EnabledIntegrations []string `json:"enabled_integrations,omitempty"`
	ZATCAMode           string   `json:"zatca_mode,omitempty"` // disabled | simulation | production
	EnableZK            bool     `json:"enable_zk"`
	PolicyPreset        string   `json:"policy_preset,omitempty"` // strict | standard | relaxed
}

type Result struct {
	TenantID             string         `json:"tenant_id"`
	Slug                 string         `json:"slug"`
	Database             string         `json:"database"`
	OrganizationID       int32          `json:"organization_id"`
	AdminUserID          int32          `json:"admin_user_id"`
	AdminUsername        string         `json:"admin_username"`
	OneTimeAdminPassword string         `json:"one_time_admin_password,omitempty"`
	MustChangePassword   bool           `json:"must_change_password"`
	CatalogVersion       int32          `json:"catalog_version"`
	CatalogHash          string         `json:"catalog_hash"`
	Template             string         `json:"template"`
	SAPAgentSnippet      map[string]any `json:"sap_agent_snippet,omitempty"`
}

// SeedMasterGoldenCatalog publishes the canonical catalog release and templates into master DB.
func (s *Service) SeedMasterGoldenCatalog(ctx context.Context) error {
	_, err := s.PublishRelease(ctx, "seed-master")
	return err
}

// Provision creates a provision job and executes it synchronously (used by CLI and tests).
// Always reads the published catalog release & template from master DB.
func (s *Service) Provision(ctx context.Context, req Request) (*Result, error) {
	job, err := s.EnqueueJob(ctx, req, "cli")
	if err != nil {
		return nil, err
	}
	if err := s.ExecuteJob(ctx, job.ID); err != nil {
		return nil, err
	}
	finalJob, err := s.GetJob(ctx, job.ID, true)
	if err != nil {
		return nil, err
	}
	if finalJob.Status != "active" || finalJob.Result == nil {
		return nil, fmt.Errorf("provision job %s ended in status %s: %s", finalJob.ID, finalJob.Status, finalJob.ErrorMessage)
	}
	finalJob.Result.OneTimeAdminPassword = finalJob.OneTimeAdminPassword
	return finalJob.Result, nil
}

func validateRequest(req Request) error {
	if err := ValidateSlug(req.Slug); err != nil {
		return err
	}
	if strings.TrimSpace(req.TenantName) == "" {
		return fmt.Errorf("%w: tenant_name required", ErrValidation)
	}
	if strings.TrimSpace(req.AdminUsername) == "" {
		return fmt.Errorf("%w: admin_username required", ErrValidation)
	}
	if cc := strings.TrimSpace(req.CountryCode); cc != "" {
		if _, ok := tenantcatalog.LocalePackByCode(strings.ToUpper(cc)); !ok {
			return fmt.Errorf("%w: unsupported country_code %q", ErrValidation, cc)
		}
	}
	for _, code := range req.EnabledIntegrations {
		norm := strings.ToLower(strings.TrimSpace(code))
		if norm == "" {
			continue
		}
		if _, ok := tenantcatalog.IntegrationPacks()[norm]; !ok {
			return fmt.Errorf("%w: unsupported integration pack %q", ErrValidation, code)
		}
	}
	if req.ZATCAMode != "" && req.ZATCAMode != "disabled" && req.ZATCAMode != "simulation" && req.ZATCAMode != "production" {
		return fmt.Errorf("%w: zatca_mode must be disabled, simulation, or production", ErrValidation)
	}
	if req.PolicyPreset != "" && req.PolicyPreset != "strict" && req.PolicyPreset != "standard" && req.PolicyPreset != "relaxed" {
		return fmt.Errorf("%w: policy_preset must be strict, standard, or relaxed", ErrValidation)
	}
	for _, st := range req.Stores {
		if strings.TrimSpace(st.Code) == "" || strings.TrimSpace(st.Name) == "" {
			return fmt.Errorf("%w: store code and name are required", ErrValidation)
		}
		if req.EnableSAP && st.SAP != nil {
			if strings.TrimSpace(st.SAP.Warehouse) == "" {
				return fmt.Errorf("%w: sap.warehouse is required when sap mapping is provided for store %s", ErrValidation, st.Code)
			}
		}
	}
	return nil
}

// resolveLocalePack maps a request country code to its LocalePack (default SA).
func resolveLocalePack(req Request) tenantcatalog.LocalePack {
	code := strings.ToUpper(strings.TrimSpace(req.CountryCode))
	if code == "" {
		code = "SA"
	}
	if lp, ok := tenantcatalog.LocalePackByCode(code); ok {
		return lp
	}
	lp, _ := tenantcatalog.LocalePackByCode("SA")
	return lp
}

// NormalizeIntegrationCodes returns the deterministic, deduplicated, validated
// set of enabled integration packs (canonical order: zatca, fbr, sap).
func NormalizeIntegrationCodes(codes []string) []string {
	set := map[string]bool{}
	for _, c := range codes {
		norm := strings.ToLower(strings.TrimSpace(c))
		if norm == "" {
			continue
		}
		if _, ok := tenantcatalog.IntegrationPacks()[norm]; ok {
			set[norm] = true
		}
	}
	out := make([]string, 0, len(set))
	for _, c := range tenantcatalog.IntegrationPackOrder() {
		if set[c] {
			out = append(out, c)
		}
	}
	return out
}

// resolveEnabledIntegrations merges explicit enabled_integrations with the
// legacy EnableZATCA / EnableSAP booleans.
func resolveEnabledIntegrations(req Request) []string {
	codes := append([]string{}, req.EnabledIntegrations...)
	if req.EnableZATCA {
		codes = append(codes, tenantcatalog.IntegrationPackZATCA)
	}
	if req.EnableSAP {
		codes = append(codes, tenantcatalog.IntegrationPackSAP)
	}
	return NormalizeIntegrationCodes(codes)
}

// FilterPermissionsForIntegrations removes integration-pack-owned permissions
// whose pack is not explicitly enabled for the tenant. Non-integration
// permissions pass through unchanged.
func FilterPermissionsForIntegrations(perms []tenantcatalog.PermissionTemplate, enabled []string) []tenantcatalog.PermissionTemplate {
	set := map[string]bool{}
	for _, code := range NormalizeIntegrationCodes(enabled) {
		set[code] = true
	}
	out := make([]tenantcatalog.PermissionTemplate, 0, len(perms))
	for _, p := range perms {
		if pack, ok := tenantcatalog.IntegrationPackForPermissionCode(p.Code); ok && !set[pack] {
			continue
		}
		out = append(out, p)
	}
	return out
}

// HasIntegration reports whether an integration pack code is present in a list.
func HasIntegration(enabled []string, code string) bool {
	code = strings.ToLower(strings.TrimSpace(code))
	for _, e := range enabled {
		if strings.ToLower(strings.TrimSpace(e)) == code {
			return true
		}
	}
	return false
}

func (s *Service) databaseName(slug string) string {
	prefix := strings.TrimSpace(s.DBNamePrefix)
	if prefix == "" {
		prefix = "nembus_"
	}
	return prefix + strings.ReplaceAll(strings.ToLower(strings.TrimSpace(slug)), "-", "_")
}

func (s *Service) masterSSLMode() string {
	if s.MasterPool != nil && s.MasterPool.Config() != nil && s.MasterPool.Config().ConnConfig != nil && s.MasterPool.Config().ConnConfig.TLSConfig != nil {
		return "require"
	}
	return "disable"
}

func (s *Service) buildTenantConnStr(dbName string) (string, error) {
	cfg := s.MasterPool.Config().ConnConfig
	user := cfg.User
	pass := cfg.Password
	host := cfg.Host
	port := cfg.Port
	if user == "" {
		return "", fmt.Errorf("cannot derive credentials from master pool")
	}
	ssl := s.masterSSLMode()
	if pass == "" {
		return fmt.Sprintf("postgres://%s@%s:%d/%s?sslmode=%s", user, host, port, dbName, ssl), nil
	}
	return fmt.Sprintf("postgres://%s:%s@%s:%d/%s?sslmode=%s", user, pass, host, port, dbName, ssl), nil
}

func (s *Service) adminConnURL() string {
	cfg := s.MasterPool.Config().ConnConfig
	ssl := s.masterSSLMode()
	if cfg.Password == "" {
		return fmt.Sprintf("postgres://%s@%s:%d/postgres?sslmode=%s", cfg.User, cfg.Host, cfg.Port, ssl)
	}
	return fmt.Sprintf("postgres://%s:%s@%s:%d/postgres?sslmode=%s", cfg.User, cfg.Password, cfg.Host, cfg.Port, ssl)
}

func (s *Service) createDatabase(ctx context.Context, dbName string) error {
	conn, err := pgx.Connect(ctx, s.adminConnURL())
	if err != nil {
		return fmt.Errorf("connect admin db: %s", SanitizeError(err))
	}
	defer conn.Close(ctx)
	var exists bool
	if err := conn.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname = $1)`, dbName).Scan(&exists); err != nil {
		return fmt.Errorf("check database: %s", SanitizeError(err))
	}
	if exists {
		return nil
	}
	_, err = conn.Exec(ctx, fmt.Sprintf(`CREATE DATABASE "%s"`, dbName))
	if err != nil && !strings.Contains(strings.ToLower(err.Error()), "already exists") {
		return fmt.Errorf("create database: %s", SanitizeError(err))
	}
	return nil
}

func (s *Service) dropDatabase(ctx context.Context, dbName string) error {
	conn, err := pgx.Connect(ctx, s.adminConnURL())
	if err != nil {
		return fmt.Errorf("connect admin db: %s", SanitizeError(err))
	}
	defer conn.Close(ctx)
	_, _ = conn.Exec(ctx, `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`, dbName)
	_, err = conn.Exec(ctx, fmt.Sprintf(`DROP DATABASE IF EXISTS "%s"`, dbName))
	if err != nil {
		return fmt.Errorf("drop database: %s", SanitizeError(err))
	}
	return nil
}

func (s *Service) applyAtlasMigrations(ctx context.Context, dbURL string) error {
	dir := s.MigrationsDir
	if dir == "" {
		return fmt.Errorf("migrations dir not configured")
	}
	abs, err := filepath.Abs(dir)
	if err != nil {
		return err
	}
	if _, err := os.Stat(abs); err != nil {
		return fmt.Errorf("migrations path unavailable")
	}
	timeout := s.AtlasTimeout
	if timeout <= 0 {
		timeout = 90 * time.Second
	}
	cmdCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	cmd := exec.CommandContext(cmdCtx, "atlas", "migrate", "apply",
		"--dir", "file://"+abs,
		"--url", dbURL,
	)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("atlas migrate failed: %s", SanitizeError(fmt.Errorf("%w: %s", err, string(out))))
	}
	return nil
}

func (s *Service) applyCatalogFromRelease(
	ctx context.Context,
	pool *pgxpool.Pool,
	modules []tenantcatalog.GoldenModule,
	domainPerms []tenantcatalog.PermissionTemplate,
	roleTemplates []tenantcatalog.RoleTemplate,
	includeMasterOnly bool,
	releaseVersion int32,
) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	originMeta := func(key string) []byte {
		b, _ := json.Marshal(map[string]any{
			catalogMetaKey:   catalogMetaGolden,
			"catalog_origin": fmt.Sprintf("release:%d:%s", releaseVersion, key),
		})
		return b
	}

	permIDByCode := map[string]int32{}

	// Permission codes reserved for the master control plane. They are never
	// seeded into tenant DBs, never granted through role templates, and any
	// drifted rows are purged at the end of this transaction.
	blockedPerms := map[string]struct{}{}
	if !includeMasterOnly {
		for _, code := range tenantcatalog.MasterOnlyPermissionCodes() {
			blockedPerms[code] = struct{}{}
		}
		// Strict integration-pack isolation: any integration permission not
		// explicitly part of the enabled pack set is blocked and purged.
		allowedPerm := map[string]bool{}
		for _, dp := range domainPerms {
			allowedPerm[dp.Code] = true
		}
		for _, mod := range modules {
			allowedPerm[mod.Code+":access"] = true
		}
		for _, p := range tenantcatalog.DomainPermissions() {
			if tenantcatalog.IsIntegrationPermissionCode(p.Code) && !allowedPerm[p.Code] {
				blockedPerms[p.Code] = struct{}{}
			}
		}
	}

	for _, mod := range modules {
		if mod.MasterOnly && !includeMasterOnly {
			continue
		}
		var modID int32
		err := tx.QueryRow(ctx, `
			INSERT INTO modules (name, code, description, icon, display_order, is_active, metadata)
			VALUES ($1,$2,$3,$4,$5,true,$6::jsonb)
			ON CONFLICT (code) DO UPDATE SET
				name=EXCLUDED.name, description=EXCLUDED.description, icon=EXCLUDED.icon,
				display_order=EXCLUDED.display_order, is_active=true, metadata=EXCLUDED.metadata
			RETURNING id`,
			mod.Name, mod.Code, mod.Description, mod.Icon, mod.Order, originMeta("mod."+mod.Code),
		).Scan(&modID)
		if err != nil {
			return fmt.Errorf("module %s: %w", mod.Code, err)
		}
		permCode := mod.Code + ":access"
		var permID int32
		err = tx.QueryRow(ctx, `
			INSERT INTO permissions (name, code, description, metadata)
			VALUES ($1,$2,$3,$4::jsonb)
			ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name
			RETURNING id`,
			mod.Name+" access", permCode, "Access "+mod.Name, originMeta("perm."+permCode),
		).Scan(&permID)
		if err != nil {
			return fmt.Errorf("permission %s: %w", permCode, err)
		}
		permIDByCode[permCode] = permID
		_, _ = tx.Exec(ctx, `INSERT INTO module_permissions (module_id, permission_id, metadata)
			VALUES ($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING`, modID, permID)

		for _, menu := range mod.Menus {
			var menuID int32
			err := tx.QueryRow(ctx, `
				INSERT INTO menus (module_id, parent_menu_id, name, code, route_path, icon, display_order, is_active, metadata)
				VALUES ($1,NULL,$2,$3,$4,$5,$6,true,$7::jsonb)
				ON CONFLICT (module_id, code) DO UPDATE SET
					route_path=EXCLUDED.route_path, icon=EXCLUDED.icon, display_order=EXCLUDED.display_order, metadata=EXCLUDED.metadata
				RETURNING id`,
				modID, menu.Name, menu.Code, menu.RoutePath, menu.Icon, menu.Order, originMeta("menu."+menu.Code),
			).Scan(&menuID)
			if err != nil {
				return fmt.Errorf("menu %s: %w", menu.Code, err)
			}
			_, _ = tx.Exec(ctx, `INSERT INTO menu_permissions (menu_id, permission_id, metadata)
				VALUES ($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING`, menuID, permID)
			submenus := menu.Submenus
			if len(submenus) == 0 && menu.RoutePath != "" {
				submenus = []tenantcatalog.GoldenSubmenu{{
					Code: menu.Code + "_entry", Name: menu.Name, RoutePath: menu.RoutePath, Icon: menu.Icon, Order: 1,
				}}
			}
			for _, sm := range submenus {
				var submenuID int32
				err = tx.QueryRow(ctx, `
					INSERT INTO submenus (menu_id, parent_submenu_id, name, code, route_path, icon, display_order, is_active, metadata)
					VALUES ($1,NULL,$2,$3,$4,$5,$6,true,$7::jsonb)
					ON CONFLICT (menu_id, code) DO UPDATE SET route_path=EXCLUDED.route_path
					RETURNING id`,
					menuID, sm.Name, sm.Code, sm.RoutePath, sm.Icon, sm.Order, originMeta("submenu."+sm.Code),
				).Scan(&submenuID)
				if err != nil {
					return fmt.Errorf("submenu %s: %w", sm.Code, err)
				}
				_, _ = tx.Exec(ctx, `INSERT INTO submenu_permissions (submenu_id, permission_id, metadata)
					VALUES ($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING`, submenuID, permID)
			}
		}
	}

	// Seed cross-domain permissions (excluding MasterOnly for tenant DBs)
	for _, dp := range domainPerms {
		if dp.MasterOnly && !includeMasterOnly {
			continue
		}
		var permID int32
		err := tx.QueryRow(ctx, `
			INSERT INTO permissions (name, code, description, metadata)
			VALUES ($1,$2,$3,$4::jsonb)
			ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description
			RETURNING id`,
			dp.Name, dp.Code, dp.Description, originMeta("perm."+dp.Code),
		).Scan(&permID)
		if err != nil {
			return fmt.Errorf("domain permission %s: %w", dp.Code, err)
		}
		permIDByCode[dp.Code] = permID
	}

	// Seed role templates (for tenant DBs)
	if len(roleTemplates) > 0 {
		for _, rt := range roleTemplates {
			var roleID int32
			err := tx.QueryRow(ctx, `
				INSERT INTO roles (name, code, description, is_system_role, is_active, metadata)
				VALUES ($1,$2,$3,$4,true,$5::jsonb)
				ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description
				RETURNING id`,
				rt.Name, rt.Code, rt.Description, rt.IsSystemRole, originMeta(rt.Key),
			).Scan(&roleID)
			if err != nil {
				return fmt.Errorf("role %s: %w", rt.Code, err)
			}
			for _, pCode := range rt.Permissions {
				if _, blocked := blockedPerms[pCode]; blocked {
					continue
				}
				pid, ok := permIDByCode[pCode]
				if !ok {
					_ = tx.QueryRow(ctx, `SELECT id FROM permissions WHERE code = $1`, pCode).Scan(&pid)
				}
				if pid > 0 {
					_, _ = tx.Exec(ctx, `INSERT INTO role_permissions (role_id, permission_id, metadata)
						VALUES ($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING`, roleID, pid)
				}
			}
		}
	}

	// Strict master-only isolation: purge drifted master control-plane rows
	// from tenant DBs so a re-run of provision/rollout heals earlier leaks.
	if !includeMasterOnly {
		// Strict integration-pack isolation: purge integration modules that
		// were not explicitly enabled for this tenant.
		allowedMod := map[string]bool{}
		for _, mod := range modules {
			if !mod.MasterOnly {
				allowedMod[mod.Code] = true
			}
		}
		for _, code := range tenantcatalog.IntegrationModuleCodes() {
			if allowedMod[code] {
				continue
			}
			if _, err := tx.Exec(ctx, `DELETE FROM modules WHERE code = $1`, code); err != nil {
				return fmt.Errorf("purge unentitled integration module %s: %w", code, err)
			}
		}
		if codes := tenantcatalog.MasterOnlyModuleCodes(); len(codes) > 0 {
			if _, err := tx.Exec(ctx, `DELETE FROM modules WHERE code = ANY($1)`, codes); err != nil {
				return fmt.Errorf("purge master-only modules: %w", err)
			}
		}
		if len(blockedPerms) > 0 {
			codes := make([]string, 0, len(blockedPerms))
			for code := range blockedPerms {
				codes = append(codes, code)
			}
			if _, err := tx.Exec(ctx, `DELETE FROM permissions WHERE code = ANY($1)`, codes); err != nil {
				return fmt.Errorf("purge master-only permissions: %w", err)
			}
		}
	}

	return tx.Commit(ctx)
}

func (s *Service) createOrganization(ctx context.Context, pool *pgxpool.Pool, req Request, lt *LoadedTemplate, locale tenantcatalog.LocalePack) (int32, error) {
	enabled := resolveEnabledIntegrations(req)
	zatcaEnabled := HasIntegration(enabled, tenantcatalog.IntegrationPackZATCA)
	sapEnabled := HasIntegration(enabled, tenantcatalog.IntegrationPackSAP)
	zatcaMode := req.ZATCAMode
	if zatcaMode == "" {
		if zatcaEnabled {
			zatcaMode = "simulation"
		} else {
			zatcaMode = "disabled"
		}
	}
	meta := map[string]any{
		"profile":              req.Profile,
		"profile_code":         string(lt.TemplateCode),
		"catalog_version":      lt.ReleaseVersion,
		"catalog_hash":         lt.ReleaseHash,
		"locale_pack_code":     locale.Code,
		"locale_pack_version":  LatestLocalePackVersion,
		"country_code":         locale.CountryCode,
		"enabled_integrations": enabled,
		"zatca":                map[string]any{"enabled": zatcaEnabled, "mode": zatcaMode},
		"sap":                  map[string]any{"enabled": sapEnabled},
		"fbr":                  map[string]any{"enabled": HasIntegration(enabled, tenantcatalog.IntegrationPackFBR)},
		"zk":                   map[string]any{"enabled": req.EnableZK},
		"policy_preset":        req.PolicyPreset,
	}
	// Server-driven UI bootstrap: the navigation API merges this envelope into
	// ui_config so Cloud BO, POS and Mobile all render the same profile. The
	// Master Catalog Studio edits (tenant_templates.ui_customization) win over
	// the compiled Go defaults when present.
	uiMeta := ProfileUIMetadata(lt.TemplateCode)
	if lt.UICustomization.ThemePreset != "" {
		uiMeta["ui_customization"] = lt.UICustomization
	}
	for k, v := range uiMeta {
		meta[k] = v
	}
	metaBytes, _ := json.Marshal(meta)
	code := req.OrganizationCode
	if code == "" {
		code = strings.ToUpper(strings.ReplaceAll(req.Slug, "-", "_"))
	}
	name := req.OrganizationName
	if name == "" {
		name = req.TenantName
	}
	currency := strings.TrimSpace(req.CurrencyCode)
	if currency == "" {
		currency = locale.Currency
	}
	timezone := strings.TrimSpace(req.Timezone)
	if timezone == "" {
		timezone = locale.Timezone
	}
	enabledJSON, _ := json.Marshal(enabled)
	var orgID int32
	err := pool.QueryRow(ctx, `
		INSERT INTO organizations (
			name, code, tax_id, currency_code, default_currency, country_code, timezone,
			fiscal_year_start_month, locale_pack_version, enabled_integrations, is_active, metadata
		)
		VALUES ($1,$2,$3,$4,$4,$5,$6,$7,$8,$9::jsonb,true,$10::jsonb)
		ON CONFLICT (code) DO UPDATE SET
			name = EXCLUDED.name,
			currency_code = EXCLUDED.currency_code,
			default_currency = EXCLUDED.default_currency,
			country_code = EXCLUDED.country_code,
			timezone = COALESCE(NULLIF(EXCLUDED.timezone, ''), organizations.timezone),
			fiscal_year_start_month = EXCLUDED.fiscal_year_start_month,
			locale_pack_version = EXCLUDED.locale_pack_version,
			enabled_integrations = EXCLUDED.enabled_integrations,
			metadata = EXCLUDED.metadata
		RETURNING id`,
		name, code, req.TaxID, currency, locale.CountryCode, timezone,
		locale.FiscalYearStartMonth, LatestLocalePackVersion, string(enabledJSON), metaBytes).Scan(&orgID)
	return orgID, err
}

func (s *Service) createStores(ctx context.Context, pool *pgxpool.Pool, orgID int32, req Request, locale tenantcatalog.LocalePack) ([]int32, error) {
	stores := req.Stores
	if len(stores) == 0 {
		stores = []StoreInput{{Name: "Main Store", Code: "MAIN", StoreType: "retail"}}
	}
	tz := strings.TrimSpace(req.Timezone)
	if tz == "" {
		tz = locale.Timezone
	}
	if tz == "" {
		tz = "Asia/Riyadh"
	}
	sapEnabled := HasIntegration(resolveEnabledIntegrations(req), tenantcatalog.IntegrationPackSAP)
	ids := make([]int32, 0, len(stores))
	for _, st := range stores {
		storeMeta := map[string]any{
			"address":         st.Address,
			"terminal_count":  st.TerminalCount,
			"payment_methods": []string{"cash", "card", "split", "credit"},
			"numbering":       map[string]string{"receipt_prefix": st.Code + "-RCP-"},
			"zk_enabled":      req.EnableZK,
		}
		if sapEnabled {
			sapCfg := st.SAP
			if sapCfg == nil {
				sapCfg = &SAPStoreMapping{Warehouse: "WH-" + st.Code, TaxCode: "VAT15", CustomerCode: "WALK-IN", Series: "POS-" + st.Code}
			}
			storeMeta["sap"] = sapCfg
		}
		metaBytes, _ := json.Marshal(storeMeta)
		isWarehouse := st.StoreType == "warehouse" || st.StoreType == "wholesale"
		var storeID int32
		err := pool.QueryRow(ctx, `
			INSERT INTO stores (organization_id, name, code, store_type, is_warehouse, is_pos_enabled, timezone, is_active, metadata)
			VALUES ($1,$2,$3,$4,$5,true,$6,true,$7::jsonb)
			ON CONFLICT (organization_id, code) DO UPDATE SET metadata = EXCLUDED.metadata
			RETURNING id`,
			orgID, st.Name, st.Code, st.StoreType, isWarehouse, tz, metaBytes).Scan(&storeID)
		if err != nil {
			return nil, err
		}
		ids = append(ids, storeID)
	}
	return ids, nil
}

// createAdminUser creates the tenant admin with a generated one-time password and must_change_password=true.
// Never overwrites an existing user's password hash on conflict.
func (s *Service) createAdminUser(ctx context.Context, pool *pgxpool.Pool, orgID int32, req Request, plainPassword string) (int32, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(plainPassword), bcrypt.DefaultCost)
	if err != nil {
		return 0, err
	}
	email := req.AdminEmail
	if email == "" {
		email = req.AdminUsername + "@" + req.Slug + ".nembus.local"
	}
	userMeta, _ := json.Marshal(map[string]any{
		"must_change_password": true,
		"provisioned":          true,
	})
	var userID int32
	err = pool.QueryRow(ctx, `
		INSERT INTO users (organization_id, first_name, last_name, username, email, password_hash, is_active, metadata)
		VALUES ($1,'Admin','User',$2,$3,$4,true,$5::jsonb)
		ON CONFLICT (username) DO NOTHING
		RETURNING id`,
		orgID, req.AdminUsername, email, string(hash), userMeta).Scan(&userID)
	if err == pgx.ErrNoRows {
		// User already existed (e.g. step retry); do NOT overwrite password_hash!
		if err := pool.QueryRow(ctx, `SELECT id FROM users WHERE username = $1`, req.AdminUsername).Scan(&userID); err != nil {
			return 0, err
		}
	} else if err != nil {
		return 0, err
	}

	var roleID int32
	if err := pool.QueryRow(ctx, `SELECT id FROM roles WHERE code='tenant_admin'`).Scan(&roleID); err != nil {
		return 0, err
	}
	_, err = pool.Exec(ctx, `INSERT INTO user_roles (user_id, role_id, metadata)
		VALUES ($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING`, userID, roleID)
	return userID, err
}

func (s *Service) upsertMasterTenantRow(ctx context.Context, req Request, connStr string, orgID int32, lt *LoadedTemplate, locale tenantcatalog.LocalePack) (string, error) {
	enabled := resolveEnabledIntegrations(req)
	zatcaEnabled := HasIntegration(enabled, tenantcatalog.IntegrationPackZATCA)
	sapEnabled := HasIntegration(enabled, tenantcatalog.IntegrationPackSAP)
	zatcaMode := req.ZATCAMode
	if zatcaMode == "" && zatcaEnabled {
		zatcaMode = "simulation"
	}
	settings, _ := json.Marshal(map[string]any{
		"profile":              req.Profile,
		"template":             lt.TemplateCode,
		"catalog_version":      lt.ReleaseVersion,
		"catalog_hash":         lt.ReleaseHash,
		"country_code":         locale.CountryCode,
		"locale_pack_code":     locale.Code,
		"locale_pack_version":  LatestLocalePackVersion,
		"currency":             locale.Currency,
		"plan":                 "provisioned",
		"enabled_integrations": enabled,
		"integrations": map[string]any{
			"sap":        sapEnabled,
			"zatca":      zatcaEnabled,
			"fbr":        HasIntegration(enabled, tenantcatalog.IntegrationPackFBR),
			"zatca_mode": zatcaMode,
			"zk":         req.EnableZK,
		},
		"organization_id": orgID,
	})
	tenantRow, err := s.MasterRepo.CreateTenant(ctx, repository.CreateTenantParams{
		TenantName: req.TenantName,
		Slug:       req.Slug,
		DbConnStr:  connStr,
		IsActive:   pgtype.Bool{Bool: true, Valid: true},
		Settings:   settings,
	})
	if err != nil {
		return "", fmt.Errorf("create master tenant row: %s", SanitizeError(err))
	}
	if s.OnTenantCreated != nil {
		s.OnTenantCreated(req.Slug)
	}
	return tenantRow.ID.String(), nil
}
