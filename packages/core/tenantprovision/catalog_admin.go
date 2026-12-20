package tenantprovision

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ProfileTemplateDetail is the master control panel view of a published
// tenant template (GET/PUT /api/onboarding/catalog/profiles/:code).
type ProfileTemplateDetail struct {
	Code                tenantcatalog.ProfileCode  `json:"code"`
	Label               string                     `json:"label"`
	Description         string                     `json:"description"`
	ModuleCodes         []string                   `json:"module_codes"`
	StoreTypes          []string                   `json:"store_types"`
	DefaultIntegrations map[string]bool            `json:"default_integrations"`
	DomainDefaults      tenantcatalog.DomainBundle `json:"domain_defaults"`
	ReleaseVersion      int32                      `json:"release_version"`
	ContentHash         string                     `json:"content_hash"`
}

// CatalogProfilePatch is the editable subset of a published profile template.
// Only presentation/default metadata is mutable; module codes stay governed by
// the published release snapshot.
type CatalogProfilePatch struct {
	Label               *string          `json:"label,omitempty"`
	Description         *string          `json:"description,omitempty"`
	StoreTypes          *[]string        `json:"store_types,omitempty"`
	DefaultIntegrations *map[string]bool `json:"default_integrations,omitempty"`
}

// RolloutReport summarizes an additive-only catalog rollout to a tenant.
type RolloutReport struct {
	Slug                        string `json:"slug"`
	Profile                     string `json:"profile"`
	PreviousVersion             int32  `json:"previous_version"`
	AppliedVersion              int32  `json:"applied_version"`
	ContentHash                 string `json:"content_hash"`
	UpToDate                    bool   `json:"up_to_date"`
	AdditiveOnly                bool   `json:"additive_only"`
	ModulesSynced               int    `json:"modules_synced"`
	PermissionsSynced           int    `json:"permissions_synced"`
	CustomizedPoliciesPreserved int    `json:"customized_policies_preserved"`
	AppliedBy                   string `json:"applied_by"`
}

var storeTypeRegex = regexp.MustCompile(`^[a-z][a-z0-9_]{1,31}$`)

func normalizeProfileCode(code string) tenantcatalog.ProfileCode {
	return tenantcatalog.ProfileCode(strings.ToLower(strings.TrimSpace(code)))
}

func isKnownProfileCode(code tenantcatalog.ProfileCode) bool {
	for _, c := range tenantcatalog.OrderedProfileCodes() {
		if c == code {
			return true
		}
	}
	return false
}

func normalizeStoreTypes(raw []string) ([]string, error) {
	if len(raw) == 0 {
		return nil, fmt.Errorf("%w: store_types must contain at least one store type", ErrValidation)
	}
	if len(raw) > 8 {
		return nil, fmt.Errorf("%w: store_types supports at most 8 entries", ErrValidation)
	}
	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, len(raw))
	for _, st := range raw {
		v := strings.ToLower(strings.TrimSpace(st))
		if !storeTypeRegex.MatchString(v) {
			return nil, fmt.Errorf("%w: invalid store type %q", ErrValidation, st)
		}
		if _, dup := seen[v]; dup {
			continue
		}
		seen[v] = struct{}{}
		out = append(out, v)
	}
	return out, nil
}

func normalizeDefaultIntegrations(raw map[string]bool) (map[string]bool, error) {
	out := make(map[string]bool, 2)
	for k, v := range raw {
		key := strings.ToLower(strings.TrimSpace(k))
		switch key {
		case "sap", "zatca":
			out[key] = v
		default:
			return nil, fmt.Errorf("%w: unsupported integration key %q", ErrValidation, k)
		}
	}
	return out, nil
}

func catalogTemplateHash(d *ProfileTemplateDetail) string {
	return tenantcatalog.ContentHash(struct {
		Label               string                     `json:"label"`
		Description         string                     `json:"description"`
		ModuleCodes         []string                   `json:"module_codes"`
		StoreTypes          []string                   `json:"store_types"`
		DefaultIntegrations map[string]bool            `json:"default_integrations"`
		DomainDefaults      tenantcatalog.DomainBundle `json:"domain_defaults"`
	}{
		Label:               d.Label,
		Description:         d.Description,
		ModuleCodes:         d.ModuleCodes,
		StoreTypes:          d.StoreTypes,
		DefaultIntegrations: d.DefaultIntegrations,
		DomainDefaults:      d.DomainDefaults,
	})
}

