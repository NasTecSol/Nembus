package tenantcatalog

import (
	"regexp"
	"testing"
)

// testPaletteExpectation locks the cool palette + localization defaults for
// every profile (v8: 8 verticals + saudia_full_enterprise).
type testPaletteExpectation struct {
	preset      string
	primary     string
	accent      string
	sidebar     string
	tint        string
	language    string
	direction   string
	locale      string
	currency    string
	supportedCh []string
}

func TestNineProfilesUniqueCoolPalettes(t *testing.T) {
	want := map[ProfileCode]testPaletteExpectation{
		ProfileEnterprise:                    {"midnight-slate", "#0f766e", "#38bdf8", "#0f172a", "#f0fdfa", "en", "ltr", "en-US", "USD", []string{"en", "ar"}},
		ProfileSaudiaFullEnterprise:          {"saudia-emerald", "#047857", "#10b981", "#052e22", "#ecfdf5", "ar", "rtl", "ar-SA", "SAR", []string{"ar", "en"}},
		ProfileRetail:                        {"ocean-teal", "#0284c7", "#06b6d4", "#0c2233", "#f0f9ff", "en", "ltr", "en-US", "USD", []string{"en", "ar"}},
		ProfileWholesale:                     {"nordic-indigo", "#4338ca", "#6366f1", "#131736", "#eef2ff", "en", "ltr", "en-US", "USD", []string{"en", "ar"}},
		ProfileRetailWholesale:               {"cobalt-slate", "#1d4ed8", "#3b82f6", "#111b33", "#eff6ff", "en", "ltr", "en-US", "USD", []string{"en", "ar"}},
		ProfileCoffee:                        {"espresso-sage", "#b45309", "#059669", "#1f1916", "#fffbeb", "en", "ltr", "en-US", "USD", []string{"en", "ar"}},
		ProfileRestaurant:                    {"terracotta-noir", "#c2410c", "#f59e0b", "#1c1917", "#fff7ed", "en", "ltr", "en-US", "USD", []string{"en", "ar"}},
		ProfilePharmacy:                      {"clinical-mint", "#0891b2", "#14b8a6", "#082f49", "#ecfeff", "en", "ltr", "en-US", "USD", []string{"en", "ar"}},
		ProfileClothingGarment:               {"atelier-plum", "#7c3aed", "#a855f7", "#1e1333", "#f5f3ff", "en", "ltr", "en-US", "USD", []string{"en", "ar"}},
		ProfileCafeRestaurantEnterprise:      {"sage-roast", "#059669", "#f59e0b", "#17211d", "#ecfdf5", "ar", "rtl", "ar-SA", "SAR", []string{"ar", "en"}},
		ProfileHybridRetailWarehouseCafe:     {"harbor-sky", "#0369a1", "#38bdf8", "#0b1e2d", "#f0f9ff", "en", "ltr", "en-US", "SAR", []string{"en", "ar"}},
		ProfileHybridWarehouseRetailClothing: {"velvet-iris", "#6d28d9", "#ec4899", "#1a1030", "#faf5ff", "en", "ltr", "en-US", "SAR", []string{"en", "ar"}},
		ProfileSMERetail:                     {"sme-retail-teal", "#009689", "#10b981", "#0f172b", "#f5f6f8", "en", "ltr", "en-US", "SAR", []string{"en", "ar"}},
		ProfileSMECafe:                       {"sme-cafe-amber", "#d97706", "#10b981", "#18181b", "#fafaf9", "en", "ltr", "en-US", "SAR", []string{"en", "ar"}},
		ProfileApparelBespokeAtelier:         {"atelier-lavender", "#a78bfa", "#c4b5fd", "#1e293b", "#f8fafc", "en", "ltr", "en-US", "SAR", []string{"en", "ar"}},
	}

	if len(want) != len(Profiles) {
		t.Fatalf("palette expectations (%d) out of sync with Profiles (%d)", len(want), len(Profiles))
	}

	presets := map[string]ProfileCode{}
	primaries := map[string]ProfileCode{}
	sidebars := map[string]ProfileCode{}
	langRegex := regexp.MustCompile(`^[a-z]{2,8}$`)
	currencyRegex := regexp.MustCompile(`^[A-Z]{3}$`)

	for code := range Profiles {
		exp, ok := want[code]
		if !ok {
			t.Fatalf("profile %q has no palette expectation", code)
		}
		ui, ok := UICustomization(code)
		if !ok {
			t.Fatalf("profile %q missing ui_customization", code)
		}
		if ui.ThemePreset != exp.preset {
			t.Errorf("profile %q theme_preset = %q, want %q", code, ui.ThemePreset, exp.preset)
		}
		for token, expected := range map[string]string{
			"--brand-primary": exp.primary,
			"--brand-accent":  exp.accent,
			"--sidebar-bg":    exp.sidebar,
			"--surface-tint":  exp.tint,
		} {
			if got := ui.ThemeTokens[token]; got != expected {
				t.Errorf("profile %q %s = %q, want %q", code, token, got, expected)
			}
		}
		// The harsh Master blue must be gone from every profile palette.
		if ui.ThemeTokens["--brand-primary"] == "#2563eb" {
			t.Errorf("profile %q still uses harsh master blue #2563eb", code)
		}
		// Unique preset / primary / sidebar across profiles.
		if other, dup := presets[ui.ThemePreset]; dup {
			t.Errorf("profiles %q and %q share theme_preset %q", other, code, ui.ThemePreset)
		}
		presets[ui.ThemePreset] = code
		primary := ui.ThemeTokens["--brand-primary"]
		if other, dup := primaries[primary]; dup {
			t.Errorf("profiles %q and %q share --brand-primary %s", other, code, primary)
		}
		primaries[primary] = code
		sidebar := ui.ThemeTokens["--sidebar-bg"]
		if other, dup := sidebars[sidebar]; dup {
			t.Errorf("profiles %q and %q share --sidebar-bg %s", other, code, sidebar)
		}
		sidebars[sidebar] = code

		// Localization validity.
		if ui.PrimaryLanguage != exp.language {
			t.Errorf("profile %q primary_language = %q, want %q", code, ui.PrimaryLanguage, exp.language)
		}
		if !langRegex.MatchString(ui.PrimaryLanguage) {
			t.Errorf("profile %q primary_language %q is not a valid language code", code, ui.PrimaryLanguage)
		}
		if ui.TextDirection != exp.direction {
			t.Errorf("profile %q text_direction = %q, want %q", code, ui.TextDirection, exp.direction)
		}
		if ui.TextDirection != "ltr" && ui.TextDirection != "rtl" {
			t.Errorf("profile %q text_direction %q must be ltr or rtl", code, ui.TextDirection)
		}
		if ui.DefaultLocale != exp.locale {
			t.Errorf("profile %q default_locale = %q, want %q", code, ui.DefaultLocale, exp.locale)
		}
		if ui.DefaultCurrency != exp.currency || !currencyRegex.MatchString(ui.DefaultCurrency) {
			t.Errorf("profile %q default_currency = %q, want %q", code, ui.DefaultCurrency, exp.currency)
		}
		if len(ui.SupportedLanguages) != len(exp.supportedCh) {
			t.Errorf("profile %q supported_languages = %v, want %v", code, ui.SupportedLanguages, exp.supportedCh)
		}
		var hasPrimary bool
		for i, lang := range ui.SupportedLanguages {
			if !langRegex.MatchString(lang) {
				t.Errorf("profile %q supported language %q is invalid", code, lang)
			}
			if lang == ui.PrimaryLanguage {
				hasPrimary = true
			}
			if i < len(exp.supportedCh) && lang != exp.supportedCh[i] {
				t.Errorf("profile %q supported_languages[%d] = %q, want %q", code, i, lang, exp.supportedCh[i])
			}
		}
		if !hasPrimary {
			t.Errorf("profile %q supported_languages %v must contain primary_language %q", code, ui.SupportedLanguages, ui.PrimaryLanguage)
		}
	}
}

