package tenantprovision

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

const catalogMetaKey = "catalog"
const catalogMetaGolden = "golden"

// Service provisions tenants from the master golden catalog superset.
type Service struct {
	MasterPool      *pgxpool.Pool
	MasterRepo      *repository.Queries
	MigrationsDir   string
	DBNamePrefix    string
	OnTenantCreated func(slug string)
}

type StoreInput struct {
	Name      string `json:"name"`
	Code      string `json:"code"`
	StoreType string `json:"store_type"`
}

type Request struct {
	TenantName       string                    `json:"tenant_name"`
	Slug             string                    `json:"slug"`
	Profile          tenantcatalog.ProfileCode `json:"profile"`
	OrganizationName string                    `json:"organization_name"`
	OrganizationCode string                    `json:"organization_code"`
	Stores           []StoreInput              `json:"stores"`
	AdminUsername    string                    `json:"admin_username"`
	AdminEmail       string                    `json:"admin_email"`
	AdminPassword    string                    `json:"admin_password"`
	EnableSAP        bool                      `json:"enable_sap"`
	EnableZATCA      bool                      `json:"enable_zatca"`
}

type Result struct {
	TenantID       string `json:"tenant_id"`
	Slug           string `json:"slug"`
	Database       string `json:"database"`
	OrganizationID int32  `json:"organization_id"`
	AdminUserID    int32  `json:"admin_user_id"`
}

// SeedMasterGoldenCatalog writes the full superset into the master database (modules/menus/submenus/permissions/roles).
func (s *Service) SeedMasterGoldenCatalog(ctx context.Context) error {
	if s.MasterPool == nil {
		return fmt.Errorf("master pool is required")
	}
	return s.applyCatalog(ctx, s.MasterPool, tenantcatalog.GoldenCatalog(), true)
}

// Provision creates DB, migrates, clones profile subset, org/stores, admin user, and master tenants row.
func (s *Service) Provision(ctx context.Context, req Request) (*Result, error) {
	if err := validateRequest(req); err != nil {
		return nil, err
	}
	prof, ok := tenantcatalog.ProfileByCode(req.Profile)
	if !ok {
		return nil, fmt.Errorf("unknown profile %q", req.Profile)
	}
	modules := tenantcatalog.FilterGolden(req.Profile)
	if len(modules) == 0 {
		return nil, fmt.Errorf("profile %q has no modules", req.Profile)
	}

	dbName := s.databaseName(req.Slug)
	connStr, err := s.buildTenantConnStr(dbName)
	if err != nil {
		return nil, err
	}
	if err := s.createDatabase(ctx, dbName); err != nil {
		return nil, err
	}
	if err := s.applyAtlasMigrations(connStr); err != nil {
		return nil, fmt.Errorf("migrate tenant db: %w", err)
	}

	tenantPool, err := pgxpool.New(ctx, connStr)
	if err != nil {
		return nil, fmt.Errorf("connect tenant db: %w", err)
	}
	defer tenantPool.Close()

	if err := s.applyCatalog(ctx, tenantPool, modules, false); err != nil {
		return nil, err
	}

	orgID, err := s.createOrganization(ctx, tenantPool, req, prof)
	if err != nil {
		return nil, err
	}
	if err := s.createStores(ctx, tenantPool, orgID, req); err != nil {
		return nil, err
	}
	adminID, err := s.createAdminUser(ctx, tenantPool, orgID, req)
	if err != nil {
		return nil, err
	}

	settings, _ := json.Marshal(map[string]any{
		"profile":        req.Profile,
		"plan":           "provisioned",
		"integrations":   integrationSettings(req, prof),
		"organization_id": orgID,
	})
	tenantID, err := s.MasterRepo.CreateTenant(ctx, repository.CreateTenantParams{
		TenantName: req.TenantName,
		Slug:       req.Slug,
		DbConnStr:  connStr,
		IsActive:   pgtype.Bool{Bool: true, Valid: true},
		Settings:   settings,
	})
	if err != nil {
		return nil, fmt.Errorf("create master tenant row: %w", err)
	}
	if s.OnTenantCreated != nil {
		s.OnTenantCreated(req.Slug)
	}
	return &Result{
		TenantID:       tenantID.ID.String(),
		Slug:           req.Slug,
		Database:       dbName,
		OrganizationID: orgID,
		AdminUserID:    adminID,
	}, nil
}

