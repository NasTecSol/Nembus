package tenantprovision

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"sort"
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
	UIConfig            StudioUIConfig             `json:"ui_config"`
	Tree                []StudioModule             `json:"tree"`
	Roles               []StudioRole               `json:"roles"`
	Permissions         []string                   `json:"permissions"`
	ReleaseVersion      int32                      `json:"release_version"`
	ContentHash         string                     `json:"content_hash"`
}

// StudioUIConfig is the editable UI envelope of one profile as exposed to the
// Master Catalog Studio. It mirrors tenantcatalog.ProfileUICustomization with
// plain string maps so the Angular studio can bind to it directly.
type StudioUIConfig struct {
	ThemePreset         string              `json:"theme_preset"`
	ThemeTokens         map[string]string   `json:"theme_tokens"`
	SidebarDensity      string              `json:"sidebar_density"`
	DefaultLandingRoute map[string]string   `json:"default_landing_route"`
	PinnedShortcuts     []string            `json:"pinned_shortcuts,omitempty"`
	LabelOverrides      map[string]string   `json:"label_overrides,omitempty"`
	FeatureFlags        map[string]bool     `json:"feature_flags,omitempty"`
	RolePermissions     map[string][]string `json:"role_permissions,omitempty"`
	EnabledSurfaces     []string            `json:"enabled_surfaces,omitempty"`
	// Localization envelope editable from the studio (mirrors
	// tenantcatalog.ProfileUICustomization).
	PrimaryLanguage    string   `json:"primary_language,omitempty"`
	SupportedLanguages []string `json:"supported_languages,omitempty"`
	TextDirection      string   `json:"text_direction,omitempty"`
	DefaultLocale      string   `json:"default_locale,omitempty"`
	DefaultCurrency    string   `json:"default_currency,omitempty"`
}

// StudioModule is one module of a profile's navigation tree with its menus and
// submenus, tagged with the surface(s) each node renders on.
type StudioModule struct {
	Code        string       `json:"code"`
	Name        string       `json:"name"`
	Surface     string       `json:"surface"`
	MasterOnly  bool         `json:"master_only,omitempty"`
	HiddenInNav bool         `json:"hidden_in_nav,omitempty"`
	Menus       []StudioMenu `json:"menus"`
}

type StudioMenu struct {
	Code        string          `json:"code"`
	Name        string          `json:"name"`
	RoutePath   string          `json:"route_path"`
	Surface     string          `json:"surface"`
	HiddenInNav bool            `json:"hidden_in_nav,omitempty"`
	Submenus    []StudioSubmenu `json:"submenus,omitempty"`
}

type StudioSubmenu struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	RoutePath   string `json:"route_path"`
	Surface     string `json:"surface"`
	HiddenInNav bool   `json:"hidden_in_nav,omitempty"`
}

// StudioRole is one seeded role with its current permission grants, used by the
// studio role/permission matrix.
type StudioRole struct {
	Code        string   `json:"code"`
	Name        string   `json:"name"`
	Permissions []string `json:"permissions"`
}

