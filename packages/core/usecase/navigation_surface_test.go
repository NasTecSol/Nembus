package usecase

import (
	"encoding/json"
	"testing"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/tenantcatalog"
)

func TestNavigationSurfaceParam(t *testing.T) {
	cases := map[string]tenantcatalog.Surface{
		"":            "",
		"back_office": tenantcatalog.SurfaceBackOffice,
		"backoffice":  tenantcatalog.SurfaceBackOffice,
		"POS":         tenantcatalog.SurfacePOS,
		"mobile":      tenantcatalog.SurfaceMobile,
	}
	for raw, want := range cases {
		got, ok := navigationSurfaceParam(raw)
		if !ok {
			t.Fatalf("navigationSurfaceParam(%q) rejected a valid value", raw)
		}
		if got != want {
			t.Fatalf("navigationSurfaceParam(%q) = %q, want %q", raw, got, want)
		}
	}
	if _, ok := navigationSurfaceParam("tablet"); ok {
		t.Fatal("navigationSurfaceParam accepted an unknown surface")
	}
}

func TestOrganizationProfilePrefersProfileCode(t *testing.T) {
	orgMeta := map[string]json.RawMessage{
		"profile_code": json.RawMessage(`"restaurant"`),
		"profile":      json.RawMessage(`"retail"`),
	}
	code, profile := organizationProfile(orgMeta)
	if code != "restaurant" || profile != tenantcatalog.ProfileRestaurant {
		t.Fatalf("organizationProfile = (%q, %q), want restaurant", code, profile)
	}

	code, profile = organizationProfile(map[string]json.RawMessage{"profile_code": json.RawMessage(`"legacy-x"`)})
	if code != "legacy-x" || profile != "" {
		t.Fatalf("unknown profile = (%q, %q), want (legacy-x, empty)", code, profile)
	}
}

func TestBuildUIConfigMergesTenantOverrides(t *testing.T) {
	orgMeta := map[string]json.RawMessage{
		"profile_code":     json.RawMessage(`"retail"`),
		"ui_customization": json.RawMessage(`{"theme_preset":"tenant-dark","theme_tokens":{"--brand-primary":"#000000"},"default_landing_route":{"mobile":"/mobile/custom"}}`),
	}
	cfg := buildUIConfig(orgMeta, tenantcatalog.ProfileRetail, tenantcatalog.SurfaceMobile)

	if cfg["profile_code"] != "retail" {
		t.Fatalf("profile_code = %v, want retail", cfg["profile_code"])
	}
	if cfg["theme_preset"] != "tenant-dark" {
		t.Fatalf("tenant theme_preset override lost: %v", cfg["theme_preset"])
	}
	tokens, _ := cfg["theme_tokens"].(map[string]any)
	if tokens["--brand-primary"] != "#000000" {
		t.Fatalf("tenant token override lost: %v", tokens)
	}
	if tokens["--brand-accent"] == nil {
		t.Fatalf("profile tokens were not merged: %v", tokens)
	}
	if cfg["default_landing_route"] != "/mobile/custom" {
		t.Fatalf("mobile landing = %v, want /mobile/custom", cfg["default_landing_route"])
	}

	bo := buildUIConfig(orgMeta, tenantcatalog.ProfileRetail, tenantcatalog.SurfaceBackOffice)
	if bo["default_landing_route"] != "/dashboard" {
		t.Fatalf("back-office landing = %v, want /dashboard", bo["default_landing_route"])
	}
}

func TestBuildUIConfigUnknownProfile(t *testing.T) {
	cfg := buildUIConfig(map[string]json.RawMessage{"profile_code": json.RawMessage(`"legacy-x"`)}, "", "")
	if cfg["profile_code"] != "legacy-x" {
		t.Fatalf("profile_code = %v, want legacy-x", cfg["profile_code"])
	}
	if cfg["default_landing_route"] != "" {
		t.Fatalf("expected empty landing route, got %v", cfg["default_landing_route"])
	}
}

