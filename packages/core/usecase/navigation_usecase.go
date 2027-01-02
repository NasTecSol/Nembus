package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/jackc/pgx/v5"
)

type NavigationUseCase struct {
	repo *repository.Queries
}

// NewNavigationUseCase creates a new navigation use case without a repository
// Repository will be injected per request via SetRepository
func NewNavigationUseCase() *NavigationUseCase {
	return &NavigationUseCase{}
}

// WithRepository returns a request-scoped use case bound to repo, so concurrent
// requests never share a repository through the singleton use case.
func (uc *NavigationUseCase) WithRepository(repo *repository.Queries) *NavigationUseCase {
	return &NavigationUseCase{repo: repo}
}

// SetRepository sets the repository for this request
func (uc *NavigationUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

// GetUserNavigation fetches the navigation structure for a user, tailored to an
// optional UI surface (back_office, pos or mobile). The response carries the
// merged server-driven ui_config envelope so Cloud BO, POS and Mobile all render
// the same profile without hardcoded per-app menus.
func (uc *NavigationUseCase) GetUserNavigation(ctx context.Context, userID int32, surface string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	wantSurface, ok := navigationSurfaceParam(surface)
	if !ok {
		return utils.NewResponse(utils.CodeBadReq, "surface must be one of back_office, pos, mobile", nil)
	}

	navigation, err := uc.repo.GetCompleteNavigationByUserID(ctx, userID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			navigation = nil
		} else {
			return utils.NewResponse(utils.CodeError, err.Error(), nil)
		}
	}
	if navigation == nil {
		navigation = []repository.GetCompleteNavigationByUserIDRow{}
	}

	isMasterTenant := true
	if tenantSlug, _ := ctx.Value(middleware.TenantSlugKey).(string); !strings.EqualFold(strings.TrimSpace(tenantSlug), "master") {
		isMasterTenant = false
		// Strict master-only isolation: non-master tenants never receive the
		// tenant-management module or any /admin/tenants* route, even if their
		// database drifted and still contains the master catalog entries.
		navigation = filterMasterOnlyNavigation(navigation)
	}

	user, err := uc.repo.GetUser(ctx, userID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "user not found", nil)
		}
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	organization, err := uc.repo.GetOrganization(ctx, user.OrganizationID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "organization not found", nil)
		}
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	orgMeta := map[string]json.RawMessage{}
	if len(organization.Metadata) > 0 {
		_ = json.Unmarshal(organization.Metadata, &orgMeta)
	}
	profileCode, profile := organizationProfile(orgMeta)
	uiConfig := buildUIConfig(orgMeta, profile, wantSurface)
	applyIntegrationFlags(uiConfig, organization.EnabledIntegrations, orgMeta)

	// Rewrite the DB tree for this profile/surface: drop HiddenInNav entries,
	// apply surface tags, label overrides and role UI settings.
	navigation = rewriteNavigation(navigation, wantSurface, uiConfig)
	if !isMasterTenant {
		// Defense in depth: labels/settings cannot re-introduce master routes.
		navigation = filterMasterOnlyNavigation(navigation)
	}

	metadata := map[string]json.RawMessage{}
	if uiTheme, ok := orgMeta["ui_theme"]; ok {
		metadata["ui_theme"] = uiTheme
	}
	if uiBytes, err := json.Marshal(uiConfig); err == nil {
		metadata["ui_config"] = uiBytes
	}
	if profileCode != "" {
		if codeBytes, err := json.Marshal(profileCode); err == nil {
			metadata["profile_code"] = codeBytes
		}
	}

	response := utils.NewResponse(utils.CodeOK, "navigation fetched successfully", navigation)
	response.Metadata = metadata
	return response
}

// GetNavigationByRoleCode fetches complete navigation structure for a given role code
func (uc *NavigationUseCase) GetNavigationByRoleCode(ctx context.Context, roleCode string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeNotFound, "repository not set", nil)
	}

	navigation, err := uc.repo.GetCompleteNavigationByRoleCode(ctx, roleCode)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	return utils.NewResponse(utils.CodeOK, "navigation fetched successfully", navigation)
}

// navigationSurfaceParam maps the optional ?surface= query value to a catalog
// surface. An empty value means "no surface filtering".
func navigationSurfaceParam(raw string) (tenantcatalog.Surface, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "":
		return "", true
	case "back_office", "backoffice", "back-office", "bo":
		return tenantcatalog.SurfaceBackOffice, true
	case "pos":
		return tenantcatalog.SurfacePOS, true
	case "mobile":
		return tenantcatalog.SurfaceMobile, true
	default:
		return "", false
	}
}