// CatalogProfilePatch is the editable subset of a published profile template.
// Module/menu codes stay governed by the published release snapshot; the UI
// envelope (theme, labels, flags, landing routes, role matrix) is editable here
// and persisted to tenant_templates.ui_customization.
type CatalogProfilePatch struct {
	Label               *string              `json:"label,omitempty"`
	Description         *string              `json:"description,omitempty"`
	StoreTypes          *[]string            `json:"store_types,omitempty"`
	DefaultIntegrations *map[string]bool     `json:"default_integrations,omitempty"`
	ThemePreset         *string              `json:"theme_preset,omitempty"`
	ThemeTokens         *map[string]string   `json:"theme_tokens,omitempty"`
	SidebarDensity      *string              `json:"sidebar_density,omitempty"`
	DefaultLandingRoute *map[string]string   `json:"default_landing_route,omitempty"`
	LabelOverrides      *map[string]string   `json:"label_overrides,omitempty"`
	FeatureFlags        *map[string]bool     `json:"feature_flags,omitempty"`
	RolePermissions     *map[string][]string `json:"role_permissions,omitempty"`
	PrimaryLanguage     *string              `json:"primary_language,omitempty"`
	SupportedLanguages  *[]string            `json:"supported_languages,omitempty"`
	TextDirection       *string              `json:"text_direction,omitempty"`
	DefaultLocale       *string              `json:"default_locale,omitempty"`
	DefaultCurrency     *string              `json:"default_currency,omitempty"`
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
		UIConfig            StudioUIConfig             `json:"ui_config"`
	}{
		Label:               d.Label,
		Description:         d.Description,
		ModuleCodes:         d.ModuleCodes,
		StoreTypes:          d.StoreTypes,
		DefaultIntegrations: d.DefaultIntegrations,
		DomainDefaults:      d.DomainDefaults,
		UIConfig:            d.UIConfig,
	})
}

