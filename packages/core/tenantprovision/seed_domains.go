package tenantprovision

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// seedAllDomains seeds every §2A domain plus sample price lists, products+variants,
// UOM conversions, store price lists, receipt settings, and default walk-in customer
// inside a single transaction in strict FK order.
// Returns a one-time SAP agent API key (empty when SAP is not enabled).
func (s *Service) seedAllDomains(
	ctx context.Context,
	pool *pgxpool.Pool,
	orgID int32,
	storeIDs []int32,
	lt *LoadedTemplate,
	req Request,
	locale tenantcatalog.LocalePack,
) (string, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)

	bundle := lt.DomainDefaults
	originPrefix := fmt.Sprintf("release:%d:", lt.ReleaseVersion)
	localeOrigin := fmt.Sprintf("locale:%s:v1:", locale.Code)

	// 1. Ensure standard currencies (locale currency + common settlement currencies)
	_, err = tx.Exec(ctx, `
		INSERT INTO currencies (code, name, symbol, decimal_places, is_active)
		VALUES ('SAR', 'Saudi Riyal', 'ر.س', 2, true),
		       ('USD', 'US Dollar', '$', 2, true),
		       ('AED', 'UAE Dirham', 'د.إ', 2, true),
		       ('PKR', 'Pakistani Rupee', '₨', 2, true)
		ON CONFLICT (code) DO NOTHING`)
	if err != nil {
		return "", fmt.Errorf("seed currencies: %w", err)
	}
	// Ensure locale currency is present even if not in the static list above.
	_, err = tx.Exec(ctx, `
		INSERT INTO currencies (code, name, symbol, decimal_places, is_active)
		VALUES ($1, $2, $2, 2, true)
		ON CONFLICT (code) DO NOTHING`, locale.Currency, locale.Currency)
	if err != nil {
		return "", fmt.Errorf("seed locale currency %s: %w", locale.Currency, err)
	}

	// 2. Units of Measure
	uomIDByCode := make(map[string]int32, len(bundle.UOMs))
	for _, u := range bundle.UOMs {
		meta, _ := json.Marshal(map[string]any{
			"catalog_origin": originPrefix + u.Key,
			"content_hash":   tenantcatalog.ContentHash(u),
		})
		var id int32
		err := tx.QueryRow(ctx, `
			INSERT INTO units_of_measure (code, name, uom_type, decimal_places, is_active, metadata)
			VALUES ($1,$2,$3,$4,true,$5::jsonb)
			ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, uom_type = EXCLUDED.uom_type
			RETURNING id`,
			u.Code, u.Name, u.UOMType, u.DecimalPlaces, meta,
		).Scan(&id)
		if err != nil {
			return "", fmt.Errorf("seed uom %s: %w", u.Code, err)
		}
		uomIDByCode[u.Code] = id
	}

	// 3. UOM Packaging Templates + Levels
	for _, pt := range bundle.PackagingTemplates {
		baseUOMID := uomIDByCode[pt.UOMCode]
		var tplID int32
		err := tx.QueryRow(ctx, `
			INSERT INTO uom_packaging_templates (organization_id, uom_id, name, code, is_active)
			VALUES ($1,$2,$3,$4,true)
			ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, uom_id = EXCLUDED.uom_id
			RETURNING id`,
			orgID, baseUOMID, pt.Name, pt.Code,
		).Scan(&tplID)
		if err != nil {
			return "", fmt.Errorf("seed packaging template %s: %w", pt.Code, err)
		}
		for _, lvl := range pt.Levels {
			lvlUOMID, ok := uomIDByCode[lvl.UOMCode]
			if !ok {
				return "", fmt.Errorf("packaging template %s level %d references unknown UOM %s", pt.Code, lvl.LevelOrder, lvl.UOMCode)
			}
			_, err := tx.Exec(ctx, `
				INSERT INTO uom_packaging_template_levels (template_id, level_order, uom_id, multiplier)
				VALUES ($1,$2,$3,$4)
				ON CONFLICT (template_id, level_order) DO UPDATE SET uom_id = EXCLUDED.uom_id, multiplier = EXCLUDED.multiplier`,
				tplID, lvl.LevelOrder, lvlUOMID, lvl.Multiplier,
			)
			if err != nil {
				return "", fmt.Errorf("seed packaging level %s/%d: %w", pt.Code, lvl.LevelOrder, err)
			}
		}
	}

	// 4. Policy Definitions + Org Policies + Policy Rules + Policy Rule Defaults
	policyDefs := append([]tenantcatalog.PolicyDefinitionTemplate{}, bundle.PolicyDefinitions...)
	if req.EnableSAP {
		policyDefs = append(policyDefs, tenantcatalog.SAPPolicyDefinitions()...)
	}
	polDefIDByKey := make(map[string]int32, len(policyDefs))
	for _, pd := range policyDefs {
		defVal := pd.DefaultValue
		// Apply tenant integration/preset overrides safely
		switch pd.Key {
		case "zatca.reporting_mode":
			if req.ZATCAMode != "" {
				defVal = req.ZATCAMode
			} else if req.EnableZATCA {
				defVal = "simulation"
			}
		case "sap.sync_enabled":
			defVal = req.EnableSAP
		case "pricing.max_cashier_discount_pct":
			if req.PolicyPreset == "strict" {
				defVal = 10
			} else if req.PolicyPreset == "relaxed" {
				defVal = 30
			}
		}
		defValJSON, _ := json.Marshal(defVal)
		pHash := tenantcatalog.ContentHash(pd)
		var pdID int32
		err := tx.QueryRow(ctx, `
			INSERT INTO policy_definitions (key, domain, name, description, value_type, default_value, override_level, catalog_origin, content_hash, is_active)
			VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,true)
			ON CONFLICT (key) DO UPDATE SET default_value = EXCLUDED.default_value, content_hash = EXCLUDED.content_hash
			RETURNING id`,
			pd.Key, pd.Domain, pd.Name, pd.Description, pd.ValueType, defValJSON, pd.OverrideLevel, originPrefix+pd.Key, pHash,
		).Scan(&pdID)
		if err != nil {
			return "", fmt.Errorf("seed policy_definition %s: %w", pd.Key, err)
		}
		polDefIDByKey[pd.Key] = pdID

		_, err = tx.Exec(ctx, `
			INSERT INTO org_policies (organization_id, store_id, policy_definition_id, policy_key, value, catalog_origin, content_hash, is_customized)
			VALUES ($1,NULL,$2,$3,$4::jsonb,$5,$6,false)
			ON CONFLICT ON CONSTRAINT uq_org_policies_scope_key DO NOTHING`,
			orgID, pdID, pd.Key, defValJSON, originPrefix+pd.Key, pHash,
		)
		if err != nil {
			return "", fmt.Errorf("seed org_policy %s: %w", pd.Key, err)
		}
	}

	for _, pr := range bundle.PolicyRules {
		condBytes, _ := json.Marshal(pr.Condition)
		rHash := tenantcatalog.ContentHash(pr)
		_, err = tx.Exec(ctx, `
			INSERT INTO policy_rule_defaults (template_code, rule_key, domain, resource, condition, action, required_permission, target_role_code, is_enabled, catalog_origin, content_hash)
			VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11)
			ON CONFLICT (template_code, rule_key) DO NOTHING`,
			string(lt.TemplateCode), pr.Key, pr.Domain, pr.Resource, condBytes, pr.Action, pr.RequiredPermission, pr.TargetRoleCode, pr.IsEnabled, originPrefix+pr.Key, rHash,
		)
		if err != nil {
			return "", fmt.Errorf("seed policy_rule_default %s: %w", pr.Key, err)
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO policy_rules (organization_id, store_id, key, domain, resource, condition, action, required_permission, target_role_code, is_enabled, catalog_origin, content_hash)
			VALUES ($1,NULL,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11)
			ON CONFLICT ON CONSTRAINT uq_policy_rules_scope_key DO NOTHING`,
			orgID, pr.Key, pr.Domain, pr.Resource, condBytes, pr.Action, pr.RequiredPermission, pr.TargetRoleCode, pr.IsEnabled, originPrefix+pr.Key, rHash,
		)
		if err != nil {
			return "", fmt.Errorf("seed policy_rule %s: %w", pr.Key, err)
		}
	}

	// 5. Approval / Review Policies
	approvalPolicies := append([]tenantcatalog.ApprovalPolicyTemplate{}, bundle.ApprovalPolicies...)
	if req.EnableSAP {
		approvalPolicies = append(approvalPolicies, tenantcatalog.SAPApprovalPolicies()...)
	}
	for _, ap := range approvalPolicies {
		isEnabled := ap.IsEnabled
		reqAppr := ap.RequiresApproval
		// Defensive: SAP policies only active when explicitly enabled.
		if ap.Domain == "sap_invoice" {
			isEnabled = req.EnableSAP
			reqAppr = req.EnableSAP
		}
		rulesMap := map[string]any{
			"approver_role_code": ap.ApproverRoleCode,
			"catalog_origin":     originPrefix + ap.Key,
			"content_hash":       tenantcatalog.ContentHash(ap),
		}
		for k, v := range ap.Rules {
			rulesMap[k] = v
		}
		rulesJSON, _ := json.Marshal(rulesMap)
		_, err = tx.Exec(ctx, `
			INSERT INTO approval_policies (organization_id, domain, action, is_enabled, requires_approval, required_permission, rules)
			VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
			ON CONFLICT (organization_id, domain, action) DO UPDATE SET
				is_enabled = EXCLUDED.is_enabled,
				requires_approval = EXCLUDED.requires_approval,
				required_permission = EXCLUDED.required_permission,
				rules = EXCLUDED.rules`,
			orgID, ap.Domain, ap.Action, isEnabled, reqAppr, ap.RequiredPermission, rulesJSON,
		)
		if err != nil {
			return "", fmt.Errorf("seed approval_policy %s: %w", ap.Domain, err)
		}
	}

	// 6. Notifications: Event Types -> Channels -> Templates -> Rules
	notificationEventTypes := append([]tenantcatalog.NotificationEventTypeTemplate{}, bundle.NotificationEventTypes...)
	notificationTemplates := append([]tenantcatalog.NotificationTemplateDef{}, bundle.NotificationTemplates...)
	notificationRules := append([]tenantcatalog.NotificationRuleTemplate{}, bundle.NotificationRules...)
	if req.EnableSAP {
		notificationEventTypes = append(notificationEventTypes, tenantcatalog.SAPNotificationEventTypes()...)
		notificationTemplates = append(notificationTemplates, tenantcatalog.SAPNotificationTemplates()...)
		notificationRules = append(notificationRules, tenantcatalog.SAPNotificationRules()...)
	}
	for _, evt := range notificationEventTypes {
		_, err = tx.Exec(ctx, `
			INSERT INTO notification_event_types (id, category, description)
			VALUES ($1,$2,$3)
			ON CONFLICT (id) DO UPDATE SET category = EXCLUDED.category, description = EXCLUDED.description`,
			evt.ID, evt.Category, evt.Description,
		)
		if err != nil {
			return "", fmt.Errorf("seed notification_event_type %s: %w", evt.ID, err)
		}
	}
	for _, ch := range bundle.NotificationChannels {
		cfgJSON, _ := json.Marshal(ch.Config)
		// Safe-for-demo rule: only in_app is enabled by default; external channels stay OFF.
		active := ch.ChannelType == "in_app"
		_, err = tx.Exec(ctx, `
			INSERT INTO notification_channels (organization_id, channel_type, is_active, config)
			VALUES ($1,$2,$3,$4::jsonb)
			ON CONFLICT (organization_id, channel_type) DO UPDATE SET is_active = EXCLUDED.is_active`,
			orgID, ch.ChannelType, active, cfgJSON,
		)
		if err != nil {
			return "", fmt.Errorf("seed notification_channel %s: %w", ch.ChannelType, err)
		}
	}
	for _, tpl := range notificationTemplates {
		_, err = tx.Exec(ctx, `
			INSERT INTO notification_templates (organization_id, event_type_id, channel_type, locale, subject_template, body_template)
			VALUES ($1,$2,$3,$4,$5,$6)
			ON CONFLICT (organization_id, event_type_id, channel_type, locale) DO NOTHING`,
			orgID, tpl.EventTypeID, tpl.ChannelType, tpl.Locale, tpl.SubjectTemplate, tpl.BodyTemplate,
		)
		if err != nil {
			return "", fmt.Errorf("seed notification_template %s: %w", tpl.Key, err)
		}
	}
	for _, nr := range notificationRules {
		var roleID *int32
		if nr.TargetRoleCode != "" {
			var rid int32
			if err := tx.QueryRow(ctx, `SELECT id FROM roles WHERE code = $1`, nr.TargetRoleCode).Scan(&rid); err != nil {
				return "", fmt.Errorf("notification rule %s references missing role %s: %w", nr.Key, nr.TargetRoleCode, err)
			}
			roleID = &rid
		}
		chsJSON, _ := json.Marshal(nr.Channels)
		condJSON, _ := json.Marshal(nr.Conditions)
		// Idempotent insert check by (organization_id, event_type_id, audience_type, target_role_id)
		var existingRule int
		_ = tx.QueryRow(ctx, `
			SELECT COUNT(*) FROM notification_rules
			WHERE organization_id = $1 AND event_type_id = $2 AND audience_type = $3 AND (target_role_id IS NOT DISTINCT FROM $4)`,
			orgID, nr.EventTypeID, nr.AudienceType, roleID,
		).Scan(&existingRule)
		if existingRule == 0 {
			_, err = tx.Exec(ctx, `
				INSERT INTO notification_rules (organization_id, event_type_id, audience_type, target_role_id, channels, conditions, is_active)
				VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)`,
				orgID, nr.EventTypeID, nr.AudienceType, roleID, chsJSON, condJSON, nr.IsActive,
			)
			if err != nil {
				return "", fmt.Errorf("seed notification_rule %s: %w", nr.Key, err)
			}
		}
	}

	// 7. Tax Categories (LocalePack-driven; system_role_key wired, idempotent, preserves customized rows)
	taxIDByCode := make(map[string]int32, len(locale.TaxCategories))
	for _, tc := range locale.TaxCategories {
		meta, _ := json.Marshal(map[string]any{"catalog_origin": localeOrigin + tc.Key, "locale_pack": locale.Code})
		taxHash := tenantcatalog.ContentHash(tc)
		exemptCode := strings.TrimSpace(tc.ExemptionReason)
		var id int32
		err := tx.QueryRow(ctx, `
			INSERT INTO tax_categories (
				name, code, tax_rate, is_inclusive, is_active, metadata,
				gl_role_key, compliance_code, exemption_reason_code, is_compound,
				catalog_origin, content_hash, is_customized
			)
			VALUES ($1,$2,$3,$4,true,$5::jsonb,$6,$7,NULLIF($8,''),$9,$10,$11,false)
			ON CONFLICT (code) DO UPDATE SET
				tax_rate = CASE WHEN tax_categories.is_customized THEN tax_categories.tax_rate ELSE EXCLUDED.tax_rate END,
				is_inclusive = CASE WHEN tax_categories.is_customized THEN tax_categories.is_inclusive ELSE EXCLUDED.is_inclusive END,
				gl_role_key = CASE WHEN tax_categories.is_customized THEN tax_categories.gl_role_key ELSE EXCLUDED.gl_role_key END,
				compliance_code = CASE WHEN tax_categories.is_customized THEN tax_categories.compliance_code ELSE EXCLUDED.compliance_code END,
				exemption_reason_code = CASE WHEN tax_categories.is_customized THEN tax_categories.exemption_reason_code ELSE EXCLUDED.exemption_reason_code END,
				is_compound = CASE WHEN tax_categories.is_customized THEN tax_categories.is_compound ELSE EXCLUDED.is_compound END,
				catalog_origin = EXCLUDED.catalog_origin,
				content_hash = EXCLUDED.content_hash
			RETURNING id`,
			tc.Name, tc.Code, tc.TaxRate, tc.IsInclusive, meta,
			tc.GLRoleKey, tc.ComplianceCode, exemptCode, len(tc.Components) > 0,
			localeOrigin+tc.Key, taxHash,
		).Scan(&id)
		if err != nil {
			return "", fmt.Errorf("seed tax_category %s: %w", tc.Code, err)
		}
		taxIDByCode[tc.Code] = id

		// Stacked components (parallel-only base; order preserved; never overwrite existing rates)
		for i, comp := range tc.Components {
			compMeta, _ := json.Marshal(map[string]any{
				"catalog_origin": localeOrigin + comp.Key,
				"locale_pack":    locale.Code,
				"content_hash":   tenantcatalog.ContentHash(comp),
			})
			seq := i + 1
			_, err = tx.Exec(ctx, `
				INSERT INTO tax_category_components (
					tax_category_id, code, name, rate, sequence, is_inclusive, applies_on,
					gl_role_key, compliance_code, exemption_reason_code, metadata, is_active
				)
				VALUES ($1,$2,$3,$4,$5,false,'base',$6,$7,NULL,$8::jsonb,true)
				ON CONFLICT (tax_category_id, code) DO UPDATE SET
					name = EXCLUDED.name,
					gl_role_key = CASE WHEN COALESCE(tax_category_components.gl_role_key,'') = '' THEN EXCLUDED.gl_role_key ELSE tax_category_components.gl_role_key END,
					compliance_code = CASE WHEN COALESCE(tax_category_components.compliance_code,'') = '' THEN EXCLUDED.compliance_code ELSE tax_category_components.compliance_code END,
					metadata = EXCLUDED.metadata,
					updated_at = NOW()`,
				id, comp.Code, comp.Name, comp.Rate, seq,
				comp.GLRoleKey, comp.ComplianceCode, compMeta,
			)
			if err != nil {
				return "", fmt.Errorf("seed tax_component %s/%s: %w", tc.Code, comp.Code, err)
			}
		}
	}
	// Compatibility aliases for legacy demo bundle tax codes -> locale default tax.
	if _, ok := taxIDByCode["VAT15"]; !ok {
		for _, alias := range []string{"S", "ST18", "VAT15"} {
			if id, exists := taxIDByCode[alias]; exists {
				taxIDByCode["VAT15"] = id
				taxIDByCode["VAT15-INCL"] = taxIDByCode["S_INCL"]
				if taxIDByCode["VAT15-INCL"] == 0 {
					taxIDByCode["VAT15-INCL"] = id
				}
				break
			}
		}
	}
	// Ensure locale default is resolvable by generic key.
	if _, ok := taxIDByCode["STANDARD"]; !ok {
		for _, c := range []string{"S", "ST18", "VAT15"} {
			if id, exists := taxIDByCode[c]; exists {
				taxIDByCode["STANDARD"] = id
				break
			}
		}
	}

	// 7b. Tenant Fiscal Config (LocalePack regime router)
	fiscalCfg := make(map[string]any, len(locale.FiscalConfig)+2)
	for k, v := range locale.FiscalConfig {
		fiscalCfg[k] = v
	}
	fiscalCfg["fiscal_year_start_month"] = locale.FiscalYearStartMonth
	fiscalCfg["currency_code"] = locale.Currency
	fiscalCfgJSON, _ := json.Marshal(fiscalCfg)
	fiscalHash := tenantcatalog.ContentHash(fiscalCfg)
	_, err = tx.Exec(ctx, `
		INSERT INTO tenant_fiscal_config (
			organization_id, country_code, fiscal_regime, regime_config,
			catalog_origin, content_hash, is_customized, is_active
		)
		VALUES ($1,$2,$3,$4::jsonb,$5,$6,false,true)
		ON CONFLICT (organization_id, fiscal_regime) DO UPDATE SET
			country_code = CASE WHEN tenant_fiscal_config.is_customized THEN tenant_fiscal_config.country_code ELSE EXCLUDED.country_code END,
			regime_config = CASE WHEN tenant_fiscal_config.is_customized THEN tenant_fiscal_config.regime_config ELSE EXCLUDED.regime_config END,
			catalog_origin = EXCLUDED.catalog_origin,
			content_hash = EXCLUDED.content_hash,
			updated_at = NOW()`,
		orgID, locale.CountryCode, locale.FiscalRegime, fiscalCfgJSON,
		localeOrigin+"fiscal:"+locale.FiscalRegime, fiscalHash,
	)
	if err != nil {
		return "", fmt.Errorf("seed tenant_fiscal_config %s: %w", locale.FiscalRegime, err)
	}

	// 7c. Tenant Payment Methods (instrument vs gateway; gateways disabled by default)
	for i, pm := range locale.PaymentMethods {
		pmMeta, _ := json.Marshal(map[string]any{"catalog_origin": localeOrigin + pm.Key, "locale_pack": locale.Code})
		pmHash := tenantcatalog.ContentHash(pm)
		enabled := PaymentMethodDefaultEnabled(pm)
		_, err = tx.Exec(ctx, `
			INSERT INTO tenant_payment_methods (
				organization_id, code, name, method_kind, provider,
				clearing_role_key, is_gateway, is_enabled, display_order, config,
				catalog_origin, content_hash, is_customized, metadata
			)
			VALUES ($1,$2,$3,$4,NULLIF($5,''),NULLIF($6,''),$7,$8,$9,'{}'::jsonb,$10,$11,false,$12::jsonb)
			ON CONFLICT (organization_id, code) DO UPDATE SET
				name = CASE WHEN tenant_payment_methods.is_customized THEN tenant_payment_methods.name ELSE EXCLUDED.name END,
				method_kind = CASE WHEN tenant_payment_methods.is_customized THEN tenant_payment_methods.method_kind ELSE EXCLUDED.method_kind END,
				provider = CASE WHEN tenant_payment_methods.is_customized THEN tenant_payment_methods.provider ELSE EXCLUDED.provider END,
				clearing_role_key = CASE WHEN tenant_payment_methods.is_customized THEN tenant_payment_methods.clearing_role_key ELSE EXCLUDED.clearing_role_key END,
				is_gateway = CASE WHEN tenant_payment_methods.is_customized THEN tenant_payment_methods.is_gateway ELSE EXCLUDED.is_gateway END,
				catalog_origin = EXCLUDED.catalog_origin,
				content_hash = EXCLUDED.content_hash,
				updated_at = NOW()`,
			orgID, pm.Code, pm.Name, pm.MethodKind, pm.Provider,
			pm.ClearingGLRoleKey, pm.MethodKind == "gateway", enabled, i+1,
			localeOrigin+pm.Key, pmHash, pmMeta,
		)
		if err != nil {
			return "", fmt.Errorf("seed tenant_payment_method %s: %w", pm.Code, err)
		}
	}

	// 8. Payment Terms
	for _, pt := range bundle.PaymentTerms {
		_, err = tx.Exec(ctx, `
			INSERT INTO payment_terms (organization_id, code, name, due_days, discount_days, discount_percentage, is_active)
			VALUES ($1,$2,$3,$4,$5,$6,true)
			ON CONFLICT (code) DO NOTHING`,
			orgID, pt.Code, pt.Name, pt.DueDays, pt.DiscountDays, pt.DiscountPercentage,
		)
		if err != nil {
			return "", fmt.Errorf("seed payment_term %s: %w", pt.Code, err)
		}
	}

	// 9. Printing Templates & Store Receipt Settings
	var defaultReceiptTemplateID int64
	for _, pt := range bundle.PrintTemplates {
		cfgJSON, _ := json.Marshal(pt.Config)
		var id int64
		if pt.IsDefault {
			_ = tx.QueryRow(ctx, `
				SELECT id FROM printing_templates
				WHERE organization_id = $1 AND type = $2 AND language = $3 AND is_default = true
				LIMIT 1`,
				orgID, pt.Type, pt.Language,
			).Scan(&id)
		}
		if id == 0 {
			err := tx.QueryRow(ctx, `
				INSERT INTO printing_templates (organization_id, name, type, language, config, is_active, is_default)
				VALUES ($1,$2,$3,$4,$5::jsonb,true,$6)
				ON CONFLICT (organization_id, name, type, language) DO UPDATE SET config = EXCLUDED.config
				RETURNING id`,
				orgID, pt.Name, pt.Type, pt.Language, cfgJSON, pt.IsDefault,
			).Scan(&id)
			if err != nil {
				return "", fmt.Errorf("seed printing_template %s: %w", pt.Name, err)
			}
		}
		if pt.Type == "receipt" && pt.IsDefault {
			defaultReceiptTemplateID = id
		}
	}
	for _, stID := range storeIDs {
		if defaultReceiptTemplateID > 0 {
			_, err = tx.Exec(ctx, `
				INSERT INTO store_receipt_settings (store_id, organization_id, type, language, default_template_id)
				VALUES ($1,$2,'receipt','en',$3)
				ON CONFLICT (store_id, type, language) DO UPDATE SET default_template_id = EXCLUDED.default_template_id`,
				stID, orgID, defaultReceiptTemplateID,
			)
			if err != nil {
				return "", fmt.Errorf("seed store_receipt_settings store=%d: %w", stID, err)
			}
		}
	}

	// 10. Price Lists & Store Price Lists + Store default_price_list_id
	plIDByCode := make(map[string]int32, len(bundle.PriceLists))
	var retailPLID int32
	for _, pl := range bundle.PriceLists {
		meta, _ := json.Marshal(map[string]any{"catalog_origin": originPrefix + pl.Key, "locale_pack": locale.Code})
		plCurrency := strings.TrimSpace(pl.CurrencyCode)
		if plCurrency == "" || plCurrency == "SAR" {
			plCurrency = locale.Currency
		}
		plName := strings.ReplaceAll(pl.Name, "(SAR)", "("+locale.Currency+")")
		var id int32
		err := tx.QueryRow(ctx, `
			INSERT INTO price_lists (name, code, price_list_type, currency_code, is_default, is_active, metadata)
			VALUES ($1,$2,$3,$4,$5,true,$6::jsonb)
			ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, price_list_type = EXCLUDED.price_list_type, currency_code = EXCLUDED.currency_code
			RETURNING id`,
			plName, pl.Code, pl.PriceListType, plCurrency, pl.IsDefault, meta,
		).Scan(&id)
		if err != nil {
			return "", fmt.Errorf("seed price_list %s: %w", pl.Code, err)
		}
		plIDByCode[pl.Code] = id
		if pl.Code == "RETAIL" || pl.IsDefault {
			retailPLID = id
		}
	}
	for _, stID := range storeIDs {
		for code, plID := range plIDByCode {
			isDef := plID == retailPLID
			_, err = tx.Exec(ctx, `
				INSERT INTO store_price_lists (store_id, price_list_id, is_default, is_active)
				VALUES ($1,$2,$3,true)
				ON CONFLICT (store_id, price_list_id) DO NOTHING`,
				stID, plID, isDef,
			)
			if err != nil {
				return "", fmt.Errorf("seed store_price_lists store=%d pl=%s: %w", stID, code, err)
			}
		}
		if retailPLID > 0 {
			_, err = tx.Exec(ctx, `UPDATE stores SET default_price_list_id = $1 WHERE id = $2 AND default_price_list_id IS NULL`, retailPLID, stID)
			if err != nil {
				return "", fmt.Errorf("set store default_price_list_id: %w", err)
			}
		}
	}

	// 11. Sample Products + Variants + UOM Conversions + Product Prices
	productIDByKey := make(map[string]int32, len(bundle.Products))
	productIDBySKU := make(map[string]int32, len(bundle.Products))
	for _, prod := range bundle.Products {
		baseUOM := uomIDByCode[prod.BaseUOMCode]
		taxID := taxIDByCode[prod.TaxCode]
		prodType := "simple"
		if len(prod.Variants) > 0 {
			prodType = "variable"
		}
		meta, _ := json.Marshal(map[string]any{"catalog_origin": originPrefix + prod.Key})
		trackInventory := true
		if prod.TrackInventory != nil {
			trackInventory = *prod.TrackInventory
		}
		var prodID int32
		err := tx.QueryRow(ctx, `
			INSERT INTO products (organization_id, sku, name, description, base_uom_id, product_type, tax_category_id, is_active, is_sellable, is_purchasable, track_inventory, cost_price, metadata)
			VALUES ($1,$2,$3,$4,$5,$6,$7,true,true,true,$8,$9,$10::jsonb)
			ON CONFLICT (organization_id, sku) DO UPDATE SET name = EXCLUDED.name, base_uom_id = EXCLUDED.base_uom_id, tax_category_id = EXCLUDED.tax_category_id, track_inventory = EXCLUDED.track_inventory
			RETURNING id`,
			orgID, prod.SKU, prod.Name, prod.Description, baseUOM, prodType, taxID, trackInventory, prod.CostPrice, meta,
		).Scan(&prodID)
		if err != nil {
			return "", fmt.Errorf("seed product %s: %w", prod.SKU, err)
		}
		productIDByKey[prod.Key] = prodID
		productIDBySKU[prod.SKU] = prodID

		// UOM conversion (e.g. BOX -> EA = 12)
		if prod.AltUOMCode != "" && prod.AltUOMFactor > 0 {
			if altUOM, ok := uomIDByCode[prod.AltUOMCode]; ok {
				_, err = tx.Exec(ctx, `
					INSERT INTO product_uom_conversions (product_id, from_uom_id, to_uom_id, conversion_factor, is_default)
					VALUES ($1,$2,$3,$4,true)
					ON CONFLICT (product_id, from_uom_id, to_uom_id) DO UPDATE SET conversion_factor = EXCLUDED.conversion_factor`,
					prodID, altUOM, baseUOM, prod.AltUOMFactor,
				)
				if err != nil {
					return "", fmt.Errorf("seed uom conversion %s: %w", prod.SKU, err)
				}
			}
		}

		upsertPrice := func(varID any, plID int32, price float64) error {
			var existingID int32
			_ = tx.QueryRow(ctx, `
				SELECT id FROM product_prices
				WHERE product_id = $1 AND price_list_id = $2
				  AND product_variant_id IS NOT DISTINCT FROM $3
				  AND uom_id IS NOT DISTINCT FROM $4
				LIMIT 1`, prodID, plID, varID, baseUOM).Scan(&existingID)
			if existingID > 0 {
				_, err := tx.Exec(ctx, `UPDATE product_prices SET price = $1, is_active = true WHERE id = $2`, price, existingID)
				return err
			}
			_, err := tx.Exec(ctx, `
				INSERT INTO product_prices (product_id, product_variant_id, price_list_id, uom_id, price, min_quantity, is_active)
				VALUES ($1,$2,$3,$4,$5,1,true)`,
				prodID, varID, plID, baseUOM, price)
			return err
		}

		// Base product prices (RETAIL & WHOLESALE)
		if rPL, ok := plIDByCode["RETAIL"]; ok {
			if err := upsertPrice(nil, rPL, prod.RetailPrice); err != nil {
				return "", fmt.Errorf("seed retail price %s: %w", prod.SKU, err)
			}
		}
		if wPL, ok := plIDByCode["WHOLESALE"]; ok {
			if err := upsertPrice(nil, wPL, prod.WholesalePrice); err != nil {
				return "", fmt.Errorf("seed wholesale price %s: %w", prod.SKU, err)
			}
		}

		// Variants + variant prices
		for _, v := range prod.Variants {
			attrJSON, _ := json.Marshal(v.Attributes)
			var varID int32
			err := tx.QueryRow(ctx, `
				INSERT INTO product_variants (product_id, variant_sku, variant_name, variant_attributes, is_active)
				VALUES ($1,$2,$3,$4::jsonb,true)
				ON CONFLICT (variant_sku) DO UPDATE SET variant_name = EXCLUDED.variant_name
				RETURNING id`,
				prodID, v.SKU, v.Name, attrJSON,
			).Scan(&varID)
			if err != nil {
				return "", fmt.Errorf("seed variant %s: %w", v.SKU, err)
			}
			if rPL, ok := plIDByCode["RETAIL"]; ok {
				if err := upsertPrice(varID, rPL, v.Retail); err != nil {
					return "", fmt.Errorf("seed variant retail price %s: %w", v.SKU, err)
				}
			}
			if wPL, ok := plIDByCode["WHOLESALE"]; ok {
				if err := upsertPrice(varID, wPL, v.Wholesale); err != nil {
					return "", fmt.Errorf("seed variant wholesale price %s: %w", v.SKU, err)
				}
			}
		}
	}

	// 11a. Generic manufacturing spec templates, product spec links & BOM templates
	specTemplateIDByCode := make(map[string]uuid.UUID, len(bundle.SpecTemplates))
	for _, st := range bundle.SpecTemplates {
		schemaJSON, _ := json.Marshal(st.Schema)
		pricingJSON, _ := json.Marshal(st.PricingRules)
		uiJSON, _ := json.Marshal(st.UISchema)
		meta, _ := json.Marshal(map[string]any{"catalog_origin": originPrefix + st.Key})
		var id uuid.UUID
		err := tx.QueryRow(ctx, `
			INSERT INTO spec_templates (organization_id, code, name, description, schema, pricing_rules, ui_schema, version, is_active, metadata)
			VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,1,true,$8::jsonb)
			ON CONFLICT (organization_id, code) DO UPDATE SET
				name = EXCLUDED.name,
				description = EXCLUDED.description,
				schema = EXCLUDED.schema,
				pricing_rules = EXCLUDED.pricing_rules,
				ui_schema = EXCLUDED.ui_schema,
				is_active = true,
				metadata = EXCLUDED.metadata
			RETURNING id`,
			orgID, st.Code, st.Name, st.Description, schemaJSON, pricingJSON, uiJSON, meta,
		).Scan(&id)
		if err != nil {
			return "", fmt.Errorf("seed spec_template %s: %w", st.Code, err)
		}
		specTemplateIDByCode[st.Code] = id
	}

	for _, link := range bundle.ProductSpecLinks {
		prodID, ok := productIDByKey[link.ProductKey]
		if !ok {
			return "", fmt.Errorf("seed product_spec_link %s references missing product key %s", link.Key, link.ProductKey)
		}
		tmplID, ok := specTemplateIDByCode[link.SpecTemplateCode]
		if !ok {
			return "", fmt.Errorf("seed product_spec_link %s references missing spec template %s", link.Key, link.SpecTemplateCode)
		}
		var addonProductID any = nil
		if link.AddonServiceSKU != "" {
			if id, exists := productIDBySKU[link.AddonServiceSKU]; exists {
				addonProductID = id
			}
		}
		meta, _ := json.Marshal(map[string]any{"catalog_origin": originPrefix + link.Key})
		_, err := tx.Exec(ctx, `
			INSERT INTO product_spec_links (organization_id, product_id, spec_template_id, addon_service_product_id, is_required, is_active, sort_order, metadata)
			VALUES ($1,$2,$3,$4,$5,true,$6,$7::jsonb)
			ON CONFLICT ON CONSTRAINT uq_product_spec_links_scope DO UPDATE SET
				addon_service_product_id = EXCLUDED.addon_service_product_id,
				is_required = EXCLUDED.is_required,
				is_active = true,
				sort_order = EXCLUDED.sort_order,
				metadata = EXCLUDED.metadata,
				updated_at = CURRENT_TIMESTAMP`,
			orgID, prodID, tmplID, addonProductID, link.IsRequired, link.SortOrder, meta,
		)
		if err != nil {
			return "", fmt.Errorf("seed product_spec_link %s: %w", link.Key, err)
		}
	}

	for _, bom := range bundle.BOMTemplates {
		prodID, ok := productIDByKey[bom.ProductKey]
		if !ok {
			return "", fmt.Errorf("seed bom_template %s references missing product key %s", bom.Code, bom.ProductKey)
		}
		var outputUOMID any = nil
		if bom.OutputUOMCode != "" {
			if id, exists := uomIDByCode[bom.OutputUOMCode]; exists {
				outputUOMID = id
			}
		}
		outputQty := bom.OutputQuantity
		if outputQty <= 0 {
			outputQty = 1
		}
		meta, _ := json.Marshal(map[string]any{"catalog_origin": originPrefix + bom.Key})
		var bomID uuid.UUID
		err := tx.QueryRow(ctx, `
			INSERT INTO bom_templates (organization_id, product_id, code, name, version, is_default, output_quantity, output_uom_id, is_active, metadata)
			VALUES ($1,$2,$3,$4,1,$5,$6,$7,true,$8::jsonb)
			ON CONFLICT (organization_id, code, version) DO UPDATE SET
				product_id = EXCLUDED.product_id,
				name = EXCLUDED.name,
				is_default = EXCLUDED.is_default,
				output_quantity = EXCLUDED.output_quantity,
				output_uom_id = EXCLUDED.output_uom_id,
				is_active = true,
				metadata = EXCLUDED.metadata
			RETURNING id`,
			orgID, prodID, bom.Code, bom.Name, bom.IsDefault, outputQty, outputUOMID, meta,
		).Scan(&bomID)
		if err != nil {
			return "", fmt.Errorf("seed bom_template %s: %w", bom.Code, err)
		}
		if _, err := tx.Exec(ctx, `DELETE FROM bom_lines WHERE bom_template_id = $1 AND organization_id = $2`, bomID, orgID); err != nil {
			return "", fmt.Errorf("reset bom_lines %s: %w", bom.Code, err)
		}
		for _, line := range bom.Lines {
			compID, ok := productIDByKey[line.ComponentProductKey]
			if !ok {
				return "", fmt.Errorf("seed bom_line %s references missing component product key %s", bom.Code, line.ComponentProductKey)
			}
			var lineUOMID any = nil
			if line.UOMCode != "" {
				if id, exists := uomIDByCode[line.UOMCode]; exists {
					lineUOMID = id
				}
			}
			lineMeta, _ := json.Marshal(map[string]any{"catalog_origin": originPrefix + bom.Key})
			_, err := tx.Exec(ctx, `
				INSERT INTO bom_lines (bom_template_id, organization_id, component_product_id, quantity, uom_id, scrap_percentage, is_optional, sort_order, metadata)
				VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
				bomID, orgID, compID, line.Quantity, lineUOMID, line.ScrapPercentage, line.IsOptional, line.SortOrder, lineMeta,
			)
			if err != nil {
				return "", fmt.Errorf("seed bom_line %s: %w", bom.Code, err)
			}
		}
	}

	// 12. Default Walk-In Customer
	var plArg any = nil
	if retailPLID > 0 {
		plArg = retailPLID
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO customers (organization_id, customer_code, name, customer_type, price_list_id, is_active, metadata)
		VALUES ($1,'WALK-IN','Walk-In Customer','walk_in',$2,true,'{"default":true}'::jsonb)
		ON CONFLICT (organization_id, customer_code) DO NOTHING`,
		orgID, plArg,
	)
	if err != nil {
		return "", fmt.Errorf("seed default customer: %w", err)
	}

	// 13. Default Chart of Accounts from LocalePack + Vertical overlay (role-key wired, idempotent)
	coaIDByCode := make(map[string]int32, len(locale.ChartOfAccounts)+16)
	coaIDByRole := make(map[string]int32, len(locale.ChartOfAccounts)+16)
	upsertCOA := func(acc tenantcatalog.LocaleChartOfAccount, origin string, parentArg any) (int32, error) {
		var id int32
		_ = tx.QueryRow(ctx, `SELECT id FROM chart_of_accounts WHERE organization_id = $1 AND account_code = $2 LIMIT 1`, orgID, acc.Code).Scan(&id)
		labelsJSON, _ := json.Marshal(acc.Labels)
		nameAR := strings.TrimSpace(acc.Labels["ar"])
		if nameAR == "" {
			nameAR = strings.TrimSpace(acc.Labels["ur"])
		}
		accHash := tenantcatalog.ContentHash(acc)
		metaJSON, _ := json.Marshal(map[string]any{"catalog_origin": origin, "locale_pack": locale.Code})
		if id > 0 {
			_, err := tx.Exec(ctx, `
				UPDATE chart_of_accounts
				SET account_name = CASE WHEN chart_of_accounts.is_customized THEN chart_of_accounts.account_name ELSE $1 END,
				    name_ar = CASE WHEN chart_of_accounts.is_customized THEN chart_of_accounts.name_ar ELSE NULLIF($2,'') END,
				    labels = CASE WHEN chart_of_accounts.is_customized THEN chart_of_accounts.labels ELSE $3::jsonb END,
				    parent_account_id = COALESCE($4, chart_of_accounts.parent_account_id),
				    system_role_key = CASE WHEN chart_of_accounts.is_customized THEN chart_of_accounts.system_role_key ELSE NULLIF($5,'') END,
				    catalog_origin = $6,
				    content_hash = $7,
				    metadata = COALESCE(chart_of_accounts.metadata, '{}'::jsonb) || $8::jsonb,
				    is_active = true,
				    updated_at = NOW()
				WHERE id = $9`,
				acc.Name, nameAR, labelsJSON, parentArg, acc.SystemRoleKey, origin, accHash, metaJSON, id)
			return id, err
		}
		err := tx.QueryRow(ctx, `
			INSERT INTO chart_of_accounts (
				organization_id, account_code, account_name, name_ar, labels, account_type, parent_account_id,
				system_role_key, catalog_origin, content_hash, is_customized, metadata, is_active
			)
			VALUES ($1,$2,$3,NULLIF($4,''),$5::jsonb,$6,$7,NULLIF($8,''),$9,$10,false,$11::jsonb,true)
			RETURNING id`,
			orgID, acc.Code, acc.Name, nameAR, labelsJSON, acc.Type, parentArg,
			acc.SystemRoleKey, origin, accHash, metaJSON,
		).Scan(&id)
		return id, err
	}
	// Pass 1: locale top-level accounts
	for _, acc := range locale.ChartOfAccounts {
		if strings.TrimSpace(acc.ParentCode) != "" {
			continue
		}
		id, err := upsertCOA(acc, localeOrigin+acc.Key, nil)
		if err != nil {
			return "", fmt.Errorf("seed coa %s: %w", acc.Code, err)
		}
		coaIDByCode[acc.Code] = id
		if acc.SystemRoleKey != "" {
			coaIDByRole[acc.SystemRoleKey] = id
		}
	}
	// Pass 2: locale child accounts
	for _, acc := range locale.ChartOfAccounts {
		if strings.TrimSpace(acc.ParentCode) == "" {
			continue
		}
		var parentArg any = nil
		if pid, ok := coaIDByCode[acc.ParentCode]; ok {
			parentArg = pid
		}
		id, err := upsertCOA(acc, localeOrigin+acc.Key, parentArg)
		if err != nil {
			return "", fmt.Errorf("seed coa child %s: %w", acc.Code, err)
		}
		coaIDByCode[acc.Code] = id
		if acc.SystemRoleKey != "" {
			coaIDByRole[acc.SystemRoleKey] = id
		}
	}
	// Pass 3: vertical additive CoA overlays (attached by parent system_role_key)
	if vp, ok := tenantcatalog.VerticalProfileByCode(lt.TemplateCode); ok {
		for _, acc := range vp.CoAOverlay {
			var parentArg any = nil
			if acc.ParentSystemRoleKey != "" {
				if pid, ok := coaIDByRole[acc.ParentSystemRoleKey]; ok {
					parentArg = pid
				}
			}
			if acc.ParentCode != "" && parentArg == nil {
				if pid, ok := coaIDByCode[acc.ParentCode]; ok {
					parentArg = pid
				}
			}
			id, err := upsertCOA(acc, fmt.Sprintf("vertical:%s:%s", vp.Code, acc.Key), parentArg)
			if err != nil {
				return "", fmt.Errorf("seed vertical coa %s: %w", acc.Code, err)
			}
			coaIDByCode[acc.Code] = id
			if acc.SystemRoleKey != "" {
				coaIDByRole[acc.SystemRoleKey] = id
			}
		}
	}
	// Domain templates may contain GL mappings whose account is not part of the
	// selected locale pack or vertical overlay (for example, manufacturing cost
	// accounts included in the shared domain bundle). Seed those missing accounts
	// so every published mapping has a resolvable target, while leaving locale and
	// overlay accounts authoritative when their account codes already exist.
	seedDomainAccounts := func(parented bool) error {
		for _, acc := range bundle.ChartOfAccounts {
			if (strings.TrimSpace(acc.ParentCode) != "") != parented {
				continue
			}
			if _, exists := coaIDByCode[acc.Code]; exists {
				continue
			}
			var id int32
			if err := tx.QueryRow(ctx, `SELECT id FROM chart_of_accounts WHERE organization_id = $1 AND account_code = $2 LIMIT 1`, orgID, acc.Code).Scan(&id); err == nil && id > 0 {
				coaIDByCode[acc.Code] = id
				continue
			}
			var parentArg any
			if acc.ParentCode != "" {
				if parentID, ok := coaIDByCode[acc.ParentCode]; ok {
					parentArg = parentID
				}
			}
			labelsJSON, _ := json.Marshal(map[string]string{"en": acc.Name})
			metaJSON, _ := json.Marshal(map[string]any{"catalog_origin": originPrefix + acc.Key})
			err := tx.QueryRow(ctx, `
				INSERT INTO chart_of_accounts (
					organization_id, account_code, account_name, labels, account_type, parent_account_id,
					system_role_key, catalog_origin, content_hash, is_customized, metadata, is_active
				)
				VALUES ($1,$2,$3,$4::jsonb,$5,$6,NULL,$7,$8,false,$9::jsonb,true)
				RETURNING id`,
				orgID, acc.Code, acc.Name, labelsJSON, acc.Type, parentArg,
				originPrefix+acc.Key, tenantcatalog.ContentHash(acc), metaJSON,
			).Scan(&id)
			if err != nil {
				return fmt.Errorf("seed domain coa %s: %w", acc.Code, err)
			}
			coaIDByCode[acc.Code] = id
		}
		return nil
	}
	if err := seedDomainAccounts(false); err != nil {
		return "", err
	}
	if err := seedDomainAccounts(true); err != nil {
		return "", err
	}
	// Ensure role map also reflects any pre-existing rows (idempotent reruns / backfill safety)
	for roleKey, code := range map[string]string{
		"cash": "1010", "bank_clearing": "1020", "accounts_receivable": "1100", "inventory": "1200",
		"accounts_payable": "2010", "tax_payable": "2100", "equity": "3000", "sales_revenue": "4000", "cogs": "5000",
	} {
		if _, ok := coaIDByRole[roleKey]; ok {
			continue
		}
		if id, ok := coaIDByCode[code]; ok {
			coaIDByRole[roleKey] = id
		}
	}

	// Wire tax categories and payment methods to GL accounts via system_role_key (no hardcoded codes).
	for _, tc := range locale.TaxCategories {
		if tc.GLRoleKey == "" {
			continue
		}
		glID, ok := coaIDByRole[tc.GLRoleKey]
		if !ok {
			continue
		}
		_, _ = tx.Exec(ctx, `UPDATE tax_categories SET gl_account_id = COALESCE(gl_account_id, $1), gl_role_key = COALESCE(NULLIF(gl_role_key,''), $2) WHERE code = $3 AND (is_customized = false OR gl_account_id IS NULL)`, glID, tc.GLRoleKey, tc.Code)
		for _, comp := range tc.Components {
			if comp.GLRoleKey == "" {
				continue
			}
			cglID, ok := coaIDByRole[comp.GLRoleKey]
			if !ok {
				continue
			}
			_, _ = tx.Exec(ctx, `
				UPDATE tax_category_components tcc
				SET gl_account_id = COALESCE(tcc.gl_account_id, $1),
				    gl_role_key = COALESCE(NULLIF(tcc.gl_role_key,''), $2),
				    updated_at = NOW()
				FROM tax_categories tc
				WHERE tcc.tax_category_id = tc.id AND tc.code = $3 AND tcc.code = $4
				  AND tcc.gl_account_id IS NULL`,
				cglID, comp.GLRoleKey, tc.Code, comp.Code)
		}
	}
	for _, pm := range locale.PaymentMethods {
		glID, ok := coaIDByRole[pm.ClearingGLRoleKey]
		if !ok {
			continue
		}
		_, _ = tx.Exec(ctx, `UPDATE tenant_payment_methods SET clearing_account_id = COALESCE(clearing_account_id, $1), clearing_role_key = COALESCE(NULLIF(clearing_role_key,''), $2), updated_at = NOW() WHERE organization_id = $3 AND code = $4 AND (is_customized = false OR clearing_account_id IS NULL)`, glID, pm.ClearingGLRoleKey, orgID, pm.Code)
	}

	// Default org-level GL Account Mappings (idempotent check) — resolved by role key, fallback to bundle code.
	roleForMapping := map[string]string{
		"cash": "cash", "card_clearing": "bank_clearing", "ar": "accounts_receivable", "inventory": "inventory",
		"ap": "accounts_payable", "vat_payable": "tax_payable", "sales_revenue": "sales_revenue", "cogs": "cogs",
	}
	for _, m := range bundle.GLMappings {
		accID, ok := int32(0), false
		if rk := roleForMapping[m.MappingType]; rk != "" {
			accID, ok = coaIDByRole[rk]
		}
		if !ok {
			accID, ok = coaIDByCode[m.AccountCode]
		}
		if !ok {
			return "", fmt.Errorf("gl mapping %s could not resolve role/account", m.MappingType)
		}
		var existing int
		_ = tx.QueryRow(ctx, `
			SELECT COUNT(*) FROM gl_account_mappings
			WHERE organization_id = $1 AND mapping_type = $2 AND store_id IS NULL`,
			orgID, m.MappingType,
		).Scan(&existing)
		if existing == 0 {
			_, err := tx.Exec(ctx, `
				INSERT INTO gl_account_mappings (organization_id, mapping_type, store_id, gl_account_id)
				VALUES ($1,$2,NULL,$3)`,
				orgID, m.MappingType, accID,
			)
			if err != nil {
				return "", fmt.Errorf("seed gl_mapping %s: %w", m.MappingType, err)
			}
		}
	}

	// 14. Default Cost Centers & Balanced Opening Balance Journal Entry (idempotent)
	upsertCC := func(code, name, dim string) (int32, error) {
		var ccID int32
		_ = tx.QueryRow(ctx, `SELECT id FROM cost_centers WHERE organization_id = $1 AND code = $2 LIMIT 1`, orgID, code).Scan(&ccID)
		if ccID > 0 {
			return ccID, nil
		}
		err := tx.QueryRow(ctx, `
			INSERT INTO cost_centers (organization_id, code, name, dimension, is_active)
			VALUES ($1,$2,$3,$4,true)
			RETURNING id`,
			orgID, code, name, dim,
		).Scan(&ccID)
		return ccID, err
	}
	mainCCID, err := upsertCC("MAIN", "Main Branch", "store")
	if err != nil {
		return "", fmt.Errorf("seed cost_center MAIN: %w", err)
	}
	hqCCID, err := upsertCC("HQ", "Headquarters", "department")
	if err != nil {
		return "", fmt.Errorf("seed cost_center HQ: %w", err)
	}

	cashAccID := coaIDByRole["cash"]
	equityAccID := coaIDByRole["equity"]
	var openingJECount int
	_ = tx.QueryRow(ctx, `SELECT COUNT(*) FROM journal_entries WHERE organization_id = $1 AND reference_type = 'opening'`, orgID).Scan(&openingJECount)
	if openingJECount == 0 && cashAccID > 0 && equityAccID > 0 {
		var jeID int64
		if err := tx.QueryRow(ctx, `
			INSERT INTO journal_entries (organization_id, entry_number, posting_date, reference_type, reference_id, memo)
			VALUES ($1, 'JE-OPENING-0001', CURRENT_DATE, 'opening', 'seed-v1', 'Initial cash drawer & owner equity opening balance')
			RETURNING id`,
			orgID,
		).Scan(&jeID); err != nil {
			return "", fmt.Errorf("seed opening journal header: %w", err)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO journal_lines (journal_id, account_id, cost_center_id, debit, credit, memo)
			VALUES
				($1, $2, $3, 10000.00, 0.00, 'Opening cash float'),
				($1, $4, $5, 0.00, 10000.00, 'Owner initial equity')`,
			jeID, cashAccID, mainCCID, equityAccID, hqCCID,
		); err != nil {
			return "", fmt.Errorf("seed opening journal lines: %w", err)
		}
	}

	sapAgentKey := ""
	if req.EnableSAP {
		// Default Sync Scope Control Matrix (M8) - idempotent, preserves customized rows.
		syncScopes := []struct {
			Domain, Direction, Mode, Quarantine string
			Enabled, AutoPost, Approval         bool
		}{
			{"items", "sap_to_nembus", "staging", "quarantine_on_error", true, false, false},
			{"business_partners", "sap_to_nembus", "staging", "quarantine_on_error", true, false, false},
			{"price_lists", "sap_to_nembus", "staging", "quarantine_on_error", true, false, true},
			{"warehouses", "sap_to_nembus", "staging", "quarantine_on_error", true, false, false},
			{"chart_of_accounts", "sap_to_nembus", "staging", "quarantine_on_error", true, false, true},
			{"sales_orders", "bidirectional", "staging", "quarantine_on_error", true, false, true},
			{"invoices", "bidirectional", "staging", "quarantine_on_error", true, false, true},
			{"credit_notes", "bidirectional", "staging", "quarantine_on_error", true, false, true},
			{"incoming_payments", "bidirectional", "staging", "quarantine_on_error", true, false, true},
			{"outgoing_payments", "bidirectional", "staging", "quarantine_on_error", true, false, true},
			{"goods_receipts", "sap_to_nembus", "staging", "quarantine_on_error", true, false, true},
			{"stock_transfers", "bidirectional", "staging", "quarantine_on_error", true, false, false},
		}
		for _, sc := range syncScopes {
			meta, _ := json.Marshal(map[string]any{"catalog_origin": "sap:default:v1", "domain": sc.Domain})
			hash := tenantcatalog.ContentHash(sc)
			_, err := tx.Exec(ctx, `
				INSERT INTO sap_sync_scope_matrix (
					organization_id, entity_domain, direction, mode, quarantine_policy,
					is_enabled, auto_post, approval_required, metadata, catalog_origin, content_hash, is_customized
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,false)
				ON CONFLICT (organization_id, entity_domain) DO UPDATE SET
					direction = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.direction ELSE EXCLUDED.direction END,
					mode = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.mode ELSE EXCLUDED.mode END,
					quarantine_policy = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.quarantine_policy ELSE EXCLUDED.quarantine_policy END,
					is_enabled = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.is_enabled ELSE EXCLUDED.is_enabled END,
					auto_post = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.auto_post ELSE EXCLUDED.auto_post END,
					approval_required = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.approval_required ELSE EXCLUDED.approval_required END,
					catalog_origin = EXCLUDED.catalog_origin,
					content_hash = EXCLUDED.content_hash,
					updated_at = CURRENT_TIMESTAMP`,
				orgID, sc.Domain, sc.Direction, sc.Mode, sc.Quarantine, sc.Enabled, sc.AutoPost, sc.Approval, meta, "sap:default:v1", hash)
			if err != nil {
				return "", fmt.Errorf("seed sap_sync_scope %s: %w", sc.Domain, err)
			}
		}

		// Initial agent pairing credential (hash stored; raw key returned once).
		var existingAgent int
		_ = tx.QueryRow(ctx, `SELECT COUNT(*) FROM sap_agent_pairings WHERE organization_id=$1`, orgID).Scan(&existingAgent)
		if existingAgent == 0 {
			buf := make([]byte, 24)
			if _, err := rand.Read(buf); err != nil {
				return "", fmt.Errorf("generate sap agent key: %w", err)
			}
			sapAgentKey = "sap_" + hex.EncodeToString(buf)
			sum := sha256.Sum256([]byte(sapAgentKey))
			hash := hex.EncodeToString(sum[:])
			hint := sapAgentKey
			if len(hint) > 8 {
				hint = hint[len(hint)-8:]
			}
			_, err := tx.Exec(ctx, `
				INSERT INTO sap_agent_pairings (organization_id, agent_id, agent_name, api_key_hash, api_key_hint, status, metadata)
				VALUES ($1,$2,$3,$4,$5,'active',$6::jsonb)
				ON CONFLICT (organization_id, agent_id) DO NOTHING`,
				orgID, "default-agent", "Default SAP Agent", hash, hint,
				`{"seeded_by":"tenantprovision","version":1}`)
			if err != nil {
				return "", fmt.Errorf("seed sap agent pairing: %w", err)
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return "", err
	}
	return sapAgentKey, nil
}
