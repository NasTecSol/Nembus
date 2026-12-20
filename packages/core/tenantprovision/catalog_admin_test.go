package tenantprovision

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
)

func TestApplyCatalogRolloutBlocksReservedSlugs(t *testing.T) {
	svc := &Service{}
	for _, slug := range []string{"nastecsol", "NASTECSOL", "master", " Master "} {
		if _, err := svc.ApplyCatalogRollout(context.Background(), slug, "masteradmin"); !errors.Is(err, ErrReservedSlug) {
			t.Fatalf("expected ErrReservedSlug for %q, got %v", slug, err)
		}
	}
	if _, err := svc.ApplyCatalogRollout(context.Background(), "demo-retail", "masteradmin"); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for demo-retail with nil master pool, got %v", err)
	}
	if _, err := svc.ApplyCatalogRollout(context.Background(), "bad slug!", "masteradmin"); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for invalid slug, got %v", err)
	}
}

func TestNormalizeProfileCodeAndKnownSet(t *testing.T) {
	if got := normalizeProfileCode("  Pharmacy "); got != tenantcatalog.ProfilePharmacy {
		t.Fatalf("expected pharmacy, got %q", got)
	}
	for _, code := range tenantcatalog.OrderedProfileCodes() {
		if !isKnownProfileCode(normalizeProfileCode(string(code))) {
			t.Fatalf("expected %q to be a known profile", code)
		}
	}
	if isKnownProfileCode("bogus") {
		t.Fatal("bogus must not be a known profile")
	}
}

func TestApplyCatalogProfilePatchValidation(t *testing.T) {
	base := func() *ProfileTemplateDetail {
		return &ProfileTemplateDetail{
			Code:                tenantcatalog.ProfilePharmacy,
			Label:               "Pharmacy",
			Description:         "Pharmacy retail",
			ModuleCodes:         []string{"dashboard", "stores", "products"},
			StoreTypes:          []string{"pharmacy"},
			DefaultIntegrations: map[string]bool{"sap": false, "zatca": false},
		}
	}

	if err := applyCatalogProfilePatch(base(), CatalogProfilePatch{}); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for empty patch, got %v", err)
	}
	blank := "   "
	if err := applyCatalogProfilePatch(base(), CatalogProfilePatch{Label: &blank}); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for blank label, got %v", err)
	}
	long := strings.Repeat("x", 121)
	if err := applyCatalogProfilePatch(base(), CatalogProfilePatch{Label: &long}); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for long label, got %v", err)
	}
	badStore := []string{"Pharmacy!"}
	if err := applyCatalogProfilePatch(base(), CatalogProfilePatch{StoreTypes: &badStore}); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for invalid store type, got %v", err)
	}
	emptyStore := []string{}
	if err := applyCatalogProfilePatch(base(), CatalogProfilePatch{StoreTypes: &emptyStore}); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for empty store types, got %v", err)
	}
	badInt := map[string]bool{"oracle": true}
	if err := applyCatalogProfilePatch(base(), CatalogProfilePatch{DefaultIntegrations: &badInt}); !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation for unsupported integration key, got %v", err)
	}

	d := base()
	origHash := d.ContentHash
	lbl := "Pharmacy & Wellness"
	if err := applyCatalogProfilePatch(d, CatalogProfilePatch{Label: &lbl}); err != nil {
		t.Fatalf("expected valid label patch, got %v", err)
	}
	if d.Label != lbl {
		t.Fatalf("label not applied: %q", d.Label)
	}
	if d.ContentHash == origHash || d.ContentHash == "" {
		t.Fatal("expected content hash to be recomputed after patch")
	}

	st := []string{"pharmacy", "PHARMACY", " clinic "}
	d2 := base()
	if err := applyCatalogProfilePatch(d2, CatalogProfilePatch{StoreTypes: &st}); err != nil {
		t.Fatalf("expected valid store_types patch, got %v", err)
	}
	if len(d2.StoreTypes) != 2 || d2.StoreTypes[0] != "pharmacy" || d2.StoreTypes[1] != "clinic" {
		t.Fatalf("unexpected normalized store types: %v", d2.StoreTypes)
	}
}
