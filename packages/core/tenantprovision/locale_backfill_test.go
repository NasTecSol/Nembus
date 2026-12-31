package tenantprovision

import (
	"strings"
	"testing"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
)

func TestValidateRequestCountryCode(t *testing.T) {
	base := Request{TenantName: "Acme", Slug: "acme-demo", AdminUsername: "admin", Profile: tenantcatalog.ProfileRetail}
	if err := validateRequest(base); err != nil {
		t.Fatalf("expected default (empty country) valid: %v", err)
	}
	rSA := base
	rSA.CountryCode = "SA"
	if err := validateRequest(rSA); err != nil {
		t.Fatalf("expected SA valid: %v", err)
	}
	rPK := base
	rPK.CountryCode = "PK"
	if err := validateRequest(rPK); err != nil {
		t.Fatalf("expected PK valid: %v", err)
	}
	rBad := base
	rBad.CountryCode = "XX"
	if err := validateRequest(rBad); err == nil || !strings.Contains(err.Error(), "unsupported country_code") {
		t.Fatalf("expected unsupported country_code error, got %v", err)
	}
}

func TestResolveLocalePackDefaultsAndMapping(t *testing.T) {
	sa := resolveLocalePack(Request{})
	if sa.Code != "SA" || sa.Currency != "SAR" || sa.FiscalRegime != "zatca" {
		t.Fatalf("expected SA default, got %+v", sa)
	}
	pk := resolveLocalePack(Request{CountryCode: "pk"})
	if pk.Code != "PK" || pk.Currency != "PKR" || pk.FiscalRegime != "fbr" || pk.FiscalYearStartMonth != 7 {
		t.Fatalf("expected PK mapping, got %+v", pk)
	}
	sa2 := resolveLocalePack(Request{CountryCode: "SA"})
	if sa2.Timezone != "Asia/Riyadh" || sa2.FiscalYearStartMonth != 1 {
		t.Fatalf("expected SA timezone/FY, got %+v", sa2)
	}
}

func TestLocalePackCoARoleKeysCoverProvisioningWiring(t *testing.T) {
	// Provisioning relies on these role keys for GL mapping + opening journal + payment clearing.
	required := []string{"cash", "bank_clearing", "accounts_receivable", "inventory", "accounts_payable", "tax_payable", "sales_revenue", "cogs", "equity"}
	for _, code := range []string{"SA", "PK"} {
		lp, ok := tenantcatalog.LocalePackByCode(code)
		if !ok {
			t.Fatalf("missing locale pack %s", code)
		}
		seen := map[string]bool{}
		for _, a := range lp.ChartOfAccounts {
			if a.SystemRoleKey != "" {
				seen[a.SystemRoleKey] = true
			}
		}
		for _, rk := range required {
			if !seen[rk] {
				t.Fatalf("locale %s missing required role key %s", code, rk)
			}
		}
		if len(lp.PaymentMethods) == 0 || len(lp.TaxCategories) == 0 {
			t.Fatalf("locale %s missing payments/taxes", code)
		}
	}
}

func TestBackfillReportShape(t *testing.T) {
	r := BackfillReport{DryRun: true, Tenants: []BackfillTenantReport{{Slug: "demo", CountryCode: "SA", LocalePack: "SA", DryRun: true, Actions: []string{"stamp organizations fiscal metadata / locale_pack_version"}}}}
	if !r.DryRun || len(r.Tenants) != 1 || r.Tenants[0].Slug != "demo" {
		t.Fatalf("unexpected report: %+v", r)
	}
}

func TestMergeLegacyIntegrationsAdditive(t *testing.T) {
	merged, added := mergeLegacyIntegrations(nil, []string{"zatca", "sap"})
	if len(merged) != 2 || !HasIntegration(merged, "zatca") || !HasIntegration(merged, "sap") {
		t.Fatalf("expected zatca+sap merged, got %+v", merged)
	}
	if len(added) != 2 {
		t.Fatalf("expected 2 added, got %+v", added)
	}
	// Existing opt-ins are preserved; legacy adds only missing packs.
	merged, added = mergeLegacyIntegrations([]string{"fbr"}, []string{"zatca", "fbr"})
	if !HasIntegration(merged, "fbr") || !HasIntegration(merged, "zatca") || len(merged) != 2 {
		t.Fatalf("expected fbr+zatca merged, got %+v", merged)
	}
	if len(added) != 1 || added[0] != "zatca" {
		t.Fatalf("expected only zatca added, got %+v", added)
	}
	// Empty current + empty legacy => nothing added.
	merged, added = mergeLegacyIntegrations(nil, nil)
	if len(merged) != 0 || len(added) != 0 {
		t.Fatalf("expected empty merge, got %+v / %+v", merged, added)
	}
}

func TestPolicyValueHelpers(t *testing.T) {
	if !policyValueTrue("true") || !policyValueTrue(`"true"`) || !policyValueTrue("1") || policyValueTrue("false") {
		t.Fatalf("policyValueTrue misclassified")
	}
	if !policyValueFalse("disabled") || !policyValueFalse(`""`) || policyValueFalse("simulation") || policyValueFalse("production") {
		t.Fatalf("policyValueFalse misclassified")
	}
}
