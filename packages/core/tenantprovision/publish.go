package tenantprovision

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"time"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/jackc/pgx/v5"
)

// ReleaseInfo summarizes a published master catalog release.
type ReleaseInfo struct {
	ID               int32     `json:"id"`
	Version          int32     `json:"version"`
	ContentHash      string    `json:"content_hash"`
	Status           string    `json:"status"`
	PublishedBy      string    `json:"published_by"`
	PublishedAt      time.Time `json:"published_at"`
	AlreadyPublished bool      `json:"already_published"`
	TemplatesCount   int       `json:"templates_count"`
}

// TemplateSummary is returned by GET /api/onboarding/profiles from the master DB.
type TemplateSummary struct {
	Code                tenantcatalog.ProfileCode `json:"code"`
	Label               string                    `json:"label"`
	Description         string                    `json:"description"`
	ModuleCodes         []string                  `json:"module_codes"`
	StoreTypes          []string                  `json:"store_types"`
	DefaultIntegrations map[string]bool           `json:"default_integrations"`
	ReleaseVersion      int32                     `json:"release_version"`
	ContentHash         string                    `json:"content_hash"`
	// UI envelope summary so the Master Catalog Studio cards can render the
	// profile palette and localization badge without opening each profile.
	ThemePreset        string            `json:"theme_preset,omitempty"`
	ThemeTokens        map[string]string `json:"theme_tokens,omitempty"`
	PrimaryLanguage    string            `json:"primary_language,omitempty"`
	SupportedLanguages []string          `json:"supported_languages,omitempty"`
	TextDirection      string            `json:"text_direction,omitempty"`
	DefaultLocale      string            `json:"default_locale,omitempty"`
	DefaultCurrency    string            `json:"default_currency,omitempty"`
}

// LoadedTemplate holds the published release snapshot and template row read from master DB.
type LoadedTemplate struct {
	ReleaseID       int32
	ReleaseVersion  int32
	ReleaseHash     string
	Snapshot        tenantcatalog.ReleaseSnapshot
	TemplateCode    tenantcatalog.ProfileCode
	ModuleCodes     []string
	StoreTypes      []string
	Integrations    map[string]bool
	DomainDefaults  tenantcatalog.DomainBundle
	UICustomization tenantcatalog.ProfileUICustomization
	TemplateHash    string
}

