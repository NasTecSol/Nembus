package tenantcatalog

import (
	"regexp"
	"testing"
)

func TestSMEGoldenCatalogCompletenessAndVisualTokens(t *testing.T) {
	p, ok := ProfileByCode(ProfileSME)
	if !ok {
		t.Fatal("ProfileSME missing from Profiles")
	}
	cat, ok := p.Metadata["sme_catalog"].(SMEGoldenCatalogEnvelope)
	if !ok {
		t.Fatal("ProfileSME missing typed Metadata[\"sme_catalog\"]")
	}
	if cat.AppName != "Nembus Lite" || cat.Platform != "react_native" {
		t.Fatalf("unexpected SME catalog header: %+v", cat)
	}
	hexRe := regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)

	if len(cat.OnboardingFlow) != 4 {
		t.Fatalf("expected 4 onboarding screens (splash -> biztype), got %d", len(cat.OnboardingFlow))
	}
	for _, s := range cat.OnboardingFlow {
		if s.Code == "" || s.Name == "" || s.Icon == "" || !hexRe.MatchString(s.Color) {
			t.Errorf("invalid onboarding screen entry: %+v", s)
		}
	}

	if len(cat.Tabs) != 5 {
		t.Fatalf("expected 5 bottom tabs, got %d", len(cat.Tabs))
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
	if menuCount != 16 || submenuCount != 43 {
		t.Fatalf("expected 16 menus and 43 submenus in SME catalog, got %d menus and %d submenus", menuCount, submenuCount)
	}
	if len(cat.OptInAddons) != 4 {
		t.Fatalf("expected 4 opt-in add-ons, got %d", len(cat.OptInAddons))
	}
	if len(cat.MicrocopyOverrides) != 7 {
		t.Fatalf("expected 7 microcopy overrides, got %d", len(cat.MicrocopyOverrides))
	}
}
