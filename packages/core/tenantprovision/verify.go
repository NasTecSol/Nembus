package tenantprovision

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/jackc/pgx/v5/pgxpool"
)

// VerificationReport captures all §2A and DoD cross-domain integrity checks for a provisioned tenant.
type VerificationReport struct {
	Slug              string         `json:"slug"`
	Database          string         `json:"database,omitempty"`
	Passed            bool           `json:"passed"`
	CatalogVersion    int32          `json:"catalog_version"`
	MasterVersion     int32          `json:"master_version"`
	CatalogHash       string         `json:"catalog_hash"`
	MasterHash        string         `json:"master_hash"`
	HashMatchesMaster bool           `json:"hash_matches_master"`
	Counts            map[string]int `json:"counts"`
	Checks            map[string]bool `json:"checks"`
	Errors            []string       `json:"errors,omitempty"`
}

// VerifyTenant connects to a registered tenant DB and validates all §2A & cross-domain integrity checks.
func (s *Service) VerifyTenant(ctx context.Context, slug string) (*VerificationReport, error) {
	if s.MasterPool == nil {
		return nil, fmt.Errorf("%w: master pool required", ErrValidation)
	}
	var connStr string
	var settingsRaw []byte
	err := s.MasterPool.QueryRow(ctx, `SELECT db_conn_str, settings FROM tenants WHERE slug = $1`, slug).Scan(&connStr, &settingsRaw)
	if err != nil {
		return nil, fmt.Errorf("%w: tenant %q not found in master DB", ErrNotFound, slug)
	}
	var masterVer int32
	var masterHash string
	if err := s.MasterPool.QueryRow(ctx, `SELECT version, content_hash FROM catalog_releases WHERE status = 'published' ORDER BY version DESC LIMIT 1`).Scan(&masterVer, &masterHash); err != nil {
		return nil, fmt.Errorf("load master release: %w", err)
	}

	tPool, err := pgxpool.New(ctx, connStr)
	if err != nil {
		return nil, fmt.Errorf("connect tenant db: %s", SanitizeError(err))
	}
	defer tPool.Close()

	rep, err := s.verifyTenantPool(ctx, tPool, slug, masterVer, masterHash)
	if err != nil {
		return nil, err
	}
	rep.Database = s.databaseName(slug)
	return rep, nil
}