// organizationProfile resolves the catalog profile from organization metadata,
// preferring the v7 profile_code stamp and falling back to legacy keys.
func organizationProfile(orgMeta map[string]json.RawMessage) (string, tenantcatalog.ProfileCode) {
	code := metadataString(orgMeta, "profile_code")
	if code == "" {
		code = metadataString(orgMeta, "profile")
	}
	if code == "" {
		code = metadataString(orgMeta, "template")
	}
	code = strings.ToLower(strings.TrimSpace(code))
	if code == "" {
		return "", ""
	}
	profile := tenantcatalog.ProfileCode(code)
	if _, ok := tenantcatalog.Profiles[profile]; !ok {
		return code, ""
	}
	return code, profile
}

func metadataString(meta map[string]json.RawMessage, key string) string {
	raw, ok := meta[key]
	if !ok || len(raw) == 0 {
		return ""
	}
	var s string
	if json.Unmarshal(raw, &s) != nil {
		return ""
	}
	return strings.TrimSpace(s)
}

// buildUIConfig merges the profile default envelope with the tenant overrides
// stamped in organizations.metadata.ui_customization and resolves the landing
// route for the requested surface.
func buildUIConfig(orgMeta map[string]json.RawMessage, profile tenantcatalog.ProfileCode, surface tenantcatalog.Surface) map[string]any {
	cfg := map[string]any{}
	if profile != "" {
		if ui, ok := tenantcatalog.UICustomization(profile); ok {
			cfg = uiCustomizationMap(ui)
		}
	}
	if raw, ok := orgMeta["ui_customization"]; ok && len(raw) > 0 {
		var override map[string]any
		if json.Unmarshal(raw, &override) == nil {
			for k, v := range override {
				if existing, ok := cfg[k].(map[string]any); ok {
					if incoming, ok := v.(map[string]any); ok {
						cfg[k] = mergeAnyMaps(existing, incoming)
						continue
					}
				}
				cfg[k] = v
			}
		}
	}

	out := map[string]any{}
	if code := metadataString(orgMeta, "profile_code"); code != "" {
		out["profile_code"] = code
	} else if profile != "" {
		out["profile_code"] = string(profile)
	}
	for _, key := range []string{
		"theme_preset", "theme_tokens", "sidebar_density", "pinned_shortcuts",
		"label_overrides", "feature_flags", "enabled_surfaces",
		"primary_language", "supported_languages", "text_direction",
		"default_locale", "default_currency",
	} {
		if v, ok := cfg[key]; ok && v != nil {
			out[key] = v
		}
	}
	out["default_landing_route"] = resolveLandingRoute(cfg["default_landing_route"], surface)
	return out
}

func uiCustomizationMap(ui tenantcatalog.ProfileUICustomization) map[string]any {
	raw, err := json.Marshal(ui)
	if err != nil {
		return map[string]any{}
	}
	var out map[string]any
	if json.Unmarshal(raw, &out) != nil {
		return map[string]any{}
	}
	return out
}

func mergeAnyMaps(base, override map[string]any) map[string]any {
	out := make(map[string]any, len(base)+len(override))
	for k, v := range base {
		out[k] = v
	}
	for k, v := range override {
		out[k] = v
	}
	return out
}

// resolveLandingRoute picks the surface-specific landing route, falling back to
// back-office and then to the first non-empty value.
func resolveLandingRoute(v any, surface tenantcatalog.Surface) string {
	switch routes := v.(type) {
	case string:
		return routes
	case map[string]any:
		if surface != "" {
			if s, ok := routes[string(surface)].(string); ok && s != "" {
				return s
			}
		}
		if s, ok := routes[string(tenantcatalog.SurfaceBackOffice)].(string); ok && s != "" {
			return s
		}
		for _, val := range routes {
			if s, ok := val.(string); ok && s != "" {
				return s
			}
		}
	}
	return ""
}

// goldenRouteMeta describes how a catalog route behaves in the sidebar.
type goldenRouteMeta struct {
	hidden  bool
	surface tenantcatalog.Surface
}

var (
	goldenRouteIndexOnce sync.Once
	goldenRouteIndex     map[string]goldenRouteMeta
)

