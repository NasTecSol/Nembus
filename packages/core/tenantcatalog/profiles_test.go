package tenantcatalog

import "testing"

func TestFilterGoldenRetailSubset(t *testing.T) {
	mods := FilterGolden(ProfileRetail)
	if len(mods) == 0 {
		t.Fatal("expected retail modules")
	}
	live := liveRouteSet(t)
	excludedMenus := map[string]bool{"admin_dashboard": true, "report_suppliers": true}
	excludedSubmenus := map[string]bool{"add_membership_offer": true, "pos_zatca_documents": true}
	for _, m := range mods {
		if m.Code == "promotions" || m.Code == "restaurant" || m.Code == "zatca" || m.Code == "tenants" {
			t.Fatalf("retail profile should not include %s", m.Code)
		}
		for _, mu := range m.Menus {
			if excludedMenus[mu.Code] {
				t.Fatalf("retail profile must exclude menu %s.%s", m.Code, mu.Code)
			}
			if _, ok := live[mu.RoutePath]; !ok {
				t.Errorf("retail menu route not live: %s %s", mu.Code, mu.RoutePath)
			}
			for _, sm := range mu.Submenus {
				if excludedSubmenus[sm.Code] {
					t.Fatalf("retail profile must exclude submenu %s.%s.%s", m.Code, mu.Code, sm.Code)
				}
				if _, ok := live[sm.RoutePath]; !ok {
					t.Errorf("retail submenu route not live: %s %s", sm.Code, sm.RoutePath)
				}
			}
		}
	}
}

func TestProfileEnterpriseIncludesZatcaExcludesMasterOnlyTenants(t *testing.T) {
	// Strict opt-in: integration modules (zatca/fbr/sap) are excluded unless the
	// corresponding IntegrationPack is explicitly enabled for the tenant.
	mods := FilterGolden(ProfileEnterprise)
	for _, m := range mods {
		if m.Code == "zatca" || m.Code == "fbr" || m.Code == "sap" {
			t.Fatalf("enterprise default profile must not include integration module %s", m.Code)
		}
		if m.Code == "tenants" {
			t.Fatal("enterprise tenant profile must not include master-only tenants module")
		}
	}
	enabled := FilterGoldenWithIntegrations(ProfileEnterprise, []string{IntegrationPackZATCA})
	var hasZatca, hasSAP bool
	for _, m := range enabled {
		if m.Code == "zatca" {
			hasZatca = true
		}
		if m.Code == "sap" {
			hasSAP = true
		}
	}
	if !hasZatca {
		t.Fatal("enterprise profile with ZATCA IntegrationPack enabled should include zatca")
	}
	if hasSAP {
		t.Fatal("enabling ZATCA must not leak SAP module")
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

func TestAccountingWritePermissionSeededForWriteRoles(t *testing.T) {
	var defined bool
	for _, p := range DomainPermissions() {
		if p.Code == "accounting:write" {
			defined = true
			if p.MasterOnly {
				t.Fatal("accounting:write must not be master-only")
			}
		}
	}
	if !defined {
		t.Fatal("expected accounting:write in DomainPermissions")
	}
	snap := BuildReleaseSnapshot()
	for _, code := range []ProfileCode{ProfileRetail, ProfileEnterprise} {
		roles := map[string]map[string]bool{}
		for _, r := range snap.Domains[code].RoleTemplates {
			set := map[string]bool{}
			for _, perm := range r.Permissions {
				set[perm] = true
			}
			roles[r.Code] = set
		}
		if !roles["tenant_admin"]["accounting:write"] {
			t.Fatalf("profile %s tenant_admin missing accounting:write", code)
		}
		if !roles["accountant"]["accounting:write"] {
			t.Fatalf("profile %s accountant missing accounting:write", code)
		}
		if roles["cashier"]["accounting:write"] {
			t.Fatalf("profile %s cashier must not hold accounting:write", code)
		}
	}
}
