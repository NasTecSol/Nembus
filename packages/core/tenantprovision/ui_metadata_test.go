package tenantprovision

import (
	"testing"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
)

func TestProfileUIMetadata(t *testing.T) {
	meta := ProfileUIMetadata(tenantcatalog.ProfileRetail)
	if meta["profile_code"] != "retail" {
		t.Fatalf("profile_code = %v, want retail", meta["profile_code"])
	}
	ui, ok := meta["ui_customization"].(tenantcatalog.ProfileUICustomization)
	if !ok {
		t.Fatalf("ui_customization has type %T, want ProfileUICustomization", meta["ui_customization"])
	}
	if ui.ThemePreset == "" {
		t.Fatal("ui_customization.theme_preset is empty")
	}
	if ui.DefaultLandingRoute[tenantcatalog.SurfaceMobile] == "" {
		t.Fatal("ui_customization.default_landing_route[mobile] is empty")
	}
}

func TestProfileUIMetadataUnknownProfile(t *testing.T) {
	meta := ProfileUIMetadata(tenantcatalog.ProfileCode("does-not-exist"))
	if meta["profile_code"] != "does-not-exist" {
		t.Fatalf("profile_code = %v, want does-not-exist", meta["profile_code"])
	}
	if _, ok := meta["ui_customization"]; ok {
		t.Fatal("unknown profile must not yield ui_customization")
	}
}
