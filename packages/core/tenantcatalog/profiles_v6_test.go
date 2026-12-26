package tenantcatalog

import "testing"

// TestNineOrderedProfiles locks the v1 Dev catalogue set: the 7 curated
// profiles (2 generalized enterprise + 2 specialized hybrid + 3 specialized
// SME Nembus Lite including apparel_bespoke_atelier) published by default,
// while legacy profiles remain in Profiles for backwards-compatible tenant
// lookup.
func TestNineOrderedProfiles(t *testing.T) {
	want := []ProfileCode{
		ProfileSaudiaFullEnterprise,
		ProfileCafeRestaurantEnterprise,
		ProfileHybridRetailWarehouseCafe,
		ProfileHybridWarehouseRetailClothing,
		ProfileSMERetail,
		ProfileSMECafe,
		ProfileApparelBespokeAtelier,
	}
	got := OrderedProfileCodes()
	if len(got) != len(want) {
		t.Fatalf("expected %d ordered profiles, got %d: %v", len(want), len(got), got)
	}
	if len(Profiles) < len(want) {
		t.Fatalf("expected at least %d entries in Profiles, got %d", len(want), len(Profiles))
	}
	for i, code := range want {
		if got[i] != code {
			t.Fatalf("ordered profile %d = %q, want %q", i, got[i], code)
		}
		if _, ok := Profiles[code]; !ok {
			t.Fatalf("profile %q missing from Profiles map", code)
		}
	}
}

// TestProfilesV6VerticalCompleteness verifies each of the 9 profiles has valid
// modules, store types, landing routes, pinned shortcuts, UI defaults and
// storefront capabilities, and that no profile enables master-only modules.
func TestProfilesV6VerticalCompleteness(t *testing.T) {
	golden := map[string]GoldenModule{}
	for _, m := range GoldenCatalog() {
		golden[m.Code] = m
	}
	live := liveRouteSet(t)
	for _, code := range OrderedProfileCodes() {
		p := Profiles[code]
		if p.Code != code {
			t.Errorf("profile %q has mismatched Code %q", code, p.Code)
		}
		if p.Label == "" || p.Description == "" {
			t.Errorf("profile %q missing label/description", code)
		}
		if len(p.ModuleCodes) == 0 {
			t.Fatalf("profile %q has no module codes", code)
		}
		for _, mc := range p.ModuleCodes {
			gm, ok := golden[mc]
			if !ok {
				t.Errorf("profile %q references unknown module %q", code, mc)
				continue
			}
			if gm.MasterOnly {
				t.Errorf("profile %q must not enable master-only module %q", code, mc)
			}
		}
		if len(p.StoreTypes) == 0 {
			t.Errorf("profile %q has no store types", code)
		}
		if !p.StorefrontCapabilities.Enabled || !p.StorefrontCapabilities.CatalogRead {
			t.Errorf("profile %q must enable storefront catalog read", code)
		}
		if len(p.StorefrontCapabilities.PriceLists) == 0 {
			t.Errorf("profile %q has no storefront price lists", code)
		}

		ui, ok := UICustomization(code)
		if !ok {
			t.Fatalf("profile %q missing ui_customization", code)
		}
		if len(ui.EnabledSurfaces) == 0 || ui.SidebarDensity == "" || ui.ThemePreset == "" {
			t.Errorf("profile %q missing UI defaults", code)
		}
		if len(ui.PinnedShortcuts) == 0 {
			t.Errorf("profile %q has no pinned shortcuts", code)
		}
		for surface, route := range ui.DefaultLandingRoute {
			if _, ok := live[route]; !ok {
				t.Errorf("profile %q landing route for %s (%s) is not live", code, surface, route)
			}
		}
		if ui.DefaultLandingRoute[SurfaceBackOffice] == "" || ui.DefaultLandingRoute[SurfacePOS] == "" {
			t.Errorf("profile %q missing per-surface landing routes", code)
		}
		if ui.DefaultLandingRoute[SurfaceMobile] == "" {
			t.Errorf("profile %q missing mobile landing route", code)
		}
	}
}

