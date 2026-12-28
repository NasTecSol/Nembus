package tenantcatalog

import (
	"fmt"
	"testing"
)

func TestLocalePackCoreRoleKeysPresent(t *testing.T) {
	for code, lp := range LocalePacks() {
		seen := map[string]bool{}
		for _, a := range lp.ChartOfAccounts {
			if a.SystemRoleKey != "" {
				seen[a.SystemRoleKey] = true
			}
		}
		for _, req := range CoreAccountingRoleKeys {
			if !seen[req] {
				t.Fatalf("locale %s missing mandatory core accounting role key %q", code, req)
			}
		}
	}
}

func TestLocalePackCoAAcyclicAndParentsResolve(t *testing.T) {
	for code, lp := range LocalePacks() {
		byCode := map[string]LocaleChartOfAccount{}
		for _, a := range lp.ChartOfAccounts {
			if a.Code == "" {
				t.Fatalf("locale %s has account with empty code (key=%s)", code, a.Key)
			}
			if _, dup := byCode[a.Code]; dup {
				t.Fatalf("locale %s duplicate CoA code %s", code, a.Code)
			}
			byCode[a.Code] = a
		}
		for _, a := range lp.ChartOfAccounts {
			// walk parent chain
			seen := map[string]bool{}
			cur := a
			for cur.ParentCode != "" {
				if seen[cur.Code] {
					t.Fatalf("locale %s CoA cycle detected at %s", code, cur.Code)
				}
				seen[cur.Code] = true
				parent, ok := byCode[cur.ParentCode]
				if !ok {
					t.Fatalf("locale %s account %s references missing parent %s", code, cur.Code, cur.ParentCode)
				}
				cur = parent
			}
		}
	}
}

func TestLocalePackTaxAndPaymentRoleResolution(t *testing.T) {
	for code, lp := range LocalePacks() {
		roles := map[string]bool{}
		for _, a := range lp.ChartOfAccounts {
			if a.SystemRoleKey != "" {
				roles[a.SystemRoleKey] = true
			}
		}
		for _, tax := range lp.TaxCategories {
			if len(tax.Components) == 0 {
				if tax.GLRoleKey == "" {
					t.Fatalf("locale %s tax %s missing gl_role_key", code, tax.Code)
				}
				if !roles[tax.GLRoleKey] {
					t.Fatalf("locale %s tax %s references unresolved gl_role_key %s", code, tax.Code, tax.GLRoleKey)
				}
			} else {
				// stacked: components must resolve; top-level gl_role_key optional
				if tax.GLRoleKey != "" && !roles[tax.GLRoleKey] {
					t.Fatalf("locale %s tax %s references unresolved top-level gl_role_key %s", code, tax.Code, tax.GLRoleKey)
				}
				seenComp := map[string]bool{}
				for _, c := range tax.Components {
					if c.Code == "" {
						t.Fatalf("locale %s tax %s has component with empty code", code, tax.Code)
					}
					if seenComp[c.Code] {
						// allow same code name? no, should be unique within group
						t.Fatalf("locale %s tax %s duplicate component code %s", code, tax.Code, c.Code)
					}
					seenComp[c.Code] = true
					if c.GLRoleKey == "" {
						t.Fatalf("locale %s tax %s component %s missing gl_role_key", code, tax.Code, c.Code)
					}
					if !roles[c.GLRoleKey] {
						t.Fatalf("locale %s tax %s component %s unresolved gl_role_key %s", code, tax.Code, c.Code, c.GLRoleKey)
					}
					if c.Rate < 0 {
						t.Fatalf("locale %s tax %s component %s negative rate", code, tax.Code, c.Code)
					}
				}
			}
		}
		for _, pm := range lp.PaymentMethods {
			if pm.ClearingGLRoleKey == "" {
				t.Fatalf("locale %s payment method %s missing clearing_gl_role_key", code, pm.Code)
			}
			if !roles[pm.ClearingGLRoleKey] {
				t.Fatalf("locale %s payment method %s unresolved clearing_gl_role_key %s", code, pm.Code, pm.ClearingGLRoleKey)
			}
		}
	}
}