// TestSaudiaFullEnterpriseProfile locks the 9th profile contract: full
// enterprise module set, ZATCA + SAP integrations, Arabic/RTL/SAR defaults and
// ZATCA-ready 15% VAT domain templates.
func TestSaudiaFullEnterpriseProfile(t *testing.T) {
	p, ok := ProfileByCode(ProfileSaudiaFullEnterprise)
	if !ok {
		t.Fatal("saudia_full_enterprise profile missing")
	}
	if p.Label != "Saudia Full Enterprise" {
		t.Errorf("label = %q", p.Label)
	}
	if p.Description != "Saudi Arabia full enterprise suite covering retail, wholesale, warehouse, and restaurant operations with opt-in SAP ERP and ZATCA Phase 2 e-invoicing." {
		t.Errorf("unexpected description: %q", p.Description)
	}
	for _, st := range []string{"wholesale", "retail", "warehouse", "restaurant"} {
		if !containsString(p.StoreTypes, st) {
			t.Errorf("store_types %v missing %q", p.StoreTypes, st)
		}
	}
	fullEnterpriseModules := []string{
		"dashboard", "organizations", "users", "stores", "pos", "cashiers",
		"products", "inventory", "customers", "suppliers", "purchasing", "wholesale",
		"restaurant", "promotions", "sales", "accounting", "reports",
		"admin", "notifications", "settings",
	}
	for _, mc := range fullEnterpriseModules {
		if !hasModule(ProfileSaudiaFullEnterprise, mc) {
			t.Errorf("saudia_full_enterprise missing module %q", mc)
		}
	}
	if hasModule(ProfileSaudiaFullEnterprise, "tenants") {
		t.Error("saudia_full_enterprise must not enable master-only tenants module")
	}
	integrations, ok := p.Metadata["integrations"].(map[string]bool)
	if !ok {
		t.Fatal("saudia_full_enterprise missing integrations metadata")
	}
	if integrations["sap"] || integrations["zatca"] || integrations["fbr"] {
		t.Errorf("integrations = %v, want all opt-in integrations disabled by default", integrations)
	}
	if hasModule(ProfileSaudiaFullEnterprise, "zatca") || hasModule(ProfileSaudiaFullEnterprise, "fbr") || hasModule(ProfileSaudiaFullEnterprise, "sap") {
		t.Error("saudia_full_enterprise must not include integration modules by default")
	}

	ui, ok := UICustomization(ProfileSaudiaFullEnterprise)
	if !ok {
		t.Fatal("saudia_full_enterprise missing ui_customization")
	}
	if ui.PrimaryLanguage != "ar" || ui.TextDirection != "rtl" || ui.DefaultLocale != "ar-SA" || ui.DefaultCurrency != "SAR" {
		t.Errorf("unexpected localization: lang=%q dir=%q locale=%q currency=%q",
			ui.PrimaryLanguage, ui.TextDirection, ui.DefaultLocale, ui.DefaultCurrency)
	}
	if len(ui.SupportedLanguages) != 2 || ui.SupportedLanguages[0] != "ar" || ui.SupportedLanguages[1] != "en" {
		t.Errorf("supported_languages = %v, want [ar en]", ui.SupportedLanguages)
	}

	// Domain templates: 15% VAT (ZATCA-ready) + SAR price lists.
	dom := DomainBundleForProfile(ProfileSaudiaFullEnterprise)
	var vat15, vat15Incl bool
	for _, tc := range dom.TaxCategories {
		if tc.Code == "VAT15" && tc.TaxRate == 15.00 && !tc.IsInclusive {
			vat15 = true
		}
		if tc.Code == "VAT15-INCL" && tc.TaxRate == 15.00 && tc.IsInclusive {
			vat15Incl = true
		}
	}
	if !vat15 {
		t.Error("saudia_full_enterprise missing 15% VAT15 tax category")
	}
	if vat15Incl {
		t.Error("saudia_full_enterprise must not include ZATCA VAT15-INCL tax category unless ZATCA IntegrationPack is enabled")
	}
	domZatca := DomainBundleForProfileWithIntegrations(ProfileSaudiaFullEnterprise, []string{IntegrationPackZATCA})
	for _, tc := range domZatca.TaxCategories {
		if tc.Code == "VAT15-INCL" && tc.TaxRate == 15.00 && tc.IsInclusive {
			vat15Incl = true
		}
	}
	if !vat15Incl {
		t.Error("saudia_full_enterprise with ZATCA IntegrationPack enabled missing VAT15-INCL tax category")
	}
	if len(dom.PriceLists) == 0 {
		t.Fatal("saudia_full_enterprise has no price lists")
	}
	for _, pl := range dom.PriceLists {
		if pl.CurrencyCode != "SAR" {
			t.Errorf("price list %q currency = %q, want SAR", pl.Code, pl.CurrencyCode)
		}
	}
	if len(dom.Products) == 0 {
		t.Fatal("saudia_full_enterprise has no seed products")
	}
	for _, prod := range dom.Products {
		if prod.TaxCode != "VAT15" {
			t.Errorf("seed product %s tax code = %q, want VAT15", prod.SKU, prod.TaxCode)
		}
	}
}

