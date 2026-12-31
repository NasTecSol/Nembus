package tenantprovision

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type BackfillOptions struct {
	TenantSlug string
	DryRun     bool
}

type BackfillTenantReport struct {
	Slug                   string   `json:"slug"`
	CountryCode            string   `json:"country_code"`
	LocalePack             string   `json:"locale_pack"`
	DryRun                 bool     `json:"dry_run"`
	Actions                []string `json:"actions,omitempty"`
	Warnings               []string `json:"warnings,omitempty"`
	COAUpdated             int      `json:"coa_updated"`
	TaxesUpdated           int      `json:"taxes_updated"`
	PaymentsUpserted       int      `json:"payments_upserted"`
	FiscalConfigUpserted   int      `json:"fiscal_config_upserted"`
	IntegrationsBackfilled []string `json:"integrations_backfilled,omitempty"`
}

type BackfillReport struct {
	DryRun  bool                   `json:"dry_run"`
	Tenants []BackfillTenantReport `json:"tenants"`
}

// BackfillLocalePack stamps locale/fiscal metadata and role-key provenance onto existing tenant DBs.
// It is idempotent and never alters rows marked is_customized=true.
func (s *Service) BackfillLocalePack(ctx context.Context, opts BackfillOptions) (*BackfillReport, error) {
	if s.MasterPool == nil {
		return nil, fmt.Errorf("%w: master pool required", ErrValidation)
	}
	q := `SELECT slug, db_conn_str, COALESCE(settings, '{}'::jsonb) FROM tenants WHERE is_active = true`
	args := []any{}
	if strings.TrimSpace(opts.TenantSlug) != "" {
		slug := strings.ToLower(strings.TrimSpace(opts.TenantSlug))
		if err := ValidateSlug(slug); err != nil {
			return nil, err
		}
		q += ` AND slug = $1`
		args = append(args, slug)
	}
	q += ` ORDER BY slug ASC`
	rows, err := s.MasterPool.Query(ctx, q, args...)
	if err != nil {
		return nil, fmt.Errorf("list tenants: %s", SanitizeError(err))
	}
	defer rows.Close()

	type tenantRow struct {
		slug     string
		connStr  string
		settings []byte
	}
	var tenants []tenantRow
	for rows.Next() {
		var tr tenantRow
		if err := rows.Scan(&tr.slug, &tr.connStr, &tr.settings); err != nil {
			return nil, err
		}
		tenants = append(tenants, tr)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(tenants) == 0 {
		return nil, fmt.Errorf("%w: no matching tenants", ErrNotFound)
	}

	report := &BackfillReport{DryRun: opts.DryRun}
	for _, tr := range tenants {
		r, err := s.backfillOneTenant(ctx, tr.slug, tr.connStr, tr.settings, opts.DryRun)
		if err != nil {
			r = BackfillTenantReport{Slug: tr.slug, DryRun: opts.DryRun, Warnings: []string{SanitizeError(err)}}
		}
		report.Tenants = append(report.Tenants, r)
	}
	return report, nil
}

func (s *Service) backfillOneTenant(ctx context.Context, slug, connStr string, settingsRaw []byte, dryRun bool) (BackfillTenantReport, error) {
	var settings map[string]any
	_ = json.Unmarshal(settingsRaw, &settings)
	countryCode := "SA"
	if v, _ := settings["country_code"].(string); strings.TrimSpace(v) != "" {
		countryCode = strings.ToUpper(strings.TrimSpace(v))
	} else if v, _ := settings["locale_pack_code"].(string); strings.TrimSpace(v) != "" {
		countryCode = strings.ToUpper(strings.TrimSpace(v))
	}
	locale, ok := tenantcatalog.LocalePackByCode(countryCode)
	if !ok {
		locale, _ = tenantcatalog.LocalePackByCode("SA")
		countryCode = locale.Code
	}
	r := BackfillTenantReport{Slug: slug, CountryCode: countryCode, LocalePack: locale.Code, DryRun: dryRun}

	pool, err := pgxpool.New(ctx, connStr)
	if err != nil {
		return r, fmt.Errorf("connect tenant db: %s", SanitizeError(err))
	}
	defer pool.Close()

	tx, err := pool.Begin(ctx)
	if err != nil {
		return r, err
	}
	defer tx.Rollback(ctx)

	// 1) Organization fiscal metadata (only fill missing / stamp version; never overwrite customized business identity).
	var orgID int32
	var curCountry, curCurrency, curTZ, curVersion string
	var curFY int
	err = tx.QueryRow(ctx, `SELECT id, COALESCE(country_code,''), COALESCE(default_currency,''), COALESCE(timezone,''), COALESCE(fiscal_year_start_month,0), COALESCE(locale_pack_version,'') FROM organizations ORDER BY id ASC LIMIT 1`).Scan(&orgID, &curCountry, &curCurrency, &curTZ, &curFY, &curVersion)
	if err != nil {
		return r, fmt.Errorf("load organization: %w", err)
	}
	needsOrg := strings.TrimSpace(curCountry) == "" || strings.TrimSpace(curCurrency) == "" || strings.TrimSpace(curVersion) == "" || curFY == 0
	if needsOrg {
		r.Actions = append(r.Actions, "stamp organizations fiscal metadata / locale_pack_version")
		if !dryRun {
			_, err = tx.Exec(ctx, `
				UPDATE organizations SET
					country_code = CASE WHEN COALESCE(country_code,'') = '' THEN $2 ELSE country_code END,
					default_currency = CASE WHEN COALESCE(default_currency,'') = '' THEN $3 ELSE default_currency END,
					currency_code = CASE WHEN COALESCE(currency_code,'') = '' THEN $3 ELSE currency_code END,
					timezone = CASE WHEN COALESCE(timezone,'') = '' THEN $4 ELSE timezone END,
					fiscal_year_start_month = CASE WHEN COALESCE(fiscal_year_start_month,0) = 0 THEN $5 ELSE fiscal_year_start_month END,
					locale_pack_version = CASE WHEN COALESCE(locale_pack_version,'') = '' THEN 'v1' ELSE locale_pack_version END,
					metadata = COALESCE(metadata,'{}'::jsonb) || jsonb_build_object('locale_pack_code',$6,'locale_pack_version','v1','country_code',$2)
				WHERE id = $1`, orgID, locale.CountryCode, locale.Currency, locale.Timezone, locale.FiscalYearStartMonth, locale.Code)
			if err != nil {
				return r, fmt.Errorf("backfill organization: %w", err)
			}
		}
	}

	// 1b) Legacy integration-pack entitlement backfill (additive only).
	// Tenants provisioned before organizations.enabled_integrations existed
	// carry their entitlement in active modules / org_policies / fiscal config.
	// Preserve those as explicit opt-ins so gating never strips live tenants.
	var curEnabledRaw []byte
	if err := tx.QueryRow(ctx, `SELECT COALESCE(enabled_integrations,'[]'::jsonb) FROM organizations WHERE id=$1`, orgID).Scan(&curEnabledRaw); err != nil {
		return r, fmt.Errorf("load enabled_integrations: %w", err)
	}
	var curEnabled []string
	_ = json.Unmarshal(curEnabledRaw, &curEnabled)
	legacyEnabled := deriveLegacyEnabledIntegrations(ctx, tx, orgID)
	mergedEnabled, addedEnabled := mergeLegacyIntegrations(curEnabled, legacyEnabled)
	if len(addedEnabled) > 0 {
		r.IntegrationsBackfilled = addedEnabled
		r.Actions = append(r.Actions, "backfill enabled_integrations: "+strings.Join(addedEnabled, ","))
		if !dryRun {
			mergedJSON, _ := json.Marshal(mergedEnabled)
			if _, err := tx.Exec(ctx, `UPDATE organizations SET enabled_integrations = $2::jsonb, updated_at = NOW() WHERE id = $1`, orgID, string(mergedJSON)); err != nil {
				return r, fmt.Errorf("backfill enabled_integrations: %w", err)
			}
		}
	}

	// 2) Chart of accounts role-key + provenance (match by account_code; preserve customized rows).
	for _, acc := range locale.ChartOfAccounts {
		labelsJSON, _ := json.Marshal(acc.Labels)
		nameAR := strings.TrimSpace(acc.Labels["ar"])
		if nameAR == "" {
			nameAR = strings.TrimSpace(acc.Labels["ur"])
		}
		accHash := tenantcatalog.ContentHash(acc)
		origin := fmt.Sprintf("locale:%s:v1:%s", locale.Code, acc.Key)
		if dryRun {
			var cnt int
			_ = tx.QueryRow(ctx, `SELECT COUNT(*) FROM chart_of_accounts WHERE organization_id=$1 AND account_code=$2 AND (is_customized=false OR is_customized IS NULL) AND (COALESCE(system_role_key,'')='' OR COALESCE(content_hash,'')='')`, orgID, acc.Code).Scan(&cnt)
			if cnt > 0 {
				r.COAUpdated += cnt
				r.Actions = append(r.Actions, "stamp coa role/provenance: "+acc.Code)
			}
			continue
		}
		tag, err := tx.Exec(ctx, `
			UPDATE chart_of_accounts
			SET system_role_key = CASE WHEN COALESCE(is_customized,false)=false AND COALESCE(system_role_key,'')='' THEN NULLIF($3,'') ELSE system_role_key END,
			    name_ar = CASE WHEN COALESCE(is_customized,false)=false AND COALESCE(name_ar,'')='' THEN NULLIF($4,'') ELSE name_ar END,
			    labels = CASE WHEN COALESCE(is_customized,false)=false AND (labels IS NULL OR labels = '{}'::jsonb) THEN $5::jsonb ELSE labels END,
			    catalog_origin = COALESCE(NULLIF(catalog_origin,''), $6),
			    content_hash = COALESCE(NULLIF(content_hash,''), $7),
			    updated_at = NOW()
			WHERE organization_id=$1 AND account_code=$2`,
			orgID, acc.Code, acc.SystemRoleKey, nameAR, labelsJSON, origin, accHash)
		if err != nil {
			return r, fmt.Errorf("backfill coa %s: %w", acc.Code, err)
		}
		r.COAUpdated += int(tag.RowsAffected())
	}

	// 3) Tax categories: stamp gl_role_key/provenance (preserve customized rows).
	for _, tc := range locale.TaxCategories {
		hash := tenantcatalog.ContentHash(tc)
		origin := fmt.Sprintf("locale:%s:v1:%s", locale.Code, tc.Key)
		if dryRun {
			var cnt int
			_ = tx.QueryRow(ctx, `SELECT COUNT(*) FROM tax_categories WHERE code=$1 AND (is_customized=false OR is_customized IS NULL) AND (COALESCE(gl_role_key,'')='' OR COALESCE(content_hash,'')='')`, tc.Code).Scan(&cnt)
			if cnt > 0 {
				r.TaxesUpdated += cnt
				r.Actions = append(r.Actions, "stamp tax role/provenance: "+tc.Code)
			}
			continue
		}
		tag, err := tx.Exec(ctx, `
			UPDATE tax_categories SET
				gl_role_key = CASE WHEN COALESCE(is_customized,false)=false AND COALESCE(gl_role_key,'')='' THEN NULLIF($2,'') ELSE gl_role_key END,
				compliance_code = CASE WHEN COALESCE(is_customized,false)=false AND COALESCE(compliance_code,'')='' THEN NULLIF($3,'') ELSE compliance_code END,
				exemption_reason_code = CASE WHEN COALESCE(is_customized,false)=false AND COALESCE(exemption_reason_code,'')='' THEN NULLIF($4,'') ELSE exemption_reason_code END,
				catalog_origin = COALESCE(NULLIF(catalog_origin,''), $5),
				content_hash = COALESCE(NULLIF(content_hash,''), $6),
				updated_at = NOW()
			WHERE code=$1`, tc.Code, tc.GLRoleKey, tc.ComplianceCode, strings.TrimSpace(tc.ExemptionReason), origin, hash)
		if err != nil {
			return r, fmt.Errorf("backfill tax %s: %w", tc.Code, err)
		}
		r.TaxesUpdated += int(tag.RowsAffected())
	}

	// 4) Fiscal config: insert if missing (idempotent).
	var fiscalCount int
	_ = tx.QueryRow(ctx, `SELECT COUNT(*) FROM tenant_fiscal_config WHERE organization_id=$1 AND fiscal_regime=$2`, orgID, locale.FiscalRegime).Scan(&fiscalCount)
	if fiscalCount == 0 {
		r.Actions = append(r.Actions, "insert tenant_fiscal_config:"+locale.FiscalRegime)
		if !dryRun {
			fiscalCfg := make(map[string]any, len(locale.FiscalConfig)+2)
			for k, v := range locale.FiscalConfig {
				fiscalCfg[k] = v
			}
			fiscalCfg["fiscal_year_start_month"] = locale.FiscalYearStartMonth
			fiscalCfg["currency_code"] = locale.Currency
			cfgJSON, _ := json.Marshal(fiscalCfg)
			hash := tenantcatalog.ContentHash(fiscalCfg)
			_, err = tx.Exec(ctx, `
				INSERT INTO tenant_fiscal_config (organization_id, country_code, fiscal_regime, regime_config, catalog_origin, content_hash, is_customized, is_active)
				VALUES ($1,$2,$3,$4::jsonb,$5,$6,false,true)
				ON CONFLICT (organization_id, fiscal_regime) DO NOTHING`,
				orgID, locale.CountryCode, locale.FiscalRegime, cfgJSON,
				fmt.Sprintf("locale:%s:v1:fiscal:%s", locale.Code, locale.FiscalRegime), hash)
			if err != nil {
				return r, fmt.Errorf("backfill fiscal config: %w", err)
			}
			r.FiscalConfigUpserted++
		} else {
			r.FiscalConfigUpserted++
		}
	}

	// 5) Payment methods: insert missing only (never overwrite existing/customized).
	for i, pm := range locale.PaymentMethods {
		var cnt int
		_ = tx.QueryRow(ctx, `SELECT COUNT(*) FROM tenant_payment_methods WHERE organization_id=$1 AND code=$2`, orgID, pm.Code).Scan(&cnt)
		if cnt > 0 {
			continue
		}
		r.Actions = append(r.Actions, "insert tenant_payment_method:"+pm.Code)
		if dryRun {
			r.PaymentsUpserted++
			continue
		}
		pmMeta, _ := json.Marshal(map[string]any{"catalog_origin": fmt.Sprintf("locale:%s:v1:%s", locale.Code, pm.Key), "locale_pack": locale.Code})
		hash := tenantcatalog.ContentHash(pm)
		enabled := PaymentMethodDefaultEnabled(pm)
		_, err = tx.Exec(ctx, `
			INSERT INTO tenant_payment_methods (
				organization_id, code, name, method_kind, provider,
				clearing_role_key, is_gateway, is_enabled, display_order, config,
				catalog_origin, content_hash, is_customized, metadata
			) VALUES ($1,$2,$3,$4,NULLIF($5,''),NULLIF($6,''),$7,$8,$9,'{}'::jsonb,$10,$11,false,$12::jsonb)
			ON CONFLICT (organization_id, code) DO NOTHING`,
			orgID, pm.Code, pm.Name, pm.MethodKind, pm.Provider,
			pm.ClearingGLRoleKey, pm.MethodKind == "gateway", enabled, i+1,
			fmt.Sprintf("locale:%s:v1:%s", locale.Code, pm.Key), hash, pmMeta)
		if err != nil {
			return r, fmt.Errorf("backfill payment method %s: %w", pm.Code, err)
		}
		r.PaymentsUpserted++
	}

	if dryRun {
		_ = tx.Rollback(ctx) // explicit; defer also safe
		return r, nil
	}
	if err := tx.Commit(ctx); err != nil {
		return r, err
	}
	return r, nil
}

// mergeLegacyIntegrations returns the additive union of currently enabled and
// legacy-derived integration packs, preserving canonical pack order, plus the
// list of newly added packs. Never removes an already-enabled pack.
func mergeLegacyIntegrations(current, legacy []string) ([]string, []string) {
	curNorm := NormalizeIntegrationCodes(current)
	merged := NormalizeIntegrationCodes(append(append([]string{}, curNorm...), legacy...))
	added := make([]string, 0)
	for _, pack := range merged {
		if !HasIntegration(curNorm, pack) {
			added = append(added, pack)
		}
	}
	return merged, added
}

// deriveLegacyEnabledIntegrations infers integration-pack opt-ins from
// pre-pack artifacts: active integration modules, non-disabled integration
// policies, and active tenant_fiscal_config regimes.
func deriveLegacyEnabledIntegrations(ctx context.Context, tx pgx.Tx, orgID int32) []string {
	var codes []string
	rows, err := tx.Query(ctx, `SELECT code FROM modules WHERE code IN ('zatca','fbr','sap') AND is_active = true`)
	if err == nil {
		for rows.Next() {
			var code string
			if rows.Scan(&code) == nil {
				codes = append(codes, code)
			}
		}
		rows.Close()
	}
	polRows, err := tx.Query(ctx, `
		SELECT policy_key, value::text FROM org_policies
		WHERE organization_id = $1 AND store_id IS NULL
		  AND policy_key IN ('zatca.reporting_mode','fbr.reporting_mode','sap.sync_enabled')`, orgID)
	if err == nil {
		for polRows.Next() {
			var key, val string
			if polRows.Scan(&key, &val) != nil {
				continue
			}
			switch key {
			case "zatca.reporting_mode":
				if !policyValueFalse(val) {
					codes = append(codes, tenantcatalog.IntegrationPackZATCA)
				}
			case "fbr.reporting_mode":
				if !policyValueFalse(val) {
					codes = append(codes, tenantcatalog.IntegrationPackFBR)
				}
			case "sap.sync_enabled":
				if policyValueTrue(val) {
					codes = append(codes, tenantcatalog.IntegrationPackSAP)
				}
			}
		}
		polRows.Close()
	}
	fcRows, err := tx.Query(ctx, `SELECT fiscal_regime FROM tenant_fiscal_config WHERE organization_id = $1 AND is_active = true`, orgID)
	if err == nil {
		for fcRows.Next() {
			var regime string
			if fcRows.Scan(&regime) == nil {
				switch strings.ToLower(strings.TrimSpace(regime)) {
				case "zatca":
					codes = append(codes, tenantcatalog.IntegrationPackZATCA)
				case "fbr":
					codes = append(codes, tenantcatalog.IntegrationPackFBR)
				}
			}
		}
		fcRows.Close()
	}
	return NormalizeIntegrationCodes(codes)
}

func policyValueTrue(val string) bool {
	v := strings.Trim(strings.TrimSpace(val), `"`)
	return v == "true" || v == "1"
}

func policyValueFalse(val string) bool {
	v := strings.Trim(strings.TrimSpace(val), `"`)
	return v == "" || v == "disabled" || v == "false" || v == "0"
}