func integrationSettings(req Request, prof tenantcatalog.Profile) map[string]bool {
	sap, zatca := req.EnableSAP, req.EnableZATCA
	if m, ok := prof.Metadata["integrations"].(map[string]bool); ok {
		if !req.EnableSAP && !req.EnableZATCA {
			sap, zatca = m["sap"], m["zatca"]
		}
	}
	return map[string]bool{"sap": sap, "zatca": zatca}
}

func validateRequest(req Request) error {
	slug := strings.TrimSpace(req.Slug)
	if slug == "" || !regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$`).MatchString(slug) {
		return fmt.Errorf("invalid slug")
	}
	if strings.TrimSpace(req.TenantName) == "" {
		return fmt.Errorf("tenant_name required")
	}
	if strings.TrimSpace(req.AdminUsername) == "" || strings.TrimSpace(req.AdminPassword) == "" {
		return fmt.Errorf("admin credentials required")
	}
	return nil
}

func (s *Service) databaseName(slug string) string {
	prefix := strings.TrimSpace(s.DBNamePrefix)
	if prefix == "" {
		prefix = "nembus_"
	}
	return prefix + strings.ReplaceAll(slug, "-", "_")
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
	ssl := "disable"
	return fmt.Sprintf("postgres://%s:%s@%s:%d/%s?sslmode=%s", user, pass, host, port, dbName, ssl), nil
}

func (s *Service) createDatabase(ctx context.Context, dbName string) error {
	cfg := s.MasterPool.Config().ConnConfig
	adminURL := fmt.Sprintf("postgres://%s:%s@%s:%d/postgres?sslmode=disable",
		cfg.User, cfg.Password, cfg.Host, cfg.Port)
	conn, err := pgx.Connect(ctx, adminURL)
	if err != nil {
		return err
	}
	defer conn.Close(ctx)
	_, err = conn.Exec(ctx, fmt.Sprintf(`CREATE DATABASE "%s"`, dbName))
	if err != nil && !strings.Contains(strings.ToLower(err.Error()), "already exists") {
		return err
	}
	return nil
}

func (s *Service) applyAtlasMigrations(dbURL string) error {
	dir := s.MigrationsDir
	if dir == "" {
		return fmt.Errorf("migrations dir not configured")
	}
	abs, err := filepath.Abs(dir)
	if err != nil {
		return err
	}
	if _, err := os.Stat(abs); err != nil {
		return fmt.Errorf("migrations path: %w", err)
	}
	cmd := exec.Command("atlas", "migrate", "apply",
		"--dir", "file://"+abs,
		"--url", dbURL,
	)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("%w: %s", err, string(out))
	}
	return nil
}

func (s *Service) applyCatalog(ctx context.Context, pool *pgxpool.Pool, modules []tenantcatalog.GoldenModule, golden bool) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	meta := fmt.Sprintf(`{"%s":"%s"}`, catalogMetaKey, catalogMetaGolden)

	for _, mod := range modules {
		var modID int32
		err := tx.QueryRow(ctx, `
			INSERT INTO modules (name, code, description, icon, display_order, is_active, metadata)
			VALUES ($1,$2,$3,$4,$5,true,$6::jsonb)
			ON CONFLICT (code) DO UPDATE SET
				name=EXCLUDED.name, description=EXCLUDED.description, icon=EXCLUDED.icon,
				display_order=EXCLUDED.display_order, is_active=true, metadata=EXCLUDED.metadata
			RETURNING id`,
			mod.Name, mod.Code, mod.Description, mod.Icon, mod.Order, meta,
		).Scan(&modID)
		if err != nil {
			return fmt.Errorf("module %s: %w", mod.Code, err)
		}
		permCode := mod.Code + ":access"
		var permID int32
		err = tx.QueryRow(ctx, `
			INSERT INTO permissions (name, code, description, metadata)
			VALUES ($1,$2,$3,'{}'::jsonb)
			ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name
			RETURNING id`,
			mod.Name+" access", permCode, "Access "+mod.Name,
		).Scan(&permID)
		if err != nil {
			return fmt.Errorf("permission %s: %w", permCode, err)
		}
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
				modID, menu.Name, menu.Code, menu.RoutePath, menu.Icon, menu.Order, meta,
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
					menuID, sm.Name, sm.Code, sm.RoutePath, sm.Icon, sm.Order, meta,
				).Scan(&submenuID)
				if err != nil {
					return fmt.Errorf("submenu %s: %w", sm.Code, err)
				}
				_, _ = tx.Exec(ctx, `INSERT INTO submenu_permissions (submenu_id, permission_id, metadata)
					VALUES ($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING`, submenuID, permID)
			}
		}
		_ = golden
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO roles (name, code, description, is_system_role, is_active, metadata)
		VALUES ('Tenant Administrator','tenant_admin','Full access for provisioned tenant',true,true,'{}'::jsonb)
		ON CONFLICT (code) DO NOTHING`)
	if err != nil {
		return err
	}
	var roleID int32
	err = tx.QueryRow(ctx, `SELECT id FROM roles WHERE code='tenant_admin' LIMIT 1`).Scan(&roleID)
	if err != nil {
		return err
	}
	rows, err := tx.Query(ctx, `SELECT id FROM permissions WHERE code LIKE '%:access'`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var pid int32
		if err := rows.Scan(&pid); err != nil {
			return err
		}
		_, _ = tx.Exec(ctx, `INSERT INTO role_permissions (role_id, permission_id, metadata)
			VALUES ($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING`, roleID, pid)
	}
	return tx.Commit(ctx)
}