// PublishRelease publishes the Go tenantcatalog snapshot into master DB tables
// (catalog_releases, tenant_templates, policy_definitions, policy_rule_defaults)
// and seeds master navigation (including master-admin-only onboarding.provision).
// Re-running with the same content hash is an idempotent no-op.
func (s *Service) PublishRelease(ctx context.Context, publishedBy string) (*ReleaseInfo, error) {
	if s.MasterPool == nil {
		return nil, fmt.Errorf("%w: master pool is required", ErrValidation)
	}
	if publishedBy == "" {
		publishedBy = "system"
	}

	snap := tenantcatalog.BuildReleaseSnapshot()
	hash := tenantcatalog.ContentHash(snap)
	payloadBytes, err := json.Marshal(snap)
	if err != nil {
		return nil, fmt.Errorf("marshal release snapshot: %w", err)
	}

	tx, err := s.MasterPool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var existingID, existingVer int32
	var existingHash, existingStatus, existingBy string
	var existingAt time.Time
	err = tx.QueryRow(ctx, `
		SELECT id, version, content_hash, status, published_by, published_at
		FROM catalog_releases
		WHERE status = 'published'
		ORDER BY version DESC
		LIMIT 1`).Scan(&existingID, &existingVer, &existingHash, &existingStatus, &existingBy, &existingAt)
	if err == nil && existingHash == hash {
		var tplCount int
		_ = tx.QueryRow(ctx, `SELECT COUNT(*) FROM tenant_templates WHERE release_id = $1 AND is_active = true`, existingID).Scan(&tplCount)
		if tplCount >= len(tenantcatalog.OrderedProfileCodes()) {
			if err := tx.Commit(ctx); err != nil {
				return nil, err
			}
			return &ReleaseInfo{
				ID:               existingID,
				Version:          existingVer,
				ContentHash:      existingHash,
				Status:           existingStatus,
				PublishedBy:      existingBy,
				PublishedAt:      existingAt,
				AlreadyPublished: true,
				TemplatesCount:   tplCount,
			}, nil
		}
	} else if err != nil && err != pgx.ErrNoRows {
		return nil, fmt.Errorf("query latest catalog_releases: %w", err)
	}

	var nextVer int32 = 1
	if err == nil {
		nextVer = existingVer + 1
	}

	var relID int32
	var pubAt time.Time
	err = tx.QueryRow(ctx, `
		INSERT INTO catalog_releases (version, content_hash, status, payload, published_by)
		VALUES ($1, $2, 'published', $3::jsonb, $4)
		ON CONFLICT (version) DO UPDATE SET
			content_hash = EXCLUDED.content_hash,
			payload = EXCLUDED.payload,
			published_by = EXCLUDED.published_by,
			published_at = NOW()
		RETURNING id, published_at`,
		nextVer, hash, payloadBytes, publishedBy,
	).Scan(&relID, &pubAt)
	if err != nil {
		return nil, fmt.Errorf("insert catalog_releases: %w", err)
	}

	order := tenantcatalog.OrderedProfileCodes()
	for _, code := range order {
		prof, ok := snap.Profiles[code]
		if !ok {
			continue
		}
		dom := snap.Domains[code]
		modJSON, _ := json.Marshal(prof.ModuleCodes)
		stJSON, _ := json.Marshal(prof.StoreTypes)
		intJSON, _ := json.Marshal(prof.Metadata["integrations"])
		domJSON, _ := json.Marshal(dom)
		uiJSON, _ := json.Marshal(prof.Metadata["ui_customization"])
		tplHash := tenantcatalog.ContentHash(struct {
			P tenantcatalog.Profile      `json:"profile"`
			D tenantcatalog.DomainBundle `json:"domains"`
		}{prof, dom})

		_, err = tx.Exec(ctx, `
			INSERT INTO tenant_templates (
				release_id, code, label, description, module_codes, store_types,
				default_integrations, domain_defaults, ui_customization, content_hash, is_active
			)
			VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9::jsonb,$10,true)
			ON CONFLICT (release_id, code) DO UPDATE SET
				label = EXCLUDED.label,
				description = EXCLUDED.description,
				module_codes = EXCLUDED.module_codes,
				store_types = EXCLUDED.store_types,
				default_integrations = EXCLUDED.default_integrations,
				domain_defaults = EXCLUDED.domain_defaults,
				ui_customization = EXCLUDED.ui_customization,
				content_hash = EXCLUDED.content_hash,
				is_active = true`,
			relID, string(code), prof.Label, prof.Description,
			modJSON, stJSON, intJSON, domJSON, uiJSON, tplHash,
		)
		if err != nil {
			return nil, fmt.Errorf("upsert tenant_template %s: %w", code, err)
		}

		// Populate master policy_definitions & policy_rule_defaults for this template.
		originPrefix := fmt.Sprintf("release:%d:", nextVer)
		for _, pd := range dom.PolicyDefinitions {
			defVal, _ := json.Marshal(pd.DefaultValue)
			_, err = tx.Exec(ctx, `
				INSERT INTO policy_definitions (key, domain, name, description, value_type, default_value, override_level, catalog_origin, content_hash, is_active)
				VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,true)
				ON CONFLICT (key) DO UPDATE SET
					name = EXCLUDED.name, description = EXCLUDED.description,
					default_value = EXCLUDED.default_value, override_level = EXCLUDED.override_level,
					catalog_origin = EXCLUDED.catalog_origin, content_hash = EXCLUDED.content_hash, updated_at = NOW()`,
				pd.Key, pd.Domain, pd.Name, pd.Description, pd.ValueType, defVal, pd.OverrideLevel,
				originPrefix+pd.Key, tenantcatalog.ContentHash(pd),
			)
			if err != nil {
				return nil, fmt.Errorf("upsert master policy_definition %s: %w", pd.Key, err)
			}
		}
		for _, pr := range dom.PolicyRules {
			condBytes, _ := json.Marshal(pr.Condition)
			_, err = tx.Exec(ctx, `
				INSERT INTO policy_rule_defaults (template_code, rule_key, domain, resource, condition, action, required_permission, target_role_code, is_enabled, catalog_origin, content_hash)
				VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11)
				ON CONFLICT (template_code, rule_key) DO UPDATE SET
					condition = EXCLUDED.condition, action = EXCLUDED.action,
					required_permission = EXCLUDED.required_permission, target_role_code = EXCLUDED.target_role_code,
					is_enabled = EXCLUDED.is_enabled, catalog_origin = EXCLUDED.catalog_origin, content_hash = EXCLUDED.content_hash`,
				string(code), pr.Key, pr.Domain, pr.Resource, condBytes, pr.Action,
				pr.RequiredPermission, pr.TargetRoleCode, pr.IsEnabled,
				originPrefix+string(code)+":"+pr.Key, tenantcatalog.ContentHash(pr),
			)
			if err != nil {
				return nil, fmt.Errorf("upsert master policy_rule_default %s/%s: %w", code, pr.Key, err)
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	// Also ensure master navigation superset + master-only onboarding.provision exist in master DB.
	if err := s.applyCatalogFromRelease(ctx, s.MasterPool, snap.Modules, snap.Permissions, nil, true, nextVer); err != nil {
		return nil, fmt.Errorf("seed master navigation: %w", err)
	}

	return &ReleaseInfo{
		ID:               relID,
		Version:          nextVer,
		ContentHash:      hash,
		Status:           "published",
		PublishedBy:      publishedBy,
		PublishedAt:      pubAt,
		AlreadyPublished: false,
		TemplatesCount:   len(order),
	}, nil
}

// ListTemplatesFromMaster returns the active tenant templates from the latest published master release.
func (s *Service) ListTemplatesFromMaster(ctx context.Context) ([]TemplateSummary, error) {
	if s.MasterPool == nil {
		return nil, fmt.Errorf("%w: master pool is required", ErrValidation)
	}
	rows, err := s.MasterPool.Query(ctx, `
		SELECT t.code, t.label, t.description, t.module_codes, t.store_types,
		       t.default_integrations, r.version, t.content_hash, t.ui_customization
		FROM tenant_templates t
		JOIN catalog_releases r ON r.id = t.release_id
		WHERE r.id = (
			SELECT id FROM catalog_releases WHERE status = 'published' ORDER BY version DESC LIMIT 1
		)
		AND t.is_active = true
		ORDER BY t.code`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []TemplateSummary
	for rows.Next() {
		var item TemplateSummary
		var modRaw, stRaw, intRaw, uiRaw []byte
		if err := rows.Scan(&item.Code, &item.Label, &item.Description, &modRaw, &stRaw, &intRaw, &item.ReleaseVersion, &item.ContentHash, &uiRaw); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(modRaw, &item.ModuleCodes)
		_ = json.Unmarshal(stRaw, &item.StoreTypes)
		_ = json.Unmarshal(intRaw, &item.DefaultIntegrations)
		var ui tenantcatalog.ProfileUICustomization
		if len(uiRaw) > 0 && json.Unmarshal(uiRaw, &ui) == nil {
			item.ThemePreset = ui.ThemePreset
			item.ThemeTokens = ui.ThemeTokens
			item.PrimaryLanguage = ui.PrimaryLanguage
			item.SupportedLanguages = ui.SupportedLanguages
			item.TextDirection = ui.TextDirection
			item.DefaultLocale = ui.DefaultLocale
			item.DefaultCurrency = ui.DefaultCurrency
		}
		out = append(out, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Present templates in the canonical v6 profile order regardless of DB collation.
	rank := make(map[tenantcatalog.ProfileCode]int, len(tenantcatalog.OrderedProfileCodes()))
	for i, code := range tenantcatalog.OrderedProfileCodes() {
		rank[code] = i
	}
	sort.SliceStable(out, func(i, j int) bool {
		ri, iOK := rank[out[i].Code]
		rj, jOK := rank[out[j].Code]
		switch {
		case iOK && jOK:
			return ri < rj
		case iOK != jOK:
			return iOK
		default:
			return out[i].Code < out[j].Code
		}
	})
	return out, nil
}

// LoadPublishedTemplate loads the latest published catalog release and the requested template from master DB.
func (s *Service) LoadPublishedTemplate(ctx context.Context, code tenantcatalog.ProfileCode) (*LoadedTemplate, error) {
	if s.MasterPool == nil {
		return nil, fmt.Errorf("%w: master pool is required", ErrValidation)
	}
	var lt LoadedTemplate
	var snapRaw, modRaw, stRaw, intRaw, domRaw, uiRaw []byte
	err := s.MasterPool.QueryRow(ctx, `
		SELECT r.id, r.version, r.content_hash, r.payload,
		       t.code, t.module_codes, t.store_types, t.default_integrations, t.domain_defaults, t.ui_customization, t.content_hash
		FROM catalog_releases r
		JOIN tenant_templates t ON t.release_id = r.id
		WHERE r.status = 'published' AND t.code = $1 AND t.is_active = true
		ORDER BY r.version DESC
		LIMIT 1`, string(code),
	).Scan(
		&lt.ReleaseID, &lt.ReleaseVersion, &lt.ReleaseHash, &snapRaw,
		&lt.TemplateCode, &modRaw, &stRaw, &intRaw, &domRaw, &uiRaw, &lt.TemplateHash,
	)
	if err != nil {
		if err == pgx.ErrNoRows {
			return nil, fmt.Errorf("%w: published template %q not found in master DB (run publish first)", ErrNotFound, code)
		}
		return nil, fmt.Errorf("load published template %q: %w", code, err)
	}
	if err := json.Unmarshal(snapRaw, &lt.Snapshot); err != nil {
		return nil, fmt.Errorf("unmarshal release snapshot: %w", err)
	}
	_ = json.Unmarshal(modRaw, &lt.ModuleCodes)
	_ = json.Unmarshal(stRaw, &lt.StoreTypes)
	_ = json.Unmarshal(intRaw, &lt.Integrations)
	if err := json.Unmarshal(domRaw, &lt.DomainDefaults); err != nil {
		return nil, fmt.Errorf("unmarshal template domain_defaults: %w", err)
	}
	if len(uiRaw) > 0 {
		_ = json.Unmarshal(uiRaw, &lt.UICustomization)
	}
	return &lt, nil
}

// SliceModulesFromRelease returns only the non-master-only modules enabled by
// the template + explicitly enabled integration packs (zatca, fbr, sap), with
// profile ExcludeMenus / ExcludeSubmenus applied so the provisioned tenant
// navigation matches the published profile. Integration packs are strictly
// opt-in: none of their modules are ever profile-implicit.
func SliceModulesFromRelease(lt *LoadedTemplate, enabledIntegrations []string) []tenantcatalog.GoldenModule {
	allowed := make(map[string]struct{}, len(lt.ModuleCodes)+3)
	for _, c := range lt.ModuleCodes {
		if tenantcatalog.IsIntegrationModule(c) {
			continue
		}
		allowed[c] = struct{}{}
	}
	for _, pack := range NormalizeIntegrationCodes(enabledIntegrations) {
		for _, c := range tenantcatalog.PackModuleCodes(pack) {
			allowed[c] = struct{}{}
		}
	}
	prof, ok := lt.Snapshot.Profiles[lt.TemplateCode]
	if !ok {
		prof = tenantcatalog.Profiles[lt.TemplateCode]
	}
	var out []tenantcatalog.GoldenModule
	for _, m := range lt.Snapshot.Modules {
		if m.MasterOnly {
			continue
		}
		if _, ok := allowed[m.Code]; !ok {
			continue
		}
		out = append(out, tenantcatalog.FilterModuleForProfile(m, prof))
	}
	return out
}