// TestBuildUIConfigForwardsLocalization verifies the profile localization
// envelope (primary/supported languages, text direction, locale, currency)
// reaches metadata.ui_config for GET /api/navigation/user/:id and honour
// tenant overrides.
func TestBuildUIConfigForwardsLocalization(t *testing.T) {
	cfg := buildUIConfig(map[string]json.RawMessage{
		"profile_code": json.RawMessage(`"saudia_full_enterprise"`),
	}, tenantcatalog.ProfileSaudiaFullEnterprise, tenantcatalog.SurfaceBackOffice)

	if cfg["primary_language"] != "ar" {
		t.Fatalf("primary_language = %v, want ar", cfg["primary_language"])
	}
	if cfg["text_direction"] != "rtl" {
		t.Fatalf("text_direction = %v, want rtl", cfg["text_direction"])
	}
	if cfg["default_locale"] != "ar-SA" {
		t.Fatalf("default_locale = %v, want ar-SA", cfg["default_locale"])
	}
	if cfg["default_currency"] != "SAR" {
		t.Fatalf("default_currency = %v, want SAR", cfg["default_currency"])
	}
	langs, ok := cfg["supported_languages"].([]any)
	if !ok || len(langs) != 2 || langs[0] != "ar" || langs[1] != "en" {
		t.Fatalf("supported_languages = %v, want [ar en]", cfg["supported_languages"])
	}
	tokens, _ := cfg["theme_tokens"].(map[string]any)
	if tokens["--brand-primary"] != "#047857" {
		t.Fatalf("saudia brand primary = %v, want #047857", tokens["--brand-primary"])
	}

	// Verify specialized SME profiles (sme_retail & sme_cafe) forward their
	// vertical-specific feature flags and mobile landing routes.
	retailCfg := buildUIConfig(map[string]json.RawMessage{
		"profile_code": json.RawMessage(`"sme_retail"`),
	}, tenantcatalog.ProfileSMERetail, tenantcatalog.SurfaceMobile)
	retailFlags, _ := retailCfg["feature_flags"].(map[string]any)
	if retailFlags["table_service"] != false || retailFlags["customers_tab"] != true {
		t.Fatalf("sme_retail feature_flags = %v, want table_service=false customers_tab=true", retailFlags)
	}
	if retailCfg["default_landing_route"] != "/mobile/retail" {
		t.Fatalf("sme_retail mobile landing = %v, want /mobile/retail", retailCfg["default_landing_route"])
	}

	cafeCfg := buildUIConfig(map[string]json.RawMessage{
		"profile_code": json.RawMessage(`"sme_cafe"`),
	}, tenantcatalog.ProfileSMECafe, tenantcatalog.SurfaceMobile)
	cafeFlags, _ := cafeCfg["feature_flags"].(map[string]any)
	if cafeFlags["table_service"] != true || cafeFlags["mobile_kds"] != true || cafeFlags["customers_tab"] != false {
		t.Fatalf("sme_cafe feature_flags = %v, want table_service=true mobile_kds=true customers_tab=false", cafeFlags)
	}
	if cafeCfg["default_landing_route"] != "/mobile/restaurant" {
		t.Fatalf("sme_cafe mobile landing = %v, want /mobile/restaurant", cafeCfg["default_landing_route"])
	}

	// Tenant override wins over the profile default.
	override := buildUIConfig(map[string]json.RawMessage{
		"profile_code":     json.RawMessage(`"saudia_full_enterprise"`),
		"ui_customization": json.RawMessage(`{"primary_language":"en","text_direction":"ltr","default_currency":"USD"}`),
	}, tenantcatalog.ProfileSaudiaFullEnterprise, tenantcatalog.SurfaceBackOffice)
	if override["primary_language"] != "en" || override["text_direction"] != "ltr" || override["default_currency"] != "USD" {
		t.Fatalf("tenant localization override lost: %v / %v / %v",
			override["primary_language"], override["text_direction"], override["default_currency"])
	}
	// Untouched localization fields still fall back to the profile.
	if override["default_locale"] != "ar-SA" {
		t.Fatalf("default_locale = %v, want ar-SA", override["default_locale"])
	}
}

