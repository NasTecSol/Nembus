package tenantcatalog

import (
	"regexp"
	"testing"
)

func TestSpecializedSMEGoldenCatalogs(t *testing.T) {
	hexRe := regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)

	cases := []struct {
		code             ProfileCode
		vertical         string
		wantTab3Code     string
		wantMenus        int
		wantSubmenus     int
		wantMicrocopy    int
		wantRestaurant   bool
		wantTableService bool
		wantCustomersTab bool
		wantMobileRoute  string
	}{
		{
			code:             ProfileSMERetail,
			vertical:         "retail",
			wantTab3Code:     "sme_customers",
			wantMenus:        12,
			wantSubmenus:     35,
			wantMicrocopy:    6,
			wantRestaurant:   false,
			wantTableService: false,
			wantCustomersTab: true,
			wantMobileRoute:  "/mobile/retail",
		},
		{
			code:             ProfileSMECafe,
			vertical:         "cafe",
			wantTab3Code:     "sme_orders_tables",
			wantMenus:        16,
			wantSubmenus:     43,
			wantMicrocopy:    7,
			wantRestaurant:   true,
			wantTableService: true,
			wantCustomersTab: false,
			wantMobileRoute:  "/mobile/restaurant",
		},
	}

	for _, tc := range cases {
		t.Run(string(tc.code), func(t *testing.T) {
			p, ok := ProfileByCode(tc.code)
			if !ok {
				t.Fatalf("%s missing from Profiles", tc.code)
			}
			if hasModule(tc.code, "restaurant") != tc.wantRestaurant {
				t.Errorf("hasModule(restaurant) = %v, want %v", hasModule(tc.code, "restaurant"), tc.wantRestaurant)
			}

			ui, ok := UICustomization(tc.code)
			if !ok {
				t.Fatalf("%s missing ui_customization", tc.code)
			}
			if ui.FeatureFlags["table_service"] != tc.wantTableService {
				t.Errorf("feature flag table_service = %v, want %v", ui.FeatureFlags["table_service"], tc.wantTableService)
			}
			if ui.FeatureFlags["customers_tab"] != tc.wantCustomersTab {
				t.Errorf("feature flag customers_tab = %v, want %v", ui.FeatureFlags["customers_tab"], tc.wantCustomersTab)
			}
			if ui.DefaultLandingRoute[SurfaceMobile] != tc.wantMobileRoute {
				t.Errorf("mobile landing route = %q, want %q", ui.DefaultLandingRoute[SurfaceMobile], tc.wantMobileRoute)
			}

			cat, ok := p.Metadata["sme_catalog"].(SMEGoldenCatalogEnvelope)
			if !ok {
				t.Fatalf("%s missing typed Metadata[\"sme_catalog\"]", tc.code)
			}
			if cat.AppName != "Nembus Lite" || cat.Platform != "react_native" || cat.BusinessVertical != tc.vertical {
				t.Fatalf("unexpected SME catalog header: %+v", cat)
			}
			if len(cat.OnboardingFlow) != 3 {
				t.Fatalf("expected 3 onboarding screens (splash -> tenant -> login), got %d", len(cat.OnboardingFlow))
			}
			for _, s := range cat.OnboardingFlow {
				if s.Code == "" || s.Name == "" || s.Icon == "" || !hexRe.MatchString(s.Color) {
					t.Errorf("invalid onboarding screen entry: %+v", s)
				}
			}

			if len(cat.Tabs) != 5 {
				t.Fatalf("expected 5 bottom tabs, got %d", len(cat.Tabs))
			}
			if cat.Tabs[2].Code != tc.wantTab3Code {
				t.Fatalf("tab 3 code = %q, want %q", cat.Tabs[2].Code, tc.wantTab3Code)
			}

			var centerFABCount, menuCount, submenuCount int
			for _, tab := range cat.Tabs {
				if tab.Code == "" || tab.Name == "" || tab.Icon == "" || !hexRe.MatchString(tab.Color) {
					t.Errorf("invalid SME tab: %+v", tab)
				}
				if tab.IsCenterFAB {
					centerFABCount++
				}
				for _, mu := range tab.Menus {
					menuCount++
					if mu.Code == "" || mu.Name == "" || mu.Icon == "" || !hexRe.MatchString(mu.Color) {
						t.Errorf("invalid SME menu %s.%s: %+v", tab.Code, mu.Code, mu)
					}
					for _, sm := range mu.Submenus {
						submenuCount++
						if sm.Code == "" || sm.Name == "" || sm.Icon == "" || !hexRe.MatchString(sm.Color) {
							t.Errorf("invalid SME submenu %s.%s.%s: %+v", tab.Code, mu.Code, sm.Code, sm)
						}
					}
				}
			}
			if centerFABCount != 1 {
				t.Fatalf("expected exactly 1 Center FAB tab (Sell), got %d", centerFABCount)
			}
			if menuCount != tc.wantMenus || submenuCount != tc.wantSubmenus {
				t.Fatalf("expected %d menus and %d submenus, got %d menus and %d submenus",
					tc.wantMenus, tc.wantSubmenus, menuCount, submenuCount)
			}
			if len(cat.OptInAddons) != 4 {
				t.Fatalf("expected 4 opt-in add-ons, got %d", len(cat.OptInAddons))
			}
			if len(cat.MicrocopyOverrides) != tc.wantMicrocopy {
				t.Fatalf("expected %d microcopy overrides, got %d", tc.wantMicrocopy, len(cat.MicrocopyOverrides))
			}

			// Verify domain seed products are specialized per SME vertical
			dom := DomainBundleForProfile(tc.code)
			if len(dom.Products) < 2 {
				t.Fatalf("expected at least 2 seed products for %s, got %d", tc.code, len(dom.Products))
			}
		})
	}
}
