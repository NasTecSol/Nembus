package tenantcatalog

import "testing"

func TestFilterGoldenRetailSubset(t *testing.T) {
	full := GoldenCatalog()
	retail := FilterGolden(ProfileRetail)
	if len(retail) >= len(full) {
		t.Fatalf("retail should be strict subset: got %d vs full %d", len(retail), len(full))
	}
	for _, m := range retail {
		if _, ok := ModuleCodeSet(ProfileRetail)[m.Code]; !ok {
			t.Fatalf("unexpected module %s in retail profile", m.Code)
		}
	}
}

func TestProfileEnterpriseIncludesZatca(t *testing.T) {
	mods := FilterGolden(ProfileEnterprise)
	found := false
	for _, m := range mods {
		if m.Code == "zatca" {
			found = true
			break
		}
	}
	if !found {
		t.Fatal("enterprise profile should include zatca module")
	}
}