func (s *Service) verifyTenantPool(ctx context.Context, pool *pgxpool.Pool, slug string, masterVer int32, masterHash string) (*VerificationReport, error) {
	rep := &VerificationReport{
		Slug:          slug,
		MasterVersion: masterVer,
		MasterHash:    masterHash,
		Counts:        map[string]int{},
		Checks:        map[string]bool{},
	}

	count := func(name, query string) int {
		var n int
		if err := pool.QueryRow(ctx, query).Scan(&n); err != nil {
			rep.Errors = append(rep.Errors, fmt.Sprintf("%s query error: %s", name, SanitizeError(err)))
			return -1
		}
		rep.Counts[name] = n
		return n
	}

	navMods := count("nav_modules", `SELECT COUNT(*) FROM modules WHERE is_active = true`)
	navMenus := count("nav_menus", `SELECT COUNT(*) FROM menus WHERE is_active = true`)
	uoms := count("uoms", `SELECT COUNT(*) FROM units_of_measure WHERE is_active = true`)
	pkgTpls := count("uom_packaging_templates", `SELECT COUNT(*) FROM uom_packaging_templates WHERE is_active = true`)
	pkgLvls := count("uom_packaging_template_levels", `SELECT COUNT(*) FROM uom_packaging_template_levels`)
	polDefs := count("policy_definitions", `SELECT COUNT(*) FROM policy_definitions WHERE is_active = true`)
	orgPols := count("org_policies", `SELECT COUNT(*) FROM org_policies`)
	polRules := count("policy_rules", `SELECT COUNT(*) FROM policy_rules`)
	appPols := count("approval_policies", `SELECT COUNT(*) FROM approval_policies`)
	nEvents := count("notification_event_types", `SELECT COUNT(*) FROM notification_event_types`)
	nChans := count("notification_channels", `SELECT COUNT(*) FROM notification_channels`)
	nTpls := count("notification_templates", `SELECT COUNT(*) FROM notification_templates`)
	nRules := count("notification_rules", `SELECT COUNT(*) FROM notification_rules`)
	taxes := count("tax_categories", `SELECT COUNT(*) FROM tax_categories WHERE is_active = true`)
	pTerms := count("payment_terms", `SELECT COUNT(*) FROM payment_terms WHERE is_active = true`)
	pTpls := count("printing_templates", `SELECT COUNT(*) FROM printing_templates WHERE is_active = true`)
	sRec := count("store_receipt_settings", `SELECT COUNT(*) FROM store_receipt_settings`)
	roles := count("roles", `SELECT COUNT(*) FROM roles WHERE is_active = true`)
	priceLists := count("price_lists", `SELECT COUNT(*) FROM price_lists WHERE is_active = true`)
	products := count("products", `SELECT COUNT(*) FROM products WHERE is_active = true`)
	variants := count("product_variants", `SELECT COUNT(*) FROM product_variants WHERE is_active = true`)
	uomConvs := count("product_uom_conversions", `SELECT COUNT(*) FROM product_uom_conversions`)
	customers := count("customers", `SELECT COUNT(*) FROM customers WHERE is_active = true`)
	stores := count("stores", `SELECT COUNT(*) FROM stores WHERE is_active = true`)
	coaAccounts := count("coa_accounts", `SELECT COUNT(*) FROM chart_of_accounts WHERE is_active = true`)
	glMappings := count("gl_mappings", `SELECT COUNT(*) FROM gl_account_mappings`)
	costCenters := count("cost_centers", `SELECT COUNT(*) FROM cost_centers WHERE is_active = true`)
	journalEntries := count("journal_entries", `SELECT COUNT(*) FROM journal_entries`)

	// Org catalog version/hash stamp
	var orgMetaRaw []byte
	if err := pool.QueryRow(ctx, `SELECT metadata FROM organizations ORDER BY id ASC LIMIT 1`).Scan(&orgMetaRaw); err == nil {
		var m map[string]any
		if json.Unmarshal(orgMetaRaw, &m) == nil {
			if v, ok := m["catalog_version"].(float64); ok {
				rep.CatalogVersion = int32(v)
			}
			if h, ok := m["catalog_hash"].(string); ok {
				rep.CatalogHash = h
			}
		}
	}
	rep.HashMatchesMaster = rep.CatalogHash != "" && rep.CatalogHash == masterHash && rep.CatalogVersion == masterVer

	// Cross-domain integrity SQL assertions
	var badNotifRules int
	_ = pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM notification_rules nr
		WHERE NOT EXISTS (SELECT 1 FROM notification_event_types e WHERE e.id = nr.event_type_id)
		   OR (nr.target_role_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM roles r WHERE r.id = nr.target_role_id))
		   OR NOT EXISTS (SELECT 1 FROM notification_templates nt WHERE nt.organization_id = nr.organization_id AND nt.event_type_id = nr.event_type_id)`).Scan(&badNotifRules)

	var badApprovalPerms int
	_ = pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM approval_policies ap
		WHERE NOT EXISTS (SELECT 1 FROM permissions p WHERE p.code = ap.required_permission)`).Scan(&badApprovalPerms)

	var badPolicyRules int
	_ = pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM policy_rules pr
		WHERE (pr.required_permission <> '' AND NOT EXISTS (SELECT 1 FROM permissions p WHERE p.code = pr.required_permission))
		   OR (pr.target_role_code <> '' AND NOT EXISTS (SELECT 1 FROM roles r WHERE r.code = pr.target_role_code))`).Scan(&badPolicyRules)

	var badProductUOM int
	_ = pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM products p
		WHERE p.base_uom_id IS NULL OR NOT EXISTS (SELECT 1 FROM units_of_measure u WHERE u.id = p.base_uom_id)`).Scan(&badProductUOM)

	var badPkgLevels int
	_ = pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM uom_packaging_template_levels l
		WHERE NOT EXISTS (SELECT 1 FROM units_of_measure u WHERE u.id = l.uom_id)`).Scan(&badPkgLevels)

	var storesMissingSetup int
	_ = pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM stores s
		WHERE s.default_price_list_id IS NULL
		   OR NOT EXISTS (SELECT 1 FROM store_price_lists spl WHERE spl.store_id = s.id)
		   OR NOT EXISTS (SELECT 1 FROM store_receipt_settings srs WHERE srs.store_id = s.id)`).Scan(&storesMissingSetup)

	var masterOnlyLeaked int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM modules WHERE code = ANY($1)`, tenantcatalog.MasterOnlyModuleCodes()).Scan(&masterOnlyLeaked)
	var masterOnlyPerms int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM permissions WHERE code = ANY($1)`, tenantcatalog.MasterOnlyPermissionCodes()).Scan(&masterOnlyPerms)
	var masterTenantsRoutes int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM submenus WHERE route_path LIKE '/admin/tenants%'`).Scan(&masterTenantsRoutes)

	var adminAssigned int
	_ = pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM user_roles ur
		JOIN roles r ON r.id = ur.role_id
		WHERE r.code = 'tenant_admin'`).Scan(&adminAssigned)

	var mustChangeCount int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM users WHERE (metadata->>'must_change_password')::boolean = true`).Scan(&mustChangeCount)

	var externalChannelsOn int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM notification_channels WHERE channel_type <> 'in_app' AND is_active = true`).Scan(&externalChannelsOn)

	assertCheck := func(name string, ok bool, failMsg string) {
		rep.Checks[name] = ok
		if !ok {
			rep.Errors = append(rep.Errors, failMsg)
		}
	}

	assertCheck("nav_populated", navMods > 0 && navMenus > 0, "navigation modules/menus empty")
	assertCheck("uoms_and_packaging", uoms >= 5 && pkgTpls >= 2 && pkgLvls >= 4 && badPkgLevels == 0, "UOM or packaging templates incomplete")
	// Thresholds match published 3D Golden Catalog minima (C4-BLOCKER-03): approvals=4, notification templates=7.
	assertCheck("policies_seeded", polDefs >= 5 && orgPols >= 5 && polRules >= 3 && badPolicyRules == 0, "org policies or policy rules incomplete or dangling ref")
	assertCheck("approvals_seeded", appPols >= 4 && badApprovalPerms == 0, "approval policies incomplete or dangling permission")
	assertCheck("notifications_seeded", nEvents >= 8 && nChans >= 4 && nTpls >= 7 && nRules >= 4 && badNotifRules == 0 && externalChannelsOn == 0, "notification setup incomplete, dangling ref, or external channel enabled")
	assertCheck("tax_payment_print", taxes >= 3 && pTerms >= 2 && pTpls >= 1 && sRec >= stores && stores > 0, "tax/payment/receipt setup incomplete")
	assertCheck("roles_and_admin", roles >= 6 && adminAssigned >= 1 && mustChangeCount >= 1 && masterOnlyLeaked == 0 && masterOnlyPerms == 0 && masterTenantsRoutes == 0, "roles/admin invalid or master-only catalog leaked")
	assertCheck("products_and_price_lists", priceLists >= 2 && products >= 2 && variants >= 2 && uomConvs >= 2 && badProductUOM == 0 && customers >= 1, "products/variants/price lists/UOM conversions/customer incomplete")
	assertCheck("stores_complete", stores > 0 && storesMissingSetup == 0, "one or more stores missing default price list or receipt settings")
	var ledgerImbalance float64
	_ = pool.QueryRow(ctx, `SELECT COALESCE(SUM(debit - credit), 0)::float8 FROM journal_lines`).Scan(&ledgerImbalance)

	assertCheck("accounting_coa_and_mappings", coaAccounts >= 10 && glMappings >= 6, fmt.Sprintf("accounting COA/GL mappings incomplete (coa=%d, mappings=%d)", coaAccounts, glMappings))
	assertCheck("accounting_ledger_seeded", costCenters >= 2 && journalEntries >= 1 && ledgerImbalance == 0, fmt.Sprintf("cost centers/opening journal incomplete or unbalanced (cc=%d, je=%d, diff=%.2f)", costCenters, journalEntries, ledgerImbalance))
	assertCheck("catalog_hash_matches_master", rep.HashMatchesMaster, fmt.Sprintf("catalog hash/version mismatch (tenant=%d/%s master=%d/%s)", rep.CatalogVersion, rep.CatalogHash, masterVer, masterHash))

	rep.Passed = len(rep.Errors) == 0
	return rep, nil
}

