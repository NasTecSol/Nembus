package tenantprovision

import (
	"strings"
	"testing"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
)

func studioDetailFixture() *ProfileTemplateDetail {
	snap := tenantcatalog.BuildReleaseSnapshot()
	code := tenantcatalog.ProfileRetail
	prof := snap.Profiles[code]
	return &ProfileTemplateDetail{
		Code:           code,
		Label:          prof.Label,
		Description:    prof.Description,
		ModuleCodes:    prof.ModuleCodes,
		StoreTypes:     prof.StoreTypes,
		DomainDefaults: snap.Domains[code],
	}
}

// TestPopulateStudioViewDerivesTreeRolesAndPermissions ensures the studio
// inspector is fed from the published snapshot, not hardcoded frontend mocks.
func TestPopulateStudioViewDerivesTreeRolesAndPermissions(t *testing.T) {
	snap := tenantcatalog.BuildReleaseSnapshot()
	detail := studioDetailFixture()
	populateStudioView(detail, &snap)

	if len(detail.Tree) != len(detail.ModuleCodes) {
		t.Fatalf("tree modules = %d, want %d", len(detail.Tree), len(detail.ModuleCodes))
	}
	validSurface := map[string]bool{"back_office": true, "pos": true, "mobile": true, "both": true}
	menus := 0
	for _, m := range detail.Tree {
		if !validSurface[m.Surface] {
			t.Fatalf("module %s has invalid surface %q", m.Code, m.Surface)
		}
		if m.MasterOnly {
			t.Fatalf("master-only module %s leaked into a tenant profile tree", m.Code)
		}
		for _, mu := range m.Menus {
			menus++
			if !validSurface[mu.Surface] {
				t.Fatalf("menu %s has invalid surface %q", mu.Code, mu.Surface)
			}
			for _, sm := range mu.Submenus {
				if !validSurface[sm.Surface] {
					t.Fatalf("submenu %s has invalid surface %q", sm.Code, sm.Surface)
				}
			}
		}
	}
	if menus == 0 {
		t.Fatal("studio tree has no menus")
	}

	if len(detail.Roles) == 0 {
		t.Fatal("studio roles must not be empty")
	}
	if len(detail.Permissions) == 0 {
		t.Fatal("studio assignable permissions must not be empty")
	}
	for i := 1; i < len(detail.Permissions); i++ {
		if detail.Permissions[i-1] > detail.Permissions[i] {
			t.Fatalf("permissions not sorted at %d: %q > %q", i, detail.Permissions[i-1], detail.Permissions[i])
		}
	}
	if detail.UIConfig.ThemePreset == "" {
		t.Fatal("ui_config fallback from the release snapshot must provide a theme preset")
	}
	if len(detail.UIConfig.ThemeTokens) == 0 {
		t.Fatal("ui_config fallback must provide theme tokens")
	}
}

func TestApplyCatalogProfilePatchRejectsInvalidUI(t *testing.T) {
	validRole := "tenant_admin"
	cases := []struct {
		name  string
		patch CatalogProfilePatch
		want  string
	}{
		{"invalid theme preset", CatalogProfilePatch{ThemePreset: ptr("Bad Preset!")}, "theme_preset"},
		{"invalid token key", CatalogProfilePatch{ThemeTokens: &map[string]string{"brand-primary": "#fff"}}, "theme token"},
		{"empty token value", CatalogProfilePatch{ThemeTokens: &map[string]string{"--brand-primary": " "}}, "theme token"},
		{"invalid density", CatalogProfilePatch{SidebarDensity: ptr("huge")}, "sidebar_density"},
		{"invalid landing surface", CatalogProfilePatch{DefaultLandingRoute: &map[string]string{"watch": "/x"}}, "landing surface"},
		{"relative landing route", CatalogProfilePatch{DefaultLandingRoute: &map[string]string{"pos": "dashboard"}}, "absolute path"},
		{"invalid label key", CatalogProfilePatch{LabelOverrides: &map[string]string{"bad key!": "Label"}}, "label override key"},
		{"empty label value", CatalogProfilePatch{LabelOverrides: &map[string]string{"pos": " "}}, "1-120"},
		{"invalid flag key", CatalogProfilePatch{FeatureFlags: &map[string]bool{"Bad-Flag": true}}, "feature flag"},
		{"unknown role", CatalogProfilePatch{RolePermissions: &map[string][]string{"owner": {"pos:access"}}}, "unknown role"},
		{"non assignable permission", CatalogProfilePatch{RolePermissions: &map[string][]string{validRole: {"made:up"}}}, "not assignable"},
	}
	snap := tenantcatalog.BuildReleaseSnapshot()
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			detail := studioDetailFixture()
			populateStudioView(detail, &snap)
			err := applyCatalogProfilePatch(detail, tc.patch)
			if err == nil {
				t.Fatalf("expected validation error, got nil")
			}
			if !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("error %q does not mention %q", err.Error(), tc.want)
			}
		})
	}
}

func TestApplyCatalogProfilePatchPersistsUIEnvelope(t *testing.T) {
	detail := studioDetailFixture()
	snap := tenantcatalog.BuildReleaseSnapshot()
	populateStudioView(detail, &snap)
	beforeHash := catalogTemplateHash(detail)

	role := detail.Roles[0]
	perm := role.Permissions[0]
	patch := CatalogProfilePatch{
		ThemePreset:         ptr("midnight-contrast"),
		ThemeTokens:         &map[string]string{"--brand-primary": "#0ea5e9", "--sidebar-bg": "#020617"},
		SidebarDensity:      ptr("compact"),
		DefaultLandingRoute: &map[string]string{"back_office": "/dashboard", "pos": "/pos-dashboard", "mobile": "/mobile/retail"},
		LabelOverrides:      &map[string]string{"pos": "Point of Sale", "dashboard.sub.overview": "Overview"},
		FeatureFlags:        &map[string]bool{"mobile_kds": true, "table_service": false},
		RolePermissions:     &map[string][]string{role.Code: {perm}},
	}
	if err := applyCatalogProfilePatch(detail, patch); err != nil {
		t.Fatalf("valid studio patch rejected: %v", err)
	}
	if detail.UIConfig.ThemePreset != "midnight-contrast" || detail.UIConfig.ThemeTokens["--sidebar-bg"] != "#020617" {
		t.Fatalf("theme edits not applied: %+v", detail.UIConfig)
	}
	if detail.UIConfig.DefaultLandingRoute["mobile"] != "/mobile/retail" {
		t.Fatalf("landing routes not applied: %+v", detail.UIConfig.DefaultLandingRoute)
	}
	if !detail.UIConfig.FeatureFlags["mobile_kds"] || detail.UIConfig.FeatureFlags["table_service"] {
		t.Fatalf("feature flags not applied: %+v", detail.UIConfig.FeatureFlags)
	}
	if got := detail.UIConfig.RolePermissions[role.Code]; len(got) != 1 || got[0] != perm {
		t.Fatalf("role matrix not applied: %+v", detail.UIConfig.RolePermissions)
	}
	if catalogTemplateHash(detail) == beforeHash {
		t.Fatal("content hash must change after studio edits")
	}

	roundTrip := detail.UIConfig.toProfileUICustomization()
	if roundTrip.ThemePreset != "midnight-contrast" ||
		roundTrip.DefaultLandingRoute[tenantcatalog.SurfaceMobile] != "/mobile/retail" ||
		roundTrip.SidebarDensity != "compact" {
		t.Fatalf("studio envelope did not round-trip: %+v", roundTrip)
	}
}

func ptr[T any](v T) *T { return &v }
