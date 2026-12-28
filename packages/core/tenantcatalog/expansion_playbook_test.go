package tenantcatalog

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// TestExpansionPlaybook_Country3_AE_DeclarativeOnboarding proves that Country #3
// (AE / United Arab Emirates, UAE VAT 5%, AED, Jan fiscal year) is onboarded
// purely as a declarative LocalePack bundle and passes 100% of the
// LocalePack × VerticalProfile × IntegrationPack invariants without touching any
// core usecase code.
func TestExpansionPlaybook_Country3_AE_DeclarativeOnboarding(t *testing.T) {
	ae, ok := LocalePackByCode("AE")
	if !ok {
		t.Fatal("Country #3 AE locale pack missing (expected declarative bundle in locale_packs.go)")
	}

	// --- Identity contract (declarative, no core usecase changes) ---
	if ae.Code != "AE" || ae.CountryCode != "AE" {
		t.Fatalf("AE identity mismatch: code=%s country=%s", ae.Code, ae.CountryCode)
	}
	if ae.Currency != "AED" {
		t.Fatalf("AE currency want AED got %s", ae.Currency)
	}
	if ae.FiscalYearStartMonth != 1 {
		t.Fatalf("AE fiscal year start month want 1 (Jan) got %d", ae.FiscalYearStartMonth)
	}
	if ae.Timezone != "Asia/Dubai" {
		t.Fatalf("AE timezone want Asia/Dubai got %s", ae.Timezone)
	}
	if ae.FiscalRegime != "noop" {
		t.Fatalf("AE fiscal regime want noop (FTA non-ZATCA), got %q", ae.FiscalRegime)
	}
	if ae.FiscalConfig["country_code"] != "AE" {
		t.Fatalf("AE fiscal config country_code mismatch: %v", ae.FiscalConfig["country_code"])
	}
	if ae.FiscalConfig["currency_code"] != "AED" {
		t.Fatalf("AE fiscal config currency_code mismatch: %v", ae.FiscalConfig["currency_code"])
	}

	// --- Core statutory CoA role keys present ---
	seenRoles := map[string]bool{}
	for _, a := range ae.ChartOfAccounts {
		if a.SystemRoleKey != "" {
			seenRoles[a.SystemRoleKey] = true
		}
	}
	for _, req := range CoreAccountingRoleKeys {
		if !seenRoles[req] {
			t.Fatalf("AE missing mandatory core accounting role key %q", req)
		}
	}

	// --- Multilingual labels (EN + AR) present on core accounts ---
	for _, a := range ae.ChartOfAccounts {
		if a.Labels["en"] == "" || a.Labels["ar"] == "" {
			t.Fatalf("AE account %s (%s) missing multilingual en/ar labels: %v", a.Code, a.Key, a.Labels)
		}
	}

	// --- CoA acyclic and parents resolve ---
	byCode := map[string]LocaleChartOfAccount{}
	for _, a := range ae.ChartOfAccounts {
		if a.Code == "" {
			t.Fatalf("AE account has empty code (key=%s)", a.Key)
		}
		if _, dup := byCode[a.Code]; dup {
			t.Fatalf("AE duplicate CoA code %s", a.Code)
		}
		byCode[a.Code] = a
	}
	for _, a := range ae.ChartOfAccounts {
		seen := map[string]bool{}
		cur := a
		for cur.ParentCode != "" {
			if seen[cur.Code] {
				t.Fatalf("AE CoA cycle detected at %s", cur.Code)
			}
			seen[cur.Code] = true
			parent, exists := byCode[cur.ParentCode]
			if !exists {
				t.Fatalf("AE account %s references missing parent %s", cur.Code, cur.ParentCode)
			}
			cur = parent
		}
	}

	// --- Tax categories: GL roles resolve 100%, atomic/stacked components valid ---
	hasStandardVAT := false
	for _, tax := range ae.TaxCategories {
		if tax.TaxRate == 5.0 && tax.ComplianceCode == "S" {
			hasStandardVAT = true
		}
		if len(tax.Components) == 0 {
			if tax.GLRoleKey == "" {
				t.Fatalf("AE tax %s missing gl_role_key", tax.Code)
			}
			if !seenRoles[tax.GLRoleKey] {
				t.Fatalf("AE tax %s unresolved gl_role_key %s", tax.Code, tax.GLRoleKey)
			}
		} else {
			if tax.GLRoleKey != "" && !seenRoles[tax.GLRoleKey] {
				t.Fatalf("AE tax %s unresolved top-level gl_role_key %s", tax.Code, tax.GLRoleKey)
			}
			sum := 0.0
			seenComp := map[string]bool{}
			for _, c := range tax.Components {
				if c.Code == "" || seenComp[c.Code] {
					t.Fatalf("AE tax %s invalid/duplicate component code %q", tax.Code, c.Code)
				}
				seenComp[c.Code] = true
				if c.GLRoleKey == "" || !seenRoles[c.GLRoleKey] {
					t.Fatalf("AE tax %s component %s unresolved gl_role_key %s", tax.Code, c.Code, c.GLRoleKey)
				}
				sum += c.Rate
			}
			if diff := sum - tax.TaxRate; diff > 0.001 || diff < -0.001 {
				t.Fatalf("AE tax %s component sum %.2f != headline %.2f", tax.Code, sum, tax.TaxRate)
			}
		}
	}
	if !hasStandardVAT {
		t.Fatal("AE must declare standard 5% VAT (compliance S)")
	}

	// --- Payment methods: clearing GL roles resolve 100% ---
	if len(ae.PaymentMethods) == 0 {
		t.Fatal("AE must declare at least one payment method")
	}
	for _, pm := range ae.PaymentMethods {
		if pm.ClearingGLRoleKey == "" {
			t.Fatalf("AE payment method %s missing clearing_gl_role_key", pm.Code)
		}
		if !seenRoles[pm.ClearingGLRoleKey] {
			t.Fatalf("AE payment method %s unresolved clearing_gl_role_key %s", pm.Code, pm.ClearingGLRoleKey)
		}
	}
}