func TestLocalePackTaxHierarchyAcyclic(t *testing.T) {
	// Current model has no parent-child tax graph; components are flat parallel.
	// Assert no component self-reference / duplicates and rates sum sanity.
	for code, lp := range LocalePacks() {
		for _, tax := range lp.TaxCategories {
			if len(tax.Components) == 0 {
				continue
			}
			sum := 0.0
			for _, c := range tax.Components {
				sum += c.Rate
			}
			// allow small float drift; headline rate should match sum for stacked group
			if diff := sum - tax.TaxRate; diff > 0.001 || diff < -0.001 {
				t.Fatalf("locale %s tax %s component sum %.2f != headline %.2f", code, tax.Code, sum, tax.TaxRate)
			}
		}
	}
}

func TestPackMatrixLocaleVerticalIntegration_NoSAPLeakOnNonSAP(t *testing.T) {
	locales := LocalePacks()
	verticals := VerticalProfiles()
	integrations := IntegrationPacks()
	if len(locales) == 0 || len(verticals) == 0 || len(integrations) == 0 {
		t.Fatal("expected non-empty locale/vertical/integration registries")
	}
	sapPack, ok := integrations[IntegrationPackSAP]
	if !ok {
		t.Fatal("missing SAP integration pack")
	}
	sapMods := map[string]bool{}
	for _, m := range sapPack.ModuleCodes {
		sapMods[m] = true
	}

	// matrix: every locale x every vertical x {none, sap}
	integrationChoices := [][]string{{}, {IntegrationPackSAP}}
	for lcode, lp := range locales {
		// precompute role set (locale + overlay will be checked per vertical)
		baseRoles := map[string]bool{}
		for _, a := range lp.ChartOfAccounts {
			if a.SystemRoleKey != "" {
				baseRoles[a.SystemRoleKey] = true
			}
		}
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
					t.Fatalf("combo locale=%s vertical=%s missing core role %s", lcode, vcode, req)
				}
			}
			// overlays must not break role resolution / hierarchy
			if err := validateCoAOverlayAcyclic(lp.ChartOfAccounts, vp.CoAOverlay); err != nil {
				t.Fatalf("combo locale=%s vertical=%s overlay acyclic/resolve error: %v", lcode, vcode, err)
			}

			for _, choice := range integrationChoices {
				composed := composeModuleSet(vp.ModuleCodes, choice, integrations)
				hasSAP := choiceHasSAP(choice)
				for mod := range sapMods {
					if !hasSAP && composed[mod] {
						t.Fatalf("combo locale=%s vertical=%s integrations=%v leaks SAP module %s", lcode, vcode, choice, mod)
					}
					if hasSAP && !composed[mod] {
						t.Fatalf("combo locale=%s vertical=%s integrations=%v missing SAP module %s", lcode, vcode, choice, mod)
					}
				}
				_ = lp // locale participates in the matrix dimension
			}
		}
	}
}

func choiceHasSAP(choice []string) bool {
	for _, c := range choice {
		if c == IntegrationPackSAP {
			return true
		}
	}
	return false
}

func composeModuleSet(verticalModules []string, integrationCodes []string, packs map[string]IntegrationPack) map[string]bool {
	out := map[string]bool{}
	for _, m := range verticalModules {
		out[m] = true
	}
	for _, code := range integrationCodes {
		p, ok := packs[code]
		if !ok {
			continue
		}
		for _, m := range p.ModuleCodes {
			out[m] = true
		}
	}
	return out
}

