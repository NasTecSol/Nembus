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

	mods := SliceModulesFromRelease(lt, false, false)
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

	hasZatca := func(mods []tenantcatalog.GoldenModule) bool {
		for _, m := range mods {
			if m.Code == "zatca" {
				return true
			}
		}
		return false
	}

	if hasZatca(SliceModulesFromRelease(lt, false, false)) {
		t.Fatalf("zatca module provisioned without EnableZATCA")
	}
	if !hasZatca(SliceModulesFromRelease(lt, true, false)) {
		t.Fatalf("zatca module missing with EnableZATCA")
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

	for _, m := range SliceModulesFromRelease(lt, false, false) {
		for _, mu := range m.Menus {
			if mu.Code == "admin_dashboard" || mu.Code == "report_suppliers" {
				t.Fatalf("fallback profile exclusions not applied: menu %q present", mu.Code)
			}
		}
	}
}

func TestSliceModulesFromReleaseEnableSAPAddsModuleOnlyWhenExplicit(t *testing.T) {
	rel := tenantcatalog.BuildReleaseSnapshot()
	prof := rel.Profiles[tenantcatalog.ProfileWholesale] // historically coupled; must remain non-SAP unless explicit
	lt := &LoadedTemplate{
		Snapshot:     rel,
		TemplateCode: tenantcatalog.ProfileWholesale,
		ModuleCodes:  prof.ModuleCodes,
	}
	hasSAP := func(mods []tenantcatalog.GoldenModule) bool {
		for _, m := range mods {
			if tenantcatalog.IsSAPModule(m.Code) {
				return true
			}
		}
		return false
	}
	if hasSAP(SliceModulesFromRelease(lt, false, false)) {
		t.Fatalf("wholesale profile must not include SAP module when enableSAP=false")
	}
	if !hasSAP(SliceModulesFromRelease(lt, false, true)) {
		t.Fatalf("expected SAP module when enableSAP=true")
	}
	profRetail := rel.Profiles[tenantcatalog.ProfileRetail]
	ltRetail := &LoadedTemplate{Snapshot: rel, TemplateCode: tenantcatalog.ProfileRetail, ModuleCodes: profRetail.ModuleCodes}
	if hasSAP(SliceModulesFromRelease(ltRetail, false, false)) {
		t.Fatalf("retail profile must not include SAP module when enableSAP=false")
	}
}

