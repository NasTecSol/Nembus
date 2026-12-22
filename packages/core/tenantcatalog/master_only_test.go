package tenantcatalog

import "testing"

func containsCode(list []string, want string) bool {
	for _, got := range list {
		if got == want {
			return true
		}
	}
	return false
}

func TestMasterOnlyCatalogReservedForMaster(t *testing.T) {
	mods := MasterOnlyModuleCodes()
	if !containsCode(mods, "tenants") {
		t.Fatalf("expected tenants in master-only modules, got %v", mods)
	}
	perms := MasterOnlyPermissionCodes()
	for _, want := range []string{"tenants:access", "onboarding.provision"} {
		if !containsCode(perms, want) {
			t.Fatalf("expected %q in master-only permissions, got %v", want, perms)
		}
	}

	// No vertical profile may enable a master-only module.
	for code, profile := range Profiles {
		for _, mod := range profile.ModuleCodes {
			if IsMasterOnlyModule(mod) {
				t.Fatalf("profile %s includes master-only module %s", code, mod)
			}
		}
	}

	for _, m := range FilterMasterOnlyModules(GoldenCatalog()) {
		if m.MasterOnly {
			t.Fatalf("filter left master-only module %s", m.Code)
		}
	}
	for _, p := range FilterMasterOnlyPermissions(DomainPermissions()) {
		if p.MasterOnly {
			t.Fatalf("filter left master-only permission %s", p.Code)
		}
	}
}

func TestIsMasterOnlyRoute(t *testing.T) {
	masterOnly := []string{
		"/admin/tenants",
		"/admin/tenants/list",
		"/admin/tenants/new",
		"/admin/tenants/config",
		"/admin/tenants/config/42",
		"/admin/tenants/catalog",
		"/admin/tenants/catalog?tab=profiles",
	}
	for _, route := range masterOnly {
		if !IsMasterOnlyRoute(route) {
			t.Fatalf("expected %q to be master-only", route)
		}
	}
	for _, route := range []string{"", "/", "/admin/organizations/list", "/dashboard", "/admin/tenants-archive", "/tenants"} {
		if IsMasterOnlyRoute(route) {
			t.Fatalf("expected %q not to be master-only", route)
		}
	}
}

func TestIsMasterOnlyModule(t *testing.T) {
	if !IsMasterOnlyModule("tenants") {
		t.Fatal("expected tenants to be master-only")
	}
	for _, code := range []string{"dashboard", "stores", "organizations", ""} {
		if IsMasterOnlyModule(code) {
			t.Fatalf("expected %q not to be master-only", code)
		}
	}
}