func applyCatalogProfilePatch(detail *ProfileTemplateDetail, patch CatalogProfilePatch) error {
	if patch.Label == nil && patch.Description == nil && patch.StoreTypes == nil && patch.DefaultIntegrations == nil {
		return fmt.Errorf("%w: at least one of label, description, store_types, default_integrations is required", ErrValidation)
	}
	if patch.Label != nil {
		lbl := strings.TrimSpace(*patch.Label)
		if lbl == "" || len([]rune(lbl)) > 120 {
			return fmt.Errorf("%w: label must be 1-120 characters", ErrValidation)
		}
		detail.Label = lbl
	}
	if patch.Description != nil {
		desc := strings.TrimSpace(*patch.Description)
		if len([]rune(desc)) > 1000 {
			return fmt.Errorf("%w: description must be at most 1000 characters", ErrValidation)
		}
		detail.Description = desc
	}
	if patch.StoreTypes != nil {
		sts, err := normalizeStoreTypes(*patch.StoreTypes)
		if err != nil {
			return err
		}
		detail.StoreTypes = sts
	}
	if patch.DefaultIntegrations != nil {
		ints, err := normalizeDefaultIntegrations(*patch.DefaultIntegrations)
		if err != nil {
			return err
		}
		detail.DefaultIntegrations = ints
	}
	detail.ContentHash = catalogTemplateHash(detail)
	return nil
}

// ListCatalogReleases returns all published/archived master catalog releases, newest first.
func (s *Service) ListCatalogReleases(ctx context.Context) ([]ReleaseInfo, error) {
	if s.MasterPool == nil {
		return nil, fmt.Errorf("%w: master pool is required", ErrValidation)
	}
	rows, err := s.MasterPool.Query(ctx, `
		SELECT r.id, r.version, r.content_hash, r.status, r.published_by, r.published_at,
		       (SELECT COUNT(*) FROM tenant_templates t WHERE t.release_id = r.id AND t.is_active = true)
		FROM catalog_releases r
		ORDER BY r.version DESC`)
	if err != nil {
		return nil, fmt.Errorf("list catalog releases: %w", err)
	}
	defer rows.Close()

	out := make([]ReleaseInfo, 0)
	for rows.Next() {
		var item ReleaseInfo
		if err := rows.Scan(&item.ID, &item.Version, &item.ContentHash, &item.Status, &item.PublishedBy, &item.PublishedAt, &item.TemplatesCount); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Service) loadPublishedTemplateDetail(ctx context.Context, code tenantcatalog.ProfileCode) (*ProfileTemplateDetail, int32, error) {
	if s.MasterPool == nil {
		return nil, 0, fmt.Errorf("%w: master pool is required", ErrValidation)
	}
	detail := &ProfileTemplateDetail{Code: code}
	var releaseID int32
	var modRaw, stRaw, intRaw, domRaw []byte
	err := s.MasterPool.QueryRow(ctx, `
		SELECT t.release_id, t.label, t.description, t.module_codes, t.store_types,
		       t.default_integrations, t.domain_defaults, r.version, t.content_hash
		FROM tenant_templates t
		JOIN catalog_releases r ON r.id = t.release_id
		WHERE r.id = (
			SELECT id FROM catalog_releases WHERE status = 'published' ORDER BY version DESC LIMIT 1
		)
		AND t.code = $1 AND t.is_active = true`, string(code),
	).Scan(&releaseID, &detail.Label, &detail.Description, &modRaw, &stRaw, &intRaw, &domRaw, &detail.ReleaseVersion, &detail.ContentHash)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, 0, fmt.Errorf("%w: published profile template %q not found (publish a catalog release first)", ErrNotFound, code)
		}
		return nil, 0, fmt.Errorf("load published profile template %q: %w", code, err)
	}
	_ = json.Unmarshal(modRaw, &detail.ModuleCodes)
	_ = json.Unmarshal(stRaw, &detail.StoreTypes)
	_ = json.Unmarshal(intRaw, &detail.DefaultIntegrations)
	if err := json.Unmarshal(domRaw, &detail.DomainDefaults); err != nil {
		return nil, 0, fmt.Errorf("unmarshal profile %q domain_defaults: %w", code, err)
	}
	return detail, releaseID, nil
}

