package tenantprovision

import (
	"testing"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
)

// TestSliceModulesFromReleaseAppliesProfileExclusions guards V1-M4: the retail
// profile's ExcludeMenus / ExcludeSubmenus must be applied when provisioning,
// not only inside tenantcatalog tests, otherwise excluded nav rows are seeded
// active into the tenant DB.
func TestSliceModulesFromReleaseAppliesProfileExclusions(t *testing.T) {
	snap := tenantcatalog.BuildReleaseSnapshot()
	retail := tenantcatalog.Profiles[tenantcatalog.ProfileRetail]
	lt := &LoadedTemplate{
		Snapshot:     snap,
		TemplateCode: tenantcatalog.ProfileRetail,
		ModuleCodes:  retail.ModuleCodes,
	}

	mods := SliceModulesFromRelease(lt, nil)
	if len(mods) != 11 {
		t.Fatalf("retail modules = %d, want 11", len(mods))
	}

	excludedMenus := map[string]bool{"admin_dashboard": true, "report_suppliers": true}
	excludedSubmenus := map[string]bool{"add_membership_offer": true, "pos_zatca_documents": true}
	seenMenus := map[string]bool{}

	for _, m := range mods {
		if m.Code == "promotions" {
			t.Fatalf("module promotions must not be provisioned for retail")
		}
		for _, mu := range m.Menus {
			seenMenus[mu.Code] = true
			if excludedMenus[mu.Code] {
				t.Fatalf("menu %q must be excluded from retail provisioning (module %s)", mu.Code, m.Code)
			}
			for _, sm := range mu.Submenus {
				if excludedSubmenus[sm.Code] {
					t.Fatalf("submenu %q must be excluded from retail provisioning (module %s)", sm.Code, m.Code)
				}
			}
		}
	}

	for code := range excludedMenus {
		if seenMenus[code] {
			t.Fatalf("excluded menu %q still present after provisioning slice", code)
		}
	}
	if !seenMenus["pos_dashboard"] {
		t.Fatalf("non-excluded menu pos_dashboard missing from retail provisioning slice")
	}
}

// TestSliceModulesFromReleaseEnableZATCAAddsModule keeps the existing ZATCA
// integration behaviour intact while exclusions are applied.
func TestSliceModulesFromReleaseEnableZATCAAddsModule(t *testing.T) {
	snap := tenantcatalog.BuildReleaseSnapshot()
	lt := &LoadedTemplate{
		Snapshot:     snap,
		TemplateCode: tenantcatalog.ProfileRetail,
		ModuleCodes:  tenantcatalog.Profiles[tenantcatalog.ProfileRetail].ModuleCodes,
	}

	hasModule := func(mods []tenantcatalog.GoldenModule, code string) bool {
		for _, m := range mods {
			if m.Code == code {
				return true
			}
		}
		return false
	}

	// Strict 3-pack isolation: no integration module leaks without explicit opt-in.
	for _, code := range []string{"zatca", "fbr", "sap"} {
		if hasModule(SliceModulesFromRelease(lt, nil), code) {
			t.Fatalf("%s module provisioned without explicit opt-in", code)
		}
	}
	if !hasModule(SliceModulesFromRelease(lt, []string{"zatca"}), "zatca") {
		t.Fatalf("zatca module missing with explicit zatca opt-in")
	}
	if hasModule(SliceModulesFromRelease(lt, []string{"zatca"}), "fbr") || hasModule(SliceModulesFromRelease(lt, []string{"zatca"}), "sap") {
		t.Fatalf("unentitled integration modules leaked for zatca-only tenant")
	}
	if !hasModule(SliceModulesFromRelease(lt, []string{"fbr"}), "fbr") {
		t.Fatalf("fbr module missing with explicit fbr opt-in")
	}
	if !hasModule(SliceModulesFromRelease(lt, []string{"sap"}), "sap") {
		t.Fatalf("sap module missing with explicit sap opt-in")
	}
}

// TestSliceModulesFromReleaseFallbackProfile verifies that a snapshot without
// embedded profiles still resolves exclusions from the compiled catalog.
func TestSliceModulesFromReleaseFallbackProfile(t *testing.T) {
	snap := tenantcatalog.BuildReleaseSnapshot()
	snap.Profiles = nil
	lt := &LoadedTemplate{
		Snapshot:     snap,
		TemplateCode: tenantcatalog.ProfileRetail,
		ModuleCodes:  tenantcatalog.Profiles[tenantcatalog.ProfileRetail].ModuleCodes,
	}

	for _, m := range SliceModulesFromRelease(lt, nil) {
		for _, mu := range m.Menus {
			if mu.Code == "admin_dashboard" || mu.Code == "report_suppliers" {
				t.Fatalf("fallback profile exclusions not applied: menu %q present", mu.Code)
			}
		}
	}
}

func TestFilterPermissionsForIntegrationsStripsUnentitledPacks(t *testing.T) {
	all := tenantcatalog.DomainPermissions()
	for _, enabled := range [][]string{nil, {"zatca"}, {"fbr"}, {"sap"}} {
		filtered := FilterPermissionsForIntegrations(all, enabled)
		allowed := map[string]bool{}
		for _, c := range enabled {
			allowed[c] = true
		}
		for _, p := range filtered {
			pack, isInteg := tenantcatalog.IntegrationPackForPermissionCode(p.Code)
			if isInteg && !allowed[pack] {
				t.Fatalf("enabled=%v leaked integration permission %q (pack %s)", enabled, p.Code, pack)
			}
		}
	}
	zatcaOnly := FilterPermissionsForIntegrations(all, []string{"zatca"})
	seenZatca := false
	for _, p := range zatcaOnly {
		if p.Code == "zatca:access" || p.Code == "zatca:view" {
			seenZatca = true
		}
		if pack, ok := tenantcatalog.IntegrationPackForPermissionCode(p.Code); ok && pack != "zatca" {
			t.Fatalf("zatca-only permissions leaked %q from pack %s", p.Code, pack)
		}
	}
	if !seenZatca {
		t.Fatalf("zatca-only permission set missing zatca permissions")
	}
}