// UpgradeDryRunReport previews catalog release propagation (N -> M) for an existing tenant (MVP design + dry-run).
type UpgradeDryRunReport struct {
	Slug               string   `json:"slug"`
	CurrentVersion     int32    `json:"current_version"`
	TargetVersion      int32    `json:"target_version"`
	UpToDate           bool     `json:"up_to_date"`
	SeededUnchanged    int      `json:"seeded_unchanged_policies"`
	CustomizedSkipped  int      `json:"customized_skipped_policies"`
	PlannedActions     []string `json:"planned_actions"`
}

func (s *Service) UpgradeDryRun(ctx context.Context, slug string) (*UpgradeDryRunReport, error) {
	var connStr string
	var settingsRaw []byte
	if err := s.MasterPool.QueryRow(ctx, `SELECT db_conn_str, settings FROM tenants WHERE slug = $1`, slug).Scan(&connStr, &settingsRaw); err != nil {
		return nil, fmt.Errorf("%w: tenant %q", ErrNotFound, slug)
	}
	var targetVer int32
	if err := s.MasterPool.QueryRow(ctx, `SELECT version FROM catalog_releases WHERE status='published' ORDER BY version DESC LIMIT 1`).Scan(&targetVer); err != nil {
		return nil, err
	}
	var settings map[string]any
	_ = json.Unmarshal(settingsRaw, &settings)
	var curVer int32
	if v, ok := settings["catalog_version"].(float64); ok {
		curVer = int32(v)
	}
	tPool, err := pgxpool.New(ctx, connStr)
	if err != nil {
		return nil, fmt.Errorf("connect tenant db: %s", SanitizeError(err))
	}
	defer tPool.Close()

	var unchanged, customized int
	_ = tPool.QueryRow(ctx, `SELECT COUNT(*) FROM org_policies WHERE is_customized = false`).Scan(&unchanged)
	_ = tPool.QueryRow(ctx, `SELECT COUNT(*) FROM org_policies WHERE is_customized = true`).Scan(&customized)

	rep := &UpgradeDryRunReport{
		Slug:              slug,
		CurrentVersion:    curVer,
		TargetVersion:     targetVer,
		UpToDate:          curVer == targetVer,
		SeededUnchanged:   unchanged,
		CustomizedSkipped: customized,
	}
	if rep.UpToDate {
		rep.PlannedActions = []string{"no-op: tenant already on latest published catalog release"}
	} else {
		rep.PlannedActions = []string{
			fmt.Sprintf("diff release %d -> %d", curVer, targetVer),
			fmt.Sprintf("update %d seeded-unchanged org_policies", unchanged),
			fmt.Sprintf("preserve %d customized org_policies", customized),
			fmt.Sprintf("stamp tenants.settings.catalog_version = %d", targetVer),
		}
	}
	return rep, nil
}