func (s *Service) createOrganization(ctx context.Context, pool *pgxpool.Pool, req Request, prof tenantcatalog.Profile) (int32, error) {
	meta := map[string]any{
		"profile": req.Profile,
		"zatca":   map[string]bool{"enabled": req.EnableZATCA},
		"sap":     map[string]bool{"enabled": req.EnableSAP},
	}
	metaBytes, _ := json.Marshal(meta)
	code := req.OrganizationCode
	if code == "" {
		code = strings.ToUpper(req.Slug)
	}
	name := req.OrganizationName
	if name == "" {
		name = req.TenantName
	}
	var orgID int32
	err := pool.QueryRow(ctx, `
		INSERT INTO organizations (name, code, is_active, metadata)
		VALUES ($1,$2,true,$3::jsonb)
		ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name
		RETURNING id`, name, code, metaBytes).Scan(&orgID)
	return orgID, err
}

func (s *Service) createStores(ctx context.Context, pool *pgxpool.Pool, orgID int32, req Request) error {
	stores := req.Stores
	if len(stores) == 0 {
		stores = []StoreInput{{Name: "Main store", Code: "MAIN", StoreType: "retail"}}
	}
	for _, st := range stores {
		meta := `{}`
		_, err := pool.Exec(ctx, `
			INSERT INTO stores (organization_id, name, code, store_type, is_warehouse, is_pos_enabled, timezone, is_active, metadata)
			VALUES ($1,$2,$3,$4,false,true,'Asia/Riyadh',true,$5::jsonb)
			ON CONFLICT (organization_id, code) DO NOTHING`,
			orgID, st.Name, st.Code, st.StoreType, meta)
		if err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) createAdminUser(ctx context.Context, pool *pgxpool.Pool, orgID int32, req Request) (int32, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(req.AdminPassword), bcrypt.DefaultCost)
	if err != nil {
		return 0, err
	}
	email := req.AdminEmail
	if email == "" {
		email = req.AdminUsername + "@" + req.Slug + ".local"
	}
	var userID int32
	err = pool.QueryRow(ctx, `
		INSERT INTO users (organization_id, first_name, last_name, username, email, password_hash, is_active, metadata)
		VALUES ($1,'Admin','User',$2,$3,$4,true,'{}'::jsonb)
		ON CONFLICT (username) DO UPDATE SET password_hash=EXCLUDED.password_hash
		RETURNING id`,
		orgID, req.AdminUsername, email, string(hash)).Scan(&userID)
	if err != nil {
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