// goldenRouteMetaIndex indexes every Golden Catalog route once. The DB tree
// stores no surface/hidden flags, so the canonical catalog is the source of
// truth for navigation visibility.
func goldenRouteMetaIndex() map[string]goldenRouteMeta {
	goldenRouteIndexOnce.Do(func() {
		goldenRouteIndex = map[string]goldenRouteMeta{}
		for _, m := range tenantcatalog.GoldenCatalog() {
			for _, mu := range m.Menus {
				recordGoldenRoute(mu.RoutePath, mu.HiddenInNav, mu.Surface)
				for _, sm := range mu.Submenus {
					recordGoldenRoute(sm.RoutePath, sm.HiddenInNav, sm.Surface)
				}
			}
		}
	})
	return goldenRouteIndex
}

func recordGoldenRoute(route string, hidden bool, surface tenantcatalog.Surface) {
	route = strings.TrimSpace(route)
	if route == "" {
		return
	}
	prev := goldenRouteIndex[route]
	merged := prev.surface
	switch {
	case merged == "":
		merged = surface
	case surface == "":
		// keep merged
	case merged != surface:
		merged = tenantcatalog.SurfaceBoth
	}
	goldenRouteIndex[route] = goldenRouteMeta{hidden: prev.hidden || hidden, surface: merged}
}

// rewriteNavigation applies HiddenInNav, surface, label-override and role UI
// settings to the DB navigation tree. Modules left without menus are dropped.
func rewriteNavigation(navigation []repository.GetCompleteNavigationByUserIDRow, want tenantcatalog.Surface, uiConfig map[string]any) []repository.GetCompleteNavigationByUserIDRow {
	index := goldenRouteMetaIndex()
	labels := labelOverrides(uiConfig)
	out := make([]repository.GetCompleteNavigationByUserIDRow, 0, len(navigation))
	for _, row := range navigation {
		menus, ok := rewriteMenus(row.Menus, index, want, labels)
		if !ok {
			continue
		}
		row.Menus = menus
		out = append(out, row)
	}
	return out
}

func rewriteMenus(raw json.RawMessage, index map[string]goldenRouteMeta, want tenantcatalog.Surface, labels map[string]string) (json.RawMessage, bool) {
	if len(raw) == 0 {
		return raw, true
	}
	var menus []map[string]any
	if err := json.Unmarshal(raw, &menus); err != nil {
		return nil, false
	}
	kept := make([]map[string]any, 0, len(menus))
	for _, menu := range menus {
		menuRoute, _ := menu["menu_route"].(string)
		if !navRouteVisible(menuRoute, index, want) {
			continue
		}
		menuCode, _ := menu["menu_code"].(string)
		applyLabel(menu, "menu_name", menuCode, labels)
		if subs, ok := menu["submenus"].([]any); ok {
			filtered := make([]any, 0, len(subs))
			for _, sub := range subs {
				subMap, ok := sub.(map[string]any)
				if !ok {
					filtered = append(filtered, sub)
					continue
				}
				subRoute, _ := subMap["submenu_route"].(string)
				if !navRouteVisible(subRoute, index, want) {
					continue
				}
				if !applyRoleUISettings(subMap) {
					continue
				}
				subCode, _ := subMap["submenu_code"].(string)
				applyLabel(subMap, "submenu_name", subCode, labels)
				filtered = append(filtered, subMap)
			}
			menu["submenus"] = filtered
		}
		if menuRoute == "" && noSubmenus(menu) {
			continue
		}
		kept = append(kept, menu)
	}
	if len(kept) == 0 {
		return nil, false
	}
	b, err := json.Marshal(kept)
	if err != nil {
		return nil, false
	}
	return b, true
}

func navRouteVisible(route string, index map[string]goldenRouteMeta, want tenantcatalog.Surface) bool {
	route = strings.TrimSpace(route)
	if route == "" {
		return true
	}
	meta, known := index[route]
	if !known {
		// Custom/legacy routes are not catalog-managed: keep them.
		return true
	}
	if meta.hidden {
		return false
	}
	if want == "" {
		return true
	}
	return tenantcatalog.SurfaceMatches(meta.surface, want)
}

func labelOverrides(uiConfig map[string]any) map[string]string {
	out := map[string]string{}
	if raw, ok := uiConfig["label_overrides"].(map[string]any); ok {
		for k, v := range raw {
			if s, ok := v.(string); ok && strings.TrimSpace(s) != "" {
				out[k] = s
			}
		}
	}
	return out
}

func applyLabel(node map[string]any, field, code string, labels map[string]string) {
	if code == "" {
		return
	}
	if label, ok := labels[code]; ok {
		node[field] = label
	}
}

