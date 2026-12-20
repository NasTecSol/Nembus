package tenantcatalog

import "testing"

// TestEightOrderedProfiles locks the v6 decision: exactly the 8 vertical
// profiles in canonical order, each fully populated and self-consistent.
func TestEightOrderedProfiles(t *testing.T) {
	want := []ProfileCode{
		ProfileRetail,
		ProfileWholesale,
		ProfileRetailWholesale,
		ProfileCoffee,
		ProfileRestaurant,
		ProfilePharmacy,
		ProfileClothingGarment,
		ProfileEnterprise,
	}
	got := OrderedProfileCodes()
	if len(got) != len(want) {
		t.Fatalf("expected %d ordered profiles, got %d: %v", len(want), len(got), got)
	}
	if len(Profiles) != len(want) {
		t.Fatalf("expected %d entries in Profiles, got %d", len(want), len(Profiles))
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

// TestProfilesV6VerticalCompleteness verifies each of the 8 profiles has valid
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