// GetCatalogProfile returns one published profile template from the latest master release.
func (s *Service) GetCatalogProfile(ctx context.Context, code tenantcatalog.ProfileCode) (*ProfileTemplateDetail, error) {
	code = normalizeProfileCode(string(code))
	if !isKnownProfileCode(code) {
		return nil, fmt.Errorf("%w: catalog profile %q", ErrNotFound, code)
	}
	detail, _, err := s.loadPublishedTemplateDetail(ctx, code)
	if err != nil {
		return nil, err
	}
	return detail, nil
}

// UpdateCatalogProfile persists editable metadata for one profile template in the
// latest published master release (master-admin only; validated patch).
func (s *Service) UpdateCatalogProfile(ctx context.Context, code tenantcatalog.ProfileCode, patch CatalogProfilePatch, actor string) (*ProfileTemplateDetail, error) {
	code = normalizeProfileCode(string(code))
	if !isKnownProfileCode(code) {
		return nil, fmt.Errorf("%w: catalog profile %q", ErrNotFound, code)
	}
	detail, releaseID, err := s.loadPublishedTemplateDetail(ctx, code)
	if err != nil {
		return nil, err
	}
	if err := applyCatalogProfilePatch(detail, patch); err != nil {
		return nil, err
	}
	stJSON, _ := json.Marshal(detail.StoreTypes)
	intJSON, _ := json.Marshal(detail.DefaultIntegrations)
	tag, err := s.MasterPool.Exec(ctx, `
		UPDATE tenant_templates
		SET label = $1, description = $2, store_types = $3::jsonb,
		    default_integrations = $4::jsonb, content_hash = $5
		WHERE release_id = $6 AND code = $7 AND is_active = true`,
		detail.Label, detail.Description, stJSON, intJSON, detail.ContentHash, releaseID, string(code))
	if err != nil {
		return nil, fmt.Errorf("update catalog profile %q: %w", code, err)
	}
	if tag.RowsAffected() == 0 {
		return nil, fmt.Errorf("%w: catalog profile %q", ErrNotFound, code)
	}
	return detail, nil
}