func validateCoAOverlayAcyclic(base []LocaleChartOfAccount, overlay []LocaleChartOfAccount) error {
	byCode := map[string]LocaleChartOfAccount{}
	for _, a := range base {
		byCode[a.Code] = a
	}
	for _, a := range overlay {
		if a.Code == "" {
			return fmt.Errorf("overlay account missing code key=%s", a.Key)
		}
		if _, exists := byCode[a.Code]; exists {
			return fmt.Errorf("overlay account code duplicates base/overlay code %s", a.Code)
		}
		byCode[a.Code] = a
	}
	// overlays may reference parent by code or by role key attachment (ParentCode empty is allowed)
	for _, a := range overlay {
		if a.ParentCode == "" {
			continue
		}
		if _, ok := byCode[a.ParentCode]; !ok {
			return fmt.Errorf("overlay account %s references missing parent code %s", a.Code, a.ParentCode)
		}
		// walk
		seen := map[string]bool{}
		cur := a
		for cur.ParentCode != "" {
			if seen[cur.Code] {
				return fmt.Errorf("cycle at %s", cur.Code)
			}
			seen[cur.Code] = true
			parent, ok := byCode[cur.ParentCode]
			if !ok {
				return fmt.Errorf("missing parent %s", cur.ParentCode)
			}
			cur = parent
		}
	}
	return nil
}


func TestLocalePackFiscalConfigAndPaymentMethodKinds(t *testing.T) {
	for code, lp := range LocalePacks() {
		if lp.FiscalRegime == "" {
			t.Fatalf("locale %s missing fiscal_regime", code)
		}
		if len(lp.FiscalConfig) == 0 {
			t.Fatalf("locale %s missing fiscal_config", code)
		}
		if lp.CountryCode == "" || lp.Currency == "" || lp.Timezone == "" {
			t.Fatalf("locale %s missing country/currency/timezone metadata", code)
		}
		if lp.FiscalYearStartMonth < 1 || lp.FiscalYearStartMonth > 12 {
			t.Fatalf("locale %s invalid fiscal_year_start_month %d", code, lp.FiscalYearStartMonth)
		}
		seenPM := map[string]bool{}
		for _, pm := range lp.PaymentMethods {
			if pm.Code == "" || pm.Name == "" {
				t.Fatalf("locale %s payment method missing code/name", code)
			}
			if seenPM[pm.Code] {
				t.Fatalf("locale %s duplicate payment method code %s", code, pm.Code)
			}
			seenPM[pm.Code] = true
			if pm.MethodKind != "instrument" && pm.MethodKind != "gateway" {
				t.Fatalf("locale %s payment method %s invalid method_kind %q", code, pm.Code, pm.MethodKind)
			}
			if pm.MethodKind == "gateway" && !pm.GatewayDisabledByDefault {
				t.Fatalf("locale %s gateway payment method %s must be disabled by default", code, pm.Code)
			}
			if pm.MethodKind == "instrument" && !pm.IsEnabledByDefault {
				t.Fatalf("locale %s instrument payment method %s should be enabled by default", code, pm.Code)
			}
		}
	}
}

func TestVerticalOverlayParentRoleKeysResolve(t *testing.T) {
	for lcode, lp := range LocalePacks() {
		baseRoles := map[string]bool{}
		for _, a := range lp.ChartOfAccounts {
			if a.SystemRoleKey != "" {
				baseRoles[a.SystemRoleKey] = true
			}
		}
		for vcode, vp := range VerticalProfiles() {
			for _, ov := range vp.CoAOverlay {
				if ov.SystemRoleKey == "" {
					t.Fatalf("locale=%s vertical=%s overlay %s missing system_role_key", lcode, vcode, ov.Key)
				}
				if ov.ParentSystemRoleKey == "" {
					t.Fatalf("locale=%s vertical=%s overlay %s missing parent_system_role_key (must attach to standard parent role)", lcode, vcode, ov.Key)
				}
				if !baseRoles[ov.ParentSystemRoleKey] {
					t.Fatalf("locale=%s vertical=%s overlay %s references unknown parent_system_role_key %s", lcode, vcode, ov.Key, ov.ParentSystemRoleKey)
				}
			}
		}
	}
}