// applyRoleUISettings applies role_ui_customizations (already resolved by SQL
// into ui_settings) to one submenu: visibility flags win, then a label rename.
func applyRoleUISettings(sub map[string]any) bool {
	settings, ok := sub["ui_settings"].(map[string]any)
	if !ok || len(settings) == 0 {
		return true
	}
	if v, ok := settings["is_visible"].(bool); ok && !v {
		return false
	}
	if v, ok := settings["visible"].(bool); ok && !v {
		return false
	}
	if v, ok := settings["is_hidden"].(bool); ok && v {
		return false
	}
	if v, ok := settings["hidden"].(bool); ok && v {
		return false
	}
	for _, key := range []string{"label", "name", "display_name"} {
		if v, ok := settings[key].(string); ok && strings.TrimSpace(v) != "" {
			sub["submenu_name"] = v
			break
		}
	}
	return true
}

// filterMasterOnlyNavigation drops master control-plane entries from a
// navigation tree: the whole master-only module and any master-only route
// nested in another module.
func filterMasterOnlyNavigation(navigation []repository.GetCompleteNavigationByUserIDRow) []repository.GetCompleteNavigationByUserIDRow {
	if len(navigation) == 0 {
		return navigation
	}
	out := make([]repository.GetCompleteNavigationByUserIDRow, 0, len(navigation))
	for _, row := range navigation {
		if tenantcatalog.IsMasterOnlyModule(row.ModuleCode) {
			continue
		}
		menus, ok := filterMasterOnlyMenus(row.Menus)
		if !ok {
			continue
		}
		row.Menus = menus
		out = append(out, row)
	}
	return out
}

// filterMasterOnlyMenus rewrites the menus JSON of one navigation module.
// It fails closed (ok=false) when the payload cannot be inspected or nothing
// navigable remains.
func filterMasterOnlyMenus(raw json.RawMessage) (json.RawMessage, bool) {
	if len(raw) == 0 {
		return raw, true
	}
	var menus []map[string]any
	if err := json.Unmarshal(raw, &menus); err != nil {
		return nil, false
	}
	kept := make([]map[string]any, 0, len(menus))
	for _, menu := range menus {
		menuRoute, _ := menu["menu_route"].(string)
		if tenantcatalog.IsMasterOnlyRoute(menuRoute) {
			continue
		}
		if subs, ok := menu["submenus"].([]any); ok {
			filtered := make([]any, 0, len(subs))
			for _, sub := range subs {
				subMap, ok := sub.(map[string]any)
				if !ok {
					filtered = append(filtered, sub)
					continue
				}
				subRoute, _ := subMap["submenu_route"].(string)
				if tenantcatalog.IsMasterOnlyRoute(subRoute) {
					continue
				}
				filtered = append(filtered, sub)
			}
			menu["submenus"] = filtered
		}
		if menuRoute == "" && noSubmenus(menu) {
			continue
		}
		kept = append(kept, menu)
	}
	if len(kept) == 0 {
		return nil, false
	}
	b, err := json.Marshal(kept)
	if err != nil {
		return nil, false
	}
	return b, true
}

func noSubmenus(menu map[string]any) bool {
	subs, ok := menu["submenus"].([]any)
	return !ok || len(subs) == 0
}

// applyIntegrationFlags stamps integration_<pack> booleans into
// ui_config.feature_flags so clients can skip entitlement-gated endpoints
// (ZATCA / FBR / SAP) instead of probing them and receiving 403s.
func applyIntegrationFlags(uiConfig map[string]any, enabled json.RawMessage, orgMeta map[string]json.RawMessage) {
	active := map[string]bool{}
	var codes []string
	if len(enabled) > 0 && json.Unmarshal(enabled, &codes) == nil {
		for _, c := range codes {
			active[strings.ToLower(strings.TrimSpace(c))] = true
		}
	}
	for _, pack := range []string{"zatca", "fbr", "sap"} {
		if raw, ok := orgMeta[pack]; ok {
			var m struct {
				Enabled bool `json:"enabled"`
			}
			if json.Unmarshal(raw, &m) == nil && m.Enabled {
				active[pack] = true
			}
		}
		if raw, ok := orgMeta["integrations"]; ok {
			var m map[string]bool
			if json.Unmarshal(raw, &m) == nil && m[pack] {
				active[pack] = true
			}
		}
	}
	flags := map[string]any{}
	switch existing := uiConfig["feature_flags"].(type) {
	case map[string]any:
		for k, v := range existing {
			flags[k] = v
		}
	case map[string]bool:
		for k, v := range existing {
			flags[k] = v
		}
	}
	for _, pack := range []string{"zatca", "fbr", "sap"} {
		flags["integration_"+pack] = active[pack]
	}
	uiConfig["feature_flags"] = flags
}