func TestExpansionPlaybook_Country3_AE_Matrix_NoSAPLeak_FullRoleResolution(t *testing.T) {
	ae, ok := LocalePackByCode("AE")
	if !ok {
		t.Fatal("AE locale pack missing")
	}
	verticals := VerticalProfiles()
	integrations := IntegrationPacks()
	if len(verticals) == 0 || len(integrations) == 0 {
		t.Fatal("expected non-empty vertical/integration registries")
	}
	sapPack, ok := integrations[IntegrationPackSAP]
	if !ok {
		t.Fatal("missing SAP integration pack")
	}
	sapMods := map[string]bool{}
	for _, m := range sapPack.ModuleCodes {
		sapMods[m] = true
	}

	baseRoles := map[string]bool{}
	for _, a := range ae.ChartOfAccounts {
		if a.SystemRoleKey != "" {
			baseRoles[a.SystemRoleKey] = true
		}
	}

	integrationChoices := [][]string{{}, {IntegrationPackSAP}}
	for vcode, vp := range verticals {
		roles := map[string]bool{}
		for k, v := range baseRoles {
			roles[k] = v
		}
		for _, a := range vp.CoAOverlay {
			if a.SystemRoleKey != "" {
				roles[a.SystemRoleKey] = true
			}
		}
		for _, req := range CoreAccountingRoleKeys {
			if !roles[req] {
				t.Fatalf("AE x %s missing core role %s", vcode, req)
			}
		}
		if err := validateCoAOverlayAcyclic(ae.ChartOfAccounts, vp.CoAOverlay); err != nil {
			t.Fatalf("AE x %s overlay acyclic/resolve error: %v", vcode, err)
		}
		for _, choice := range integrationChoices {
			composed := composeModuleSet(vp.ModuleCodes, choice, integrations)
			hasSAP := choiceHasSAP(choice)
			for mod := range sapMods {
				if !hasSAP && composed[mod] {
					t.Fatalf("AE x %s integrations=%v leaks SAP module %s", vcode, choice, mod)
				}
				if hasSAP && !composed[mod] {
					t.Fatalf("AE x %s integrations=%v missing SAP module %s", vcode, choice, mod)
				}
			}
		}
	}
}

func TestExpansionPlaybook_DocExists(t *testing.T) {
	_, thisFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("runtime.Caller failed")
	}
	// this file: <repo>/packages/core/tenantcatalog/expansion_playbook_test.go
	repoRoot := filepath.Clean(filepath.Join(filepath.Dir(thisFile), "..", "..", ".."))
	doc := filepath.Join(repoRoot, "docs", "MULTI_COUNTRY_PLAYBOOK.md")
	b, err := os.ReadFile(doc)
	if err != nil {
		t.Fatalf("expected playbook at %s: %v", doc, err)
	}
	required := []string{
		"LocalePack",
		"system_role_key",
		"tenant_fiscal_config",
		"payment.GatewayAdapter",
		"fiscal.RegimeAdapter",
		"go generate ./tenantcatalog/...",
		"nastecsol",
	}
	for _, needle := range required {
		if !contains(string(b), needle) {
			t.Fatalf("playbook missing required checklist token %q", needle)
		}
	}
}

func contains(s, needle string) bool {
	return len(needle) == 0 || (len(s) >= len(needle) && indexOf(s, needle) >= 0)
}

func indexOf(s, needle string) int {
	// small helper to avoid importing strings in this test file only for Contains
outer:
	for i := 0; i+len(needle) <= len(s); i++ {
		for j := 0; j < len(needle); j++ {
			if s[i+j] != needle[j] {
				continue outer
			}
		}
		return i
	}
	return -1
}