// TestEnterpriseMasterDefaultMidnightSlate ensures the Master default profile
// no longer uses the harsh #2563eb blue and ships the cool midnight palette.
func TestEnterpriseMasterDefaultMidnightSlate(t *testing.T) {
	ui, ok := UICustomization(ProfileEnterprise)
	if !ok {
		t.Fatal("enterprise missing ui_customization")
	}
	if ui.ThemePreset != "midnight-slate" {
		t.Errorf("enterprise theme_preset = %q, want midnight-slate", ui.ThemePreset)
	}
	if ui.ThemeTokens["--brand-primary"] != "#0f766e" {
		t.Errorf("enterprise --brand-primary = %q, want #0f766e", ui.ThemeTokens["--brand-primary"])
	}
	if ui.ThemeTokens["--brand-accent"] != "#38bdf8" {
		t.Errorf("enterprise --brand-accent = %q, want #38bdf8", ui.ThemeTokens["--brand-accent"])
	}
	if ui.ThemeTokens["--sidebar-bg"] != "#0f172a" {
		t.Errorf("enterprise --sidebar-bg = %q, want #0f172a", ui.ThemeTokens["--sidebar-bg"])
	}
	if ui.ThemeTokens["--surface-tint"] != "#f0fdfa" {
		t.Errorf("enterprise --surface-tint = %q, want #f0fdfa", ui.ThemeTokens["--surface-tint"])
	}
	if ui.PrimaryLanguage != "en" || ui.TextDirection != "ltr" || ui.DefaultLocale != "en-US" || ui.DefaultCurrency != "USD" {
		t.Errorf("unexpected enterprise localization: %+v", ui)
	}
}

func containsString(list []string, want string) bool {
	for _, s := range list {
		if s == want {
			return true
		}
	}
	return false
}