func TestSAAndPKPackCompleteness(t *testing.T) {
	sa, ok := LocalePacks()["SA"]
	if !ok { t.Fatal("missing SA pack") }
	pk, ok := LocalePacks()["PK"]
	if !ok { t.Fatal("missing PK pack") }

	// SA: ZATCA codes + exemption reasons
	saCodes := map[string]LocaleTaxCategory{}
	for _, tc := range sa.TaxCategories { saCodes[tc.Code] = tc }
	for _, code := range []string{"S", "Z", "E", "O"} {
		tc, exists := saCodes[code]
		if !exists { t.Fatalf("SA missing tax code %s", code) }
		if (code == "Z" || code == "E" || code == "O") && tc.ExemptionReason == "" {
			t.Fatalf("SA tax %s missing exemption reason", code)
		}
	}
	// SA: required statutory role keys
	saRoles := map[string]bool{}
	for _, a := range sa.ChartOfAccounts { saRoles[a.SystemRoleKey] = true }
	for _, rk := range []string{"zakat_payable", "gosi_payable", "eosb_payable"} {
		if !saRoles[rk] { t.Fatalf("SA missing statutory role key %s", rk) }
	}
	// SA: key payment methods
	saPM := map[string]bool{}
	for _, pm := range sa.PaymentMethods { saPM[pm.Code] = true }
	for _, code := range []string{"CASH", "MADA", "STCPAY", "SARIE", "TABBY", "TAMARA"} {
		if !saPM[code] { t.Fatalf("SA missing payment method %s", code) }
	}

	// PK: FBR / provincial / WHT / EOBI / SESSI-PESSI
	pkRoles := map[string]bool{}
	for _, a := range pk.ChartOfAccounts { pkRoles[a.SystemRoleKey] = true }
	for _, rk := range []string{"further_tax_payable", "wht_payable", "provincial_sales_tax_payable", "eobi_payable", "sessi_pessi_payable"} {
		if !pkRoles[rk] { t.Fatalf("PK missing statutory role key %s", rk) }
	}
	// PK: stacked tax groups present
	pkCodes := map[string]LocaleTaxCategory{}
	for _, tc := range pk.TaxCategories { pkCodes[tc.Code] = tc }
	for _, code := range []string{"ST18", "ST18_FT4", "ST18_WHT4"} {
		tc, exists := pkCodes[code]
		if !exists { t.Fatalf("PK missing tax code %s", code) }
		if (code == "ST18_FT4" || code == "ST18_WHT4") && len(tc.Components) != 2 {
			t.Fatalf("PK stacked tax %s must have 2 parallel components", code)
		}
	}
	// PK: key payment methods
	pkPM := map[string]bool{}
	for _, pm := range pk.PaymentMethods { pkPM[pm.Code] = true }
	for _, code := range []string{"CASH", "RAAST", "IBFT", "JAZZCASH", "EASYPAISA", "CARD"} {
		if !pkPM[code] { t.Fatalf("PK missing payment method %s", code) }
	}
}
func TestReleaseSnapshotIncludesPacks(t *testing.T) {
	s := BuildReleaseSnapshot()
	if s.SchemaVersion < 2 {
		t.Fatalf("expected schema_version >=2, got %d", s.SchemaVersion)
	}
	if len(s.LocalePacks) != 3 {
		t.Fatalf("expected 3 locale packs (SA,PK,AE), got %d", len(s.LocalePacks))
	}
	for _, code := range []string{"SA", "PK", "AE"} {
		if _, ok := s.LocalePacks[code]; !ok {
			t.Fatalf("missing %s locale pack in snapshot", code)
		}
	}
	if _, ok := s.IntegrationPacks[IntegrationPackSAP]; !ok {
		t.Fatal("missing SAP integration pack in snapshot")
	}
	if len(s.VerticalProfiles) == 0 {
		t.Fatal("missing vertical profiles in snapshot")
	}
}

func TestNonSAPProfilesDoNotContainSAPModule(t *testing.T) {
	sapMods := map[string]bool{}
	for _, c := range SAPModuleCodes() {
		sapMods[c] = true
	}
	for code, p := range Profiles {
		for _, m := range p.ModuleCodes {
			if sapMods[m] {
				t.Fatalf("profile %s must not include SAP-owned module %s (SAP is opt-in IntegrationPack)", code, m)
			}
		}
	}
}