// ApplyCatalogRollout applies an additive-only catalog sync (modules, menus,
// submenus, permissions) from the latest published master release to a tenant.
// Reserved slugs (including nastecsol and master) are strictly blocked; existing
// customized org_policies and tenant role grants are never deleted or rewritten.
func (s *Service) ApplyCatalogRollout(ctx context.Context, slug, actor string) (*RolloutReport, error) {
	slug = strings.ToLower(strings.TrimSpace(slug))
	if err := ValidateSlug(slug); err != nil {
		return nil, err
	}
	if slug == "nastecsol" || slug == "master" {
		return nil, fmt.Errorf("%w: %q cannot be rolled out", ErrReservedSlug, slug)
	}
	if s.MasterPool == nil {
		return nil, fmt.Errorf("%w: master pool is required", ErrValidation)
	}

	var connStr string
	var settingsRaw []byte
	err := s.MasterPool.QueryRow(ctx, `SELECT db_conn_str, settings FROM tenants WHERE slug = $1`, slug).Scan(&connStr, &settingsRaw)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("%w: tenant %q", ErrNotFound, slug)
		}
		return nil, fmt.Errorf("load tenant %q: %w", slug, err)
	}
	settings := map[string]any{}
	_ = json.Unmarshal(settingsRaw, &settings)

	profileCode := ""
	if t, ok := settings["template"].(string); ok && strings.TrimSpace(t) != "" {
		profileCode = strings.ToLower(strings.TrimSpace(t))
	} else if p, ok := settings["profile"].(string); ok && strings.TrimSpace(p) != "" {
		profileCode = strings.ToLower(strings.TrimSpace(p))
	}
	if profileCode == "" {
		return nil, fmt.Errorf("%w: tenant %q has no catalog profile in settings", ErrValidation, slug)
	}
	code := tenantcatalog.ProfileCode(profileCode)
	if !isKnownProfileCode(code) {
		return nil, fmt.Errorf("%w: profile %q", ErrNotFound, profileCode)
	}

	var relVersion int32
	var relHash string
	var payloadRaw []byte
	err = s.MasterPool.QueryRow(ctx, `
		SELECT version, content_hash, payload FROM catalog_releases
		WHERE status = 'published' ORDER BY version DESC LIMIT 1`).Scan(&relVersion, &relHash, &payloadRaw)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("%w: no published catalog release", ErrNotFound)
		}
		return nil, fmt.Errorf("load latest catalog release: %w", err)
	}
	var snap tenantcatalog.ReleaseSnapshot
	if err := json.Unmarshal(payloadRaw, &snap); err != nil {
		return nil, fmt.Errorf("unmarshal catalog release payload: %w", err)
	}
	prof, ok := snap.Profiles[code]
	if !ok {
		prof, ok = tenantcatalog.Profiles[code]
		if !ok {
			return nil, fmt.Errorf("%w: profile %q not in published release", ErrNotFound, profileCode)
		}
	}

	enableZATCA := false
	if integ, ok := settings["integrations"].(map[string]any); ok {
		if z, ok := integ["zatca"].(bool); ok {
			enableZATCA = z
		}
	}

	lt := &LoadedTemplate{
		Snapshot:       snap,
		TemplateCode:   code,
		ReleaseVersion: relVersion,
		ReleaseHash:    relHash,
		ModuleCodes:    prof.ModuleCodes,
	}
	profileMods := SliceModulesFromRelease(lt, enableZATCA)
	allowed := make(map[string]struct{}, len(profileMods))
	for _, m := range profileMods {
		allowed[m.Code] = struct{}{}
	}
	mods := make([]tenantcatalog.GoldenModule, 0, len(profileMods))
	for _, m := range snap.Modules {
		if m.MasterOnly {
			continue
		}
		if _, ok := allowed[m.Code]; ok {
			mods = append(mods, m)
		}
	}
	perms := make([]tenantcatalog.PermissionTemplate, 0, len(snap.Permissions))
	for _, p := range snap.Permissions {
		if !p.MasterOnly {
			perms = append(perms, p)
		}
	}

	tPool, err := pgxpool.New(ctx, connStr)
	if err != nil {
		return nil, fmt.Errorf("connect tenant db: %s", SanitizeError(err))
	}
	defer tPool.Close()

	var prevVer int32
	if v, ok := settings["catalog_version"].(float64); ok {
		prevVer = int32(v)
	}
	prevHash, _ := settings["catalog_hash"].(string)
	upToDate := prevVer == relVersion && prevHash == relHash

	var customized int
	_ = tPool.QueryRow(ctx, `SELECT COUNT(*) FROM org_policies WHERE is_customized = true`).Scan(&customized)

	// Additive-only upsert sync: modules/menus/submenus/permissions only.
	if err := s.applyCatalogFromRelease(ctx, tPool, mods, perms, nil, false, relVersion); err != nil {
		return nil, fmt.Errorf("apply additive catalog rollout: %w", err)
	}

	if _, err := tPool.Exec(ctx, `
		UPDATE organizations
		SET metadata = jsonb_set(
			jsonb_set(COALESCE(metadata, '{}'::jsonb), '{catalog_version}', to_jsonb($1::int)),
			'{catalog_hash}', to_jsonb($2::text))
		WHERE id = (SELECT id FROM organizations ORDER BY id ASC LIMIT 1)`, relVersion, relHash); err != nil {
		return nil, fmt.Errorf("stamp tenant organization catalog version: %w", err)
	}

	if _, err := s.MasterPool.Exec(ctx, `
		UPDATE tenants
		SET settings = jsonb_set(
			jsonb_set(COALESCE(settings, '{}'::jsonb), '{catalog_version}', to_jsonb($2::int)),
			'{catalog_hash}', to_jsonb($3::text)),
			updated_at = NOW()
		WHERE slug = $1`, slug, relVersion, relHash); err != nil {
		return nil, fmt.Errorf("stamp tenant settings catalog version: %w", err)
	}

	if actor == "" {
		actor = "system"
	}
	return &RolloutReport{
		Slug:                        slug,
		Profile:                     string(code),
		PreviousVersion:             prevVer,
		AppliedVersion:              relVersion,
		ContentHash:                 relHash,
		UpToDate:                    upToDate,
		AdditiveOnly:                true,
		ModulesSynced:               len(mods),
		PermissionsSynced:           len(perms),
		CustomizedPoliciesPreserved: customized,
		AppliedBy:                   actor,
	}, nil
}
