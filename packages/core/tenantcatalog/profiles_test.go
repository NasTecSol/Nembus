package tenantcatalog

import "testing"

func TestFilterGoldenRetailSubset(t *testing.T) {
	mods := FilterGolden(ProfileRetail)
	if len(mods) == 0 {
		t.Fatal("expected retail modules")
	}
	for _, m := range mods {
		if m.Code == "restaurant" || m.Code == "zatca" || m.Code == "tenants" {
			t.Fatalf("retail profile should not include %s", m.Code)
		}
	}
}

func TestProfileEnterpriseIncludesZatcaExcludesMasterOnlyTenants(t *testing.T) {
	mods := FilterGolden(ProfileEnterprise)
	var hasZatca bool
	for _, m := range mods {
		if m.Code == "zatca" {
			hasZatca = true
		}
		if m.Code == "tenants" {
			t.Fatal("enterprise tenant profile must not include master-only tenants module")
		}
	}
	if !hasZatca {
		t.Fatal("enterprise profile should include zatca")
	}
}

func TestReleaseSnapshotHashDeterministicAndCrossDomainIntegrity(t *testing.T) {
	s1 := BuildReleaseSnapshot()
	s2 := BuildReleaseSnapshot()
	h1 := ContentHash(s1)
	h2 := ContentHash(s2)
	if h1 == "" || h1 != h2 {
		t.Fatalf("expected deterministic non-empty hash, got %q vs %q", h1, h2)
	}

	for code, bundle := range s1.Domains {
		uoms := map[string]bool{}
		for _, u := range bundle.UOMs {
			uoms[u.Code] = true
		}
		for _, pt := range bundle.PackagingTemplates {
			if !uoms[pt.UOMCode] {
				t.Fatalf("profile %s packaging template %s references missing UOM %s", code, pt.Code, pt.UOMCode)
			}
			for _, lvl := range pt.Levels {
				if !uoms[lvl.UOMCode] {
					t.Fatalf("profile %s packaging level %s references missing UOM %s", code, pt.Code, lvl.UOMCode)
				}
			}
		}
		for _, prod := range bundle.Products {
			if !uoms[prod.BaseUOMCode] {
				t.Fatalf("profile %s product %s references missing base UOM %s", code, prod.SKU, prod.BaseUOMCode)
			}
			if prod.AltUOMCode != "" && !uoms[prod.AltUOMCode] {
				t.Fatalf("profile %s product %s references missing alt UOM %s", code, prod.SKU, prod.AltUOMCode)
			}
		}

		roles := map[string]bool{}
		for _, r := range bundle.RoleTemplates {
			roles[r.Code] = true
			for _, perm := range r.Permissions {
				if perm == "onboarding.provision" {
					t.Fatalf("profile %s role %s must not include master-only onboarding.provision", code, r.Code)
				}
			}
		}
		evts := map[string]bool{}
		for _, e := range bundle.NotificationEventTypes {
			evts[e.ID] = true
		}
		chs := map[string]bool{}
		for _, ch := range bundle.NotificationChannels {
			chs[ch.ChannelType] = true
		}
		for _, nr := range bundle.NotificationRules {
			if !evts[nr.EventTypeID] {
				t.Fatalf("profile %s notification rule %s references missing event %s", code, nr.Key, nr.EventTypeID)
			}
			if nr.TargetRoleCode != "" && !roles[nr.TargetRoleCode] {
				t.Fatalf("profile %s notification rule %s references missing role %s", code, nr.Key, nr.TargetRoleCode)
			}
			for _, c := range nr.Channels {
				if !chs[c] {
					t.Fatalf("profile %s notification rule %s references missing channel %s", code, nr.Key, c)
				}
			}
		}
		for _, ap := range bundle.ApprovalPolicies {
			if !roles[ap.ApproverRoleCode] {
				t.Fatalf("profile %s approval policy %s references missing role %s", code, ap.Key, ap.ApproverRoleCode)
			}
		}
	}
}