// TestProfileUIThemeFlagsAndRolePermissions verifies the v7 ui_customization
// extensions: every profile has distinct theme colour tokens, feature flags,
// and role permission overlays that reference real catalog permissions.
func TestProfileUIThemeFlagsAndRolePermissions(t *testing.T) {
	permUniverse := map[string]bool{}
	for _, m := range GoldenCatalog() {
		permUniverse[m.Code+":access"] = true
	}
	for _, p := range DomainPermissions() {
		permUniverse[p.Code] = true
	}
	seenPrimary := map[string]ProfileCode{}
	for _, code := range OrderedProfileCodes() {
		ui, ok := UICustomization(code)
		if !ok {
			t.Fatalf("profile %q missing ui_customization", code)
		}
		if len(ui.ThemeTokens) == 0 {
			t.Errorf("profile %q has no theme tokens", code)
		}
		primary := ui.ThemeTokens["--brand-primary"]
		if primary == "" {
			t.Errorf("profile %q missing --brand-primary", code)
		} else if other, dup := seenPrimary[primary]; dup {
			t.Errorf("profiles %q and %q share --brand-primary %s", other, code, primary)
		}
		seenPrimary[primary] = code
		if len(ui.FeatureFlags) == 0 {
			t.Errorf("profile %q has no feature flags", code)
		}
		for role, perms := range ui.RolePermissions {
			if _, ok := goldenRoleCodes()[role]; !ok {
				t.Errorf("profile %q role permission overlay references unknown role %q", code, role)
			}
			for _, perm := range perms {
				if !permUniverse[perm] {
					t.Errorf("profile %q role %q references unknown permission %q", code, role, perm)
				}
			}
		}
	}
}

// TestProfileExclusionsReferenceRealCatalogNodes catches typo'd ExcludeMenus /
// ExcludeSubmenus codes that would silently exclude nothing.
func TestProfileExclusionsReferenceRealCatalogNodes(t *testing.T) {
	menus := map[string]bool{}
	subs := map[string]bool{}
	for _, m := range GoldenCatalog() {
		for _, mu := range m.Menus {
			menus[mu.Code] = true
			for _, sm := range mu.Submenus {
				subs[sm.Code] = true
			}
		}
	}
	for _, code := range OrderedProfileCodes() {
		p := Profiles[code]
		for _, ex := range p.ExcludeMenus {
			if !menus[ex] {
				t.Errorf("profile %q excludes unknown menu %q", code, ex)
			}
		}
		for _, ex := range p.ExcludeSubmenus {
			if !subs[ex] {
				t.Errorf("profile %q excludes unknown submenu %q", code, ex)
			}
		}
		for key := range p.LabelOverrides {
			if !menus[key] && !subs[key] {
				t.Errorf("profile %q label override targets unknown node %q", code, key)
			}
		}
	}
}

// TestNewVerticalProfilesFilterGolden sanity-checks that each new profile
// resolves to a non-empty, filtered navigation tree on both surfaces.
func TestNewVerticalProfilesFilterGolden(t *testing.T) {
	for _, code := range []ProfileCode{ProfileRetailWholesale, ProfileRestaurant, ProfilePharmacy, ProfileClothingGarment} {
		for _, surface := range []Surface{SurfaceBackOffice, SurfacePOS} {
			mods := FilterGoldenSurface(code, surface)
			if len(mods) == 0 {
				t.Fatalf("profile %q has empty %s navigation tree", code, surface)
			}
		}
	}
	if !hasModule(ProfileRestaurant, "restaurant") {
		t.Fatal("restaurant profile must enable the restaurant module")
	}
	if !hasModule(ProfilePharmacy, "purchasing") {
		t.Fatal("pharmacy profile must enable purchasing for distributor restocking")
	}
	if hasModule(ProfileClothingGarment, "wholesale") {
		t.Fatal("clothing_garment must not enable the wholesale module")
	}
	if !hasModule(ProfileRetailWholesale, "wholesale") || !hasModule(ProfileRetailWholesale, "pos") {
		t.Fatal("retail_wholesale must enable both wholesale and POS modules")
	}
}