var (
	themePresetRegex   = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`)
	themeTokenKeyRegex = regexp.MustCompile(`^--[a-z0-9][a-z0-9-]{0,63}$`)
	featureFlagRegex   = regexp.MustCompile(`^[a-z][a-z0-9_]{0,63}$`)
	labelKeyRegex      = regexp.MustCompile(`^[A-Za-z0-9_.:-]{1,120}$`)
	permissionRegex    = regexp.MustCompile(`^[a-z0-9][a-z0-9_.:-]{0,119}$`)
	languageRegex      = regexp.MustCompile(`^[a-z]{2,8}$`)
	localeRegex        = regexp.MustCompile(`^[a-z]{2,8}(-[A-Za-z]{2,8}){0,2}$`)
	currencyRegex      = regexp.MustCompile(`^[A-Z]{3}$`)
)

// surfaceOrDefault returns the effective surface of a catalog node: the node's
// own surface when set, otherwise the parent's surface.
func surfaceOrDefault(s, parent tenantcatalog.Surface) tenantcatalog.Surface {
	if s == "" {
		return parent
	}
	return s
}

// studioUIConfigFromProfile flattens a ProfileUICustomization for the studio.
func studioUIConfigFromProfile(ui tenantcatalog.ProfileUICustomization) StudioUIConfig {
	out := StudioUIConfig{
		ThemePreset:        ui.ThemePreset,
		ThemeTokens:        ui.ThemeTokens,
		SidebarDensity:     ui.SidebarDensity,
		PinnedShortcuts:    ui.PinnedShortcuts,
		LabelOverrides:     ui.LabelOverrides,
		FeatureFlags:       ui.FeatureFlags,
		RolePermissions:    ui.RolePermissions,
		PrimaryLanguage:    ui.PrimaryLanguage,
		SupportedLanguages: ui.SupportedLanguages,
		TextDirection:      ui.TextDirection,
		DefaultLocale:      ui.DefaultLocale,
		DefaultCurrency:    ui.DefaultCurrency,
	}
	if len(ui.DefaultLandingRoute) > 0 {
		out.DefaultLandingRoute = make(map[string]string, len(ui.DefaultLandingRoute))
		for surface, route := range ui.DefaultLandingRoute {
			out.DefaultLandingRoute[string(surface)] = route
		}
	}
	for _, s := range ui.EnabledSurfaces {
		out.EnabledSurfaces = append(out.EnabledSurfaces, string(s))
	}
	return out
}

// toProfileUICustomization converts the studio envelope back to the persisted
// tenantcatalog shape stored in tenant_templates.ui_customization.
func (c StudioUIConfig) toProfileUICustomization() tenantcatalog.ProfileUICustomization {
	out := tenantcatalog.ProfileUICustomization{
		ThemePreset:         c.ThemePreset,
		ThemeTokens:         c.ThemeTokens,
		SidebarDensity:      c.SidebarDensity,
		PinnedShortcuts:     c.PinnedShortcuts,
		LabelOverrides:      c.LabelOverrides,
		FeatureFlags:        c.FeatureFlags,
		RolePermissions:     c.RolePermissions,
		PrimaryLanguage:     c.PrimaryLanguage,
		SupportedLanguages:  c.SupportedLanguages,
		TextDirection:       c.TextDirection,
		DefaultLocale:       c.DefaultLocale,
		DefaultCurrency:     c.DefaultCurrency,
		DefaultLandingRoute: map[tenantcatalog.Surface]string{},
	}
	for surface, route := range c.DefaultLandingRoute {
		out.DefaultLandingRoute[tenantcatalog.Surface(surface)] = route
	}
	for _, s := range c.EnabledSurfaces {
		out.EnabledSurfaces = append(out.EnabledSurfaces, tenantcatalog.Surface(s))
	}
	return out
}

// populateStudioView fills the read-only studio sections (ui_config fallback,
// navigation tree, roles, assignable permissions) from the release snapshot.
func populateStudioView(detail *ProfileTemplateDetail, snap *tenantcatalog.ReleaseSnapshot) {
	if snap == nil {
		return
	}
	prof, ok := snap.Profiles[detail.Code]
	if !ok {
		prof, ok = tenantcatalog.Profiles[detail.Code]
	}
	if ok && detail.UIConfig.ThemePreset == "" && detail.UIConfig.SidebarDensity == "" {
		if raw, has := prof.Metadata["ui_customization"]; has {
			if b, err := json.Marshal(raw); err == nil {
				var ui tenantcatalog.ProfileUICustomization
				if json.Unmarshal(b, &ui) == nil {
					detail.UIConfig = studioUIConfigFromProfile(ui)
				}
			}
		}
	}

	allowed := make(map[string]struct{}, len(detail.ModuleCodes))
	for _, c := range detail.ModuleCodes {
		allowed[c] = struct{}{}
	}
	tree := make([]StudioModule, 0, len(detail.ModuleCodes))
	for _, m := range snap.Modules {
		if _, ok := allowed[m.Code]; !ok {
			continue
		}
		node := StudioModule{
			Code: m.Code, Name: m.Name, Surface: string(surfaceOrDefault(m.Surface, tenantcatalog.SurfaceBoth)),
			MasterOnly: m.MasterOnly, HiddenInNav: m.HiddenInNav,
		}
		for _, menu := range m.Menus {
			mn := StudioMenu{
				Code: menu.Code, Name: menu.Name, RoutePath: menu.RoutePath,
				Surface:     string(surfaceOrDefault(menu.Surface, m.Surface)),
				HiddenInNav: menu.HiddenInNav,
			}
			if mn.Surface == "" {
				mn.Surface = string(tenantcatalog.SurfaceBoth)
			}
			for _, sub := range menu.Submenus {
				sn := StudioSubmenu{
					Code: sub.Code, Name: sub.Name, RoutePath: sub.RoutePath,
					Surface:     string(surfaceOrDefault(sub.Surface, menu.Surface)),
					HiddenInNav: sub.HiddenInNav,
				}
				if sn.Surface == "" {
					sn.Surface = string(tenantcatalog.SurfaceBoth)
				}
				mn.Submenus = append(mn.Submenus, sn)
			}
			node.Menus = append(node.Menus, mn)
		}
		tree = append(tree, node)
	}
	detail.Tree = tree

	permSet := map[string]struct{}{}
	addPerm := func(code string) {
		code = strings.TrimSpace(code)
		if code != "" {
			permSet[code] = struct{}{}
		}
	}
	for _, p := range snap.Permissions {
		if !p.MasterOnly {
			addPerm(p.Code)
		}
	}
	for _, mod := range detail.ModuleCodes {
		addPerm(mod + ":access")
	}
	roles := make([]StudioRole, 0, len(detail.DomainDefaults.RoleTemplates))
	for _, r := range detail.DomainDefaults.RoleTemplates {
		for _, p := range r.Permissions {
			addPerm(p)
		}
		roles = append(roles, StudioRole{Code: r.Code, Name: r.Name, Permissions: r.Permissions})
	}
	detail.Roles = roles
	detail.Permissions = make([]string, 0, len(permSet))
	for code := range permSet {
		detail.Permissions = append(detail.Permissions, code)
	}
	sort.Strings(detail.Permissions)
}

// applyStudioUIConfigPatch validates and merges UI envelope edits.
func applyStudioUIConfigPatch(detail *ProfileTemplateDetail, patch CatalogProfilePatch) error {
	if patch.ThemePreset != nil {
		v := strings.TrimSpace(*patch.ThemePreset)
		if !themePresetRegex.MatchString(v) {
			return fmt.Errorf("%w: theme_preset must match [a-z0-9][a-z0-9_-]{0,63}", ErrValidation)
		}
		detail.UIConfig.ThemePreset = v
	}
	if patch.ThemeTokens != nil {
		if len(*patch.ThemeTokens) > 32 {
			return fmt.Errorf("%w: at most 32 theme tokens are supported", ErrValidation)
		}
		tokens := make(map[string]string, len(*patch.ThemeTokens))
		for k, v := range *patch.ThemeTokens {
			key := strings.TrimSpace(k)
			val := strings.TrimSpace(v)
			if !themeTokenKeyRegex.MatchString(key) {
				return fmt.Errorf("%w: invalid theme token %q (expected --kebab-case)", ErrValidation, k)
			}
			if val == "" || len(val) > 64 {
				return fmt.Errorf("%w: theme token %q value must be 1-64 characters", ErrValidation, k)
			}
			tokens[key] = val
		}
		detail.UIConfig.ThemeTokens = tokens
	}
	if patch.SidebarDensity != nil {
		v := strings.ToLower(strings.TrimSpace(*patch.SidebarDensity))
		switch v {
		case "compact", "comfortable", "spacious":
			detail.UIConfig.SidebarDensity = v
		default:
			return fmt.Errorf("%w: sidebar_density must be compact, comfortable or spacious", ErrValidation)
		}
	}
	if patch.DefaultLandingRoute != nil {
		routes := make(map[string]string, len(*patch.DefaultLandingRoute))
		for surface, route := range *patch.DefaultLandingRoute {
			key := strings.ToLower(strings.TrimSpace(surface))
			switch key {
			case "back_office", "pos", "mobile":
			default:
				return fmt.Errorf("%w: unsupported landing surface %q", ErrValidation, surface)
			}
			r := strings.TrimSpace(route)
			if r != "" && (!strings.HasPrefix(r, "/") || len(r) > 200 || strings.ContainsAny(r, " \t")) {
				return fmt.Errorf("%w: landing route for %q must be an absolute path", ErrValidation, key)
			}
			routes[key] = r
		}
		detail.UIConfig.DefaultLandingRoute = routes
	}
	if patch.LabelOverrides != nil {
		if len(*patch.LabelOverrides) > 128 {
			return fmt.Errorf("%w: at most 128 label overrides are supported", ErrValidation)
		}
		labels := make(map[string]string, len(*patch.LabelOverrides))
		for k, v := range *patch.LabelOverrides {
			key := strings.TrimSpace(k)
			val := strings.TrimSpace(v)
			if !labelKeyRegex.MatchString(key) {
				return fmt.Errorf("%w: invalid label override key %q", ErrValidation, k)
			}
			if val == "" || len([]rune(val)) > 120 {
				return fmt.Errorf("%w: label override %q must be 1-120 characters", ErrValidation, k)
			}
			labels[key] = val
		}
		detail.UIConfig.LabelOverrides = labels
	}
	if patch.FeatureFlags != nil {
		if len(*patch.FeatureFlags) > 64 {
			return fmt.Errorf("%w: at most 64 feature flags are supported", ErrValidation)
		}
		flags := make(map[string]bool, len(*patch.FeatureFlags))
		for k, v := range *patch.FeatureFlags {
			key := strings.TrimSpace(k)
			if !featureFlagRegex.MatchString(key) {
				return fmt.Errorf("%w: invalid feature flag %q", ErrValidation, k)
			}
			flags[key] = v
		}
		detail.UIConfig.FeatureFlags = flags
	}
	if patch.RolePermissions != nil {
		knownRole := make(map[string]struct{}, len(detail.Roles))
		for _, r := range detail.Roles {
			knownRole[r.Code] = struct{}{}
		}
		knownPerm := make(map[string]struct{}, len(detail.Permissions))
		for _, p := range detail.Permissions {
			knownPerm[p] = struct{}{}
		}
		matrix := make(map[string][]string, len(*patch.RolePermissions))
		for role, perms := range *patch.RolePermissions {
			code := strings.TrimSpace(role)
			if _, ok := knownRole[code]; !ok {
				return fmt.Errorf("%w: unknown role %q in role_permissions", ErrValidation, role)
			}
			unique := make([]string, 0, len(perms))
			seen := map[string]struct{}{}
			for _, p := range perms {
				perm := strings.TrimSpace(p)
				if !permissionRegex.MatchString(perm) {
					return fmt.Errorf("%w: invalid permission %q for role %q", ErrValidation, p, role)
				}
				if _, ok := knownPerm[perm]; !ok {
					return fmt.Errorf("%w: permission %q is not assignable to role %q", ErrValidation, perm, role)
				}
				if _, dup := seen[perm]; dup {
					continue
				}
				seen[perm] = struct{}{}
				unique = append(unique, perm)
			}
			sort.Strings(unique)
			matrix[code] = unique
		}
		detail.UIConfig.RolePermissions = matrix
	}
	if patch.PrimaryLanguage != nil {
		v := strings.ToLower(strings.TrimSpace(*patch.PrimaryLanguage))
		if !languageRegex.MatchString(v) {
			return fmt.Errorf("%w: primary_language must be a 2-8 letter language code", ErrValidation)
		}
		detail.UIConfig.PrimaryLanguage = v
	}
	if patch.SupportedLanguages != nil {
		if len(*patch.SupportedLanguages) > 16 {
			return fmt.Errorf("%w: at most 16 supported languages are allowed", ErrValidation)
		}
		langs := make([]string, 0, len(*patch.SupportedLanguages))
		seen := map[string]struct{}{}
		for _, raw := range *patch.SupportedLanguages {
			lang := strings.ToLower(strings.TrimSpace(raw))
			if !languageRegex.MatchString(lang) {
				return fmt.Errorf("%w: invalid supported language %q", ErrValidation, raw)
			}
			if _, dup := seen[lang]; dup {
				continue
			}
			seen[lang] = struct{}{}
			langs = append(langs, lang)
		}
		detail.UIConfig.SupportedLanguages = langs
	}
	if patch.TextDirection != nil {
		v := strings.ToLower(strings.TrimSpace(*patch.TextDirection))
		switch v {
		case "ltr", "rtl":
			detail.UIConfig.TextDirection = v
		default:
			return fmt.Errorf("%w: text_direction must be ltr or rtl", ErrValidation)
		}
	}
	if patch.DefaultLocale != nil {
		v := strings.TrimSpace(*patch.DefaultLocale)
		if !localeRegex.MatchString(v) {
			return fmt.Errorf("%w: default_locale must look like en-US or ar-SA", ErrValidation)
		}
		detail.UIConfig.DefaultLocale = v
	}
	if patch.DefaultCurrency != nil {
		v := strings.ToUpper(strings.TrimSpace(*patch.DefaultCurrency))
		if !currencyRegex.MatchString(v) {
			return fmt.Errorf("%w: default_currency must be a 3-letter ISO code", ErrValidation)
		}
		detail.UIConfig.DefaultCurrency = v
	}
	detail.ContentHash = catalogTemplateHash(detail)
	return nil
}

func applyCatalogProfilePatch(detail *ProfileTemplateDetail, patch CatalogProfilePatch) error {
	if patch.Label == nil && patch.Description == nil && patch.StoreTypes == nil && patch.DefaultIntegrations == nil &&
		patch.ThemePreset == nil && patch.ThemeTokens == nil && patch.SidebarDensity == nil &&
		patch.DefaultLandingRoute == nil && patch.LabelOverrides == nil && patch.FeatureFlags == nil && patch.RolePermissions == nil &&
		patch.PrimaryLanguage == nil && patch.SupportedLanguages == nil && patch.TextDirection == nil &&
		patch.DefaultLocale == nil && patch.DefaultCurrency == nil {
		return fmt.Errorf("%w: at least one profile field is required", ErrValidation)
	}
	if err := applyStudioUIConfigPatch(detail, patch); err != nil {
		return err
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
	var modRaw, stRaw, intRaw, domRaw, uiRaw, payloadRaw []byte
	err := s.MasterPool.QueryRow(ctx, `
		SELECT t.release_id, t.label, t.description, t.module_codes, t.store_types,
		       t.default_integrations, t.domain_defaults, t.ui_customization, r.version, t.content_hash
		FROM tenant_templates t
		JOIN catalog_releases r ON r.id = t.release_id
		WHERE r.id = (
			SELECT id FROM catalog_releases WHERE status = 'published' ORDER BY version DESC LIMIT 1
		)
		AND t.code = $1 AND t.is_active = true`, string(code),
	).Scan(&releaseID, &detail.Label, &detail.Description, &modRaw, &stRaw, &intRaw, &domRaw, &uiRaw, &detail.ReleaseVersion, &detail.ContentHash)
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
	if len(uiRaw) > 0 {
		var ui tenantcatalog.ProfileUICustomization
		if err := json.Unmarshal(uiRaw, &ui); err != nil {
			return nil, 0, fmt.Errorf("unmarshal profile %q ui_customization: %w", code, err)
		}
		detail.UIConfig = studioUIConfigFromProfile(ui)
	}
	var snap tenantcatalog.ReleaseSnapshot
	if err := s.MasterPool.QueryRow(ctx, `SELECT payload FROM catalog_releases WHERE id = $1`, releaseID).Scan(&payloadRaw); err != nil {
		return nil, 0, fmt.Errorf("load release payload %d: %w", releaseID, err)
	}
	if err := json.Unmarshal(payloadRaw, &snap); err != nil {
		return nil, 0, fmt.Errorf("unmarshal release snapshot %d: %w", releaseID, err)
	}
	populateStudioView(detail, &snap)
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
	uiJSON, _ := json.Marshal(detail.UIConfig.toProfileUICustomization())
	tag, err := s.MasterPool.Exec(ctx, `
		UPDATE tenant_templates
		SET label = $1, description = $2, store_types = $3::jsonb,
		    default_integrations = $4::jsonb, ui_customization = $5::jsonb,
		    content_hash = $6
		WHERE release_id = $7 AND code = $8 AND is_active = true`,
		detail.Label, detail.Description, stJSON, intJSON, uiJSON, detail.ContentHash, releaseID, string(code))
	if err != nil {
		return nil, fmt.Errorf("update catalog profile %q: %w", code, err)
	}
	if tag.RowsAffected() == 0 {
		return nil, fmt.Errorf("%w: catalog profile %q", ErrNotFound, code)
	}
	return detail, nil
}

// templateUICustomization returns the studio-edited UI envelope persisted for
// one profile template, when it carries a real theme (empty columns fall back
// to the Go catalog defaults).
func (s *Service) templateUICustomization(ctx context.Context, releaseID int32, code tenantcatalog.ProfileCode) (tenantcatalog.ProfileUICustomization, bool) {
	var raw []byte
	if err := s.MasterPool.QueryRow(ctx, `
		SELECT ui_customization FROM tenant_templates
		WHERE release_id = $1 AND code = $2 AND is_active = true`,
		releaseID, string(code)).Scan(&raw); err != nil {
		return tenantcatalog.ProfileUICustomization{}, false
	}
	var ui tenantcatalog.ProfileUICustomization
	if len(raw) == 0 || json.Unmarshal(raw, &ui) != nil || ui.ThemePreset == "" {
		return tenantcatalog.ProfileUICustomization{}, false
	}
	return ui, true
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

	var relID, relVersion int32
	var relHash string
	var payloadRaw []byte
	err = s.MasterPool.QueryRow(ctx, `
		SELECT id, version, content_hash, payload FROM catalog_releases
		WHERE status = 'published' ORDER BY version DESC LIMIT 1`).Scan(&relID, &relVersion, &relHash, &payloadRaw)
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
	enableSAP := false
	if integ, ok := settings["integrations"].(map[string]any); ok {
		if z, ok := integ["zatca"].(bool); ok {
			enableZATCA = z
		}
		if sap, ok := integ["sap"].(bool); ok {
			enableSAP = sap
		}
	}
	// Also honor explicit top-level setting key used by some callers.
	if sap, ok := settings["enable_sap"].(bool); ok && sap {
		enableSAP = true
	}

	lt := &LoadedTemplate{
		Snapshot:       snap,
		TemplateCode:   code,
		ReleaseVersion: relVersion,
		ReleaseHash:    relHash,
		ModuleCodes:    prof.ModuleCodes,
	}
	profileMods := SliceModulesFromRelease(lt, enableZATCA, enableSAP)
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
	// Rollout intentionally does not rewrite tenant role grants. However, when a
	// profile newly includes the Users module, its existing tenant administrator
	// needs the matching module-access grant or role-filtered navigation hides it.
	if _, enabled := allowed["users"]; enabled {
		_, err := tPool.Exec(ctx, `
			INSERT INTO role_permissions (role_id, permission_id, metadata)
			SELECT r.id, p.id, jsonb_build_object('catalog_origin', $1::text)
			FROM roles r
			JOIN permissions p ON p.code = 'users:access'
			WHERE r.code = 'tenant_admin'
			ON CONFLICT (role_id, permission_id) DO NOTHING`,
			fmt.Sprintf("release:%d:rollout:tenant_admin:users:access", relVersion),
		)
		if err != nil {
			return nil, fmt.Errorf("grant tenant admin Users module access: %w", err)
		}
		var adminHasUsersAccess bool
		if err := tPool.QueryRow(ctx, `
			SELECT EXISTS (
				SELECT 1
				FROM roles r
				JOIN role_permissions rp ON rp.role_id = r.id
				JOIN permissions p ON p.id = rp.permission_id
				WHERE r.code = 'tenant_admin' AND p.code = 'users:access'
			)`).Scan(&adminHasUsersAccess); err != nil {
			return nil, fmt.Errorf("verify tenant admin Users module access: %w", err)
		}
		if !adminHasUsersAccess {
			return nil, fmt.Errorf("tenant admin role or users:access permission missing after catalog rollout")
		}
	}

	uiMeta := ProfileUIMetadata(code)
	if ui, ok := s.templateUICustomization(ctx, relID, code); ok {
		uiMeta["ui_customization"] = ui
	}
	uiJSON, _ := json.Marshal(uiMeta["ui_customization"])
	if _, err := tPool.Exec(ctx, `
		UPDATE organizations
		SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
			'catalog_version', to_jsonb($1::int),
			'catalog_hash', to_jsonb($2::text),
			'profile_code', to_jsonb($3::text),
			'ui_customization', $4::jsonb)
		WHERE id = (SELECT id FROM organizations ORDER BY id ASC LIMIT 1)`, relVersion, relHash, string(code), uiJSON); err != nil {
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