func TestRewriteNavigationFiltersHiddenAndSurface(t *testing.T) {
	rows := []repository.GetCompleteNavigationByUserIDRow{
		{ModuleCode: "purchasing", Menus: rawMenus(t, []map[string]any{
			{"menu_code": "purchase_orders", "menu_route": "/purchase-orders", "submenus": []any{
				map[string]any{"submenu_code": "po_detail", "submenu_route": "/purchase-orders/:id"},
				map[string]any{"submenu_code": "po_list", "submenu_route": "/purchase-orders/list"},
			}},
		})},
		{ModuleCode: "pos", Menus: rawMenus(t, []map[string]any{
			{"menu_code": "mobile_workspaces", "menu_route": "/mobile", "submenus": []any{
				map[string]any{"submenu_code": "mobile_retail", "submenu_route": "/mobile/retail"},
			}},
			{"menu_code": "store_list", "menu_route": "/stores/list"},
		})},
	}

	out := rewriteNavigation(rows, tenantcatalog.SurfaceMobile, map[string]any{})
	if len(out) != 2 {
		t.Fatalf("expected 2 modules, got %d", len(out))
	}

	var purchasing []map[string]any
	if err := json.Unmarshal(out[0].Menus, &purchasing); err != nil {
		t.Fatalf("unmarshal purchasing menus: %v", err)
	}
	subs, _ := purchasing[0]["submenus"].([]any)
	if len(subs) != 1 || subs[0].(map[string]any)["submenu_code"] != "po_list" {
		t.Fatalf("HiddenInNav submenu was not filtered: %v", subs)
	}

	var pos []map[string]any
	if err := json.Unmarshal(out[1].Menus, &pos); err != nil {
		t.Fatalf("unmarshal pos menus: %v", err)
	}
	if len(pos) != 2 {
		t.Fatalf("expected /mobile and /stores/list on mobile surface, got %d menus", len(pos))
	}

	bo := rewriteNavigation(rows, tenantcatalog.SurfaceBackOffice, map[string]any{})
	var boPOS []map[string]any
	if err := json.Unmarshal(bo[1].Menus, &boPOS); err != nil {
		t.Fatalf("unmarshal back-office pos menus: %v", err)
	}
	if len(boPOS) != 1 || boPOS[0]["menu_code"] != "store_list" {
		t.Fatalf("mobile-only menu leaked into back office: %v", boPOS)
	}
}

func TestRewriteNavigationAppliesLabelsAndRoleSettings(t *testing.T) {
	rows := []repository.GetCompleteNavigationByUserIDRow{
		{ModuleCode: "inventory", Menus: rawMenus(t, []map[string]any{
			{"menu_code": "inventory_products", "menu_name": "Products", "menu_route": "/inventory/products", "submenus": []any{
				map[string]any{"submenu_code": "product_list", "submenu_name": "List", "submenu_route": "/inventory/products/list", "ui_settings": map[string]any{"label": "All items"}},
				map[string]any{"submenu_code": "product_hidden", "submenu_name": "Hidden", "submenu_route": "/inventory/products/hidden", "ui_settings": map[string]any{"is_visible": false}},
			}},
		})},
	}
	cfg := map[string]any{"label_overrides": map[string]any{"inventory_products": "Items"}}

	out := rewriteNavigation(rows, "", cfg)
	var menus []map[string]any
	if err := json.Unmarshal(out[0].Menus, &menus); err != nil {
		t.Fatalf("unmarshal menus: %v", err)
	}
	if menus[0]["menu_name"] != "Items" {
		t.Fatalf("label override not applied: %v", menus[0]["menu_name"])
	}
	subs, _ := menus[0]["submenus"].([]any)
	if len(subs) != 1 {
		t.Fatalf("role ui_settings hidden submenu not dropped: %v", subs)
	}
	if subs[0].(map[string]any)["submenu_name"] != "All items" {
		t.Fatalf("role ui_settings label not applied: %v", subs[0])
	}
}
