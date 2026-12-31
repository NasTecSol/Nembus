package tenantprovision

import (
	"testing"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
)

func fullPopulatedState(locale tenantcatalog.LocalePack) PackTenantState {
	st := *newPackTenantState()
	st.OrganizationID = 1
	st.CountryCode = locale.CountryCode
	st.LocalePackVersion = LatestLocalePackVersion
	st.LocalePackContentHash = LocalePackContentHash(locale)
	for i, acc := range locale.ChartOfAccounts {
		st.Accounts[acc.Code] = PackRowState{
			ID:            int32(i + 1),
			Code:          acc.Code,
			SystemRoleKey: acc.SystemRoleKey,
			NameAR:        labelAR(acc.Labels),
			Labels:        acc.Labels,
			ContentHash:   tenantcatalog.ContentHash(acc),
		}
	}
	for i, tc := range locale.TaxCategories {
		st.TaxCategories[tc.Code] = PackRowState{
			ID:             int32(i + 1),
			Code:           tc.Code,
			GLRoleKey:      tc.GLRoleKey,
			ComplianceCode: tc.ComplianceCode,
			TaxRate:        tc.TaxRate,
			IsInclusive:    tc.IsInclusive,
			ContentHash:    tenantcatalog.ContentHash(tc),
		}
		if len(tc.Components) > 0 {
			st.TaxComponents[tc.Code] = map[string]PackRowState{}
			for _, comp := range tc.Components {
				st.TaxComponents[tc.Code][comp.Code] = PackRowState{
					Code:           comp.Code,
					GLRoleKey:      comp.GLRoleKey,
					ComplianceCode: comp.ComplianceCode,
				}
			}
		}
	}
	for i, pm := range locale.PaymentMethods {
		st.PaymentMethods[pm.Code] = PackRowState{
			ID:          int32(i + 1),
			Code:        pm.Code,
			MethodKind:  pm.MethodKind,
			IsEnabled:   PaymentMethodDefaultEnabled(pm),
			ContentHash: tenantcatalog.ContentHash(pm),
		}
	}
	return st
}

func TestLatestLocalePackSnapshotIncludesSAAndPK(t *testing.T) {
	for _, code := range []string{"SA", "PK"} {
		lp, ok := LatestLocalePackSnapshot(code)
		if !ok {
			t.Fatalf("expected locale pack %s in master release snapshot", code)
		}
		if lp.Code != code || len(lp.ChartOfAccounts) == 0 || len(lp.TaxCategories) == 0 || len(lp.PaymentMethods) == 0 {
			t.Fatalf("locale pack %s incomplete: %+v", code, lp)
		}
		if LocalePackContentHash(lp) == "" {
			t.Fatalf("locale pack %s content hash empty", code)
		}
	}
	if _, ok := LatestLocalePackSnapshot("XX"); ok {
		t.Fatalf("expected unknown locale pack to be rejected")
	}
}

func TestBuildPackUpgradePlanDetectsAddedRows(t *testing.T) {
	locale, _ := LatestLocalePackSnapshot("SA")
	state := *newPackTenantState()
	state.OrganizationID = 7
	state.CountryCode = "SA"

	plan := BuildPackUpgradePlan(locale, state)
	if plan.UpToDate {
		t.Fatalf("empty tenant state must not be up to date")
	}
	if plan.LatestVersion != LatestLocalePackVersion || plan.CurrentVersion != "" {
		t.Fatalf("unexpected version fields: %+v", plan)
	}
	if len(plan.AddedAccounts) != len(locale.ChartOfAccounts) {
		t.Fatalf("expected %d added accounts, got %d", len(locale.ChartOfAccounts), len(plan.AddedAccounts))
	}
	for _, acc := range plan.AddedAccounts {
		if acc.SystemRoleKey == "" && acc.ParentCode != "" {
			t.Fatalf("child account %s should carry role key or be parentless", acc.Code)
		}
		if acc.Labels["en"] == "" || acc.Labels["ar"] == "" {
			t.Fatalf("added account %s missing multilingual labels: %+v", acc.Code, acc.Labels)
		}
	}
	if len(plan.AddedTaxCategories) != len(locale.TaxCategories) {
		t.Fatalf("expected %d added tax categories, got %d", len(locale.TaxCategories), len(plan.AddedTaxCategories))
	}
	if len(plan.AddedPaymentMethods) != len(locale.PaymentMethods) {
		t.Fatalf("expected %d added payment methods, got %d", len(locale.PaymentMethods), len(plan.AddedPaymentMethods))
	}
	if len(plan.SkippedCustomized) != 0 || len(plan.PreservedHistorical) != 0 {
		t.Fatalf("expected no skips for empty state, got %+v / %+v", plan.SkippedCustomized, plan.PreservedHistorical)
	}
}

func TestPaymentMethodDefaultEnabledLocaleAware(t *testing.T) {
	// C4-FINDING-ENABLED-PAYMENT-METHODS: locale-appropriate payment methods must be
	// enabled by default (idempotent seed). Gateways remain method_kind=gateway but
	// are enabled for demo/ops when the locale pack marks them IsEnabledByDefault.
	pk, _ := LatestLocalePackSnapshot("PK")
	for _, code := range []string{"CASH", "CARD", "JAZZCASH", "EASYPAISA", "RAAST", "IBFT"} {
		found := false
		for _, pm := range pk.PaymentMethods {
			if pm.Code == code {
				found = true
				if !PaymentMethodDefaultEnabled(pm) {
					t.Fatalf("PK payment method %s must be enabled by default", code)
				}
			}
		}
		if !found {
			t.Fatalf("PK missing payment method %s", code)
		}
	}
	sa, _ := LatestLocalePackSnapshot("SA")
	for _, code := range []string{"CASH", "CARD", "MADA", "STCPAY", "SARIE", "TABBY", "TAMARA"} {
		found := false
		for _, pm := range sa.PaymentMethods {
			if pm.Code == code {
				found = true
				if !PaymentMethodDefaultEnabled(pm) {
					t.Fatalf("SA payment method %s must be enabled by default", code)
				}
			}
		}
		if !found {
			t.Fatalf("SA missing payment method %s", code)
		}
	}
}

func TestBuildPackUpgradePlanPreservesCustomizedAndHistoricalRates(t *testing.T) {
	locale, _ := LatestLocalePackSnapshot("PK")
	state := fullPopulatedState(locale)

	// Mark one account + one stacked tax category customized.
	acc := state.Accounts["1010"]
	acc.IsCustomized = true
	state.Accounts["1010"] = acc
	stacked := state.TaxCategories["ST18_FT4"]
	stacked.IsCustomized = true
	state.TaxCategories["ST18_FT4"] = stacked

	// Historical rate preservation: existing ST18 tax rate differs from template.
	st18 := state.TaxCategories["ST18"]
	st18.TaxRate = 17.0
	state.TaxCategories["ST18"] = st18

	plan := BuildPackUpgradePlan(locale, state)
	if len(plan.AddedAccounts) != 0 || len(plan.AddedTaxCategories) != 0 || len(plan.AddedPaymentMethods) != 0 {
		t.Fatalf("expected no additions for fully populated state, got %+v", plan)
	}
	foundCustAcc, foundCustTax := false, false
	for _, s := range plan.SkippedCustomized {
		if s.Kind == "account" && s.Code == "1010" && s.Reason == "is_customized" {
			foundCustAcc = true
		}
		if s.Kind == "tax_category" && s.Code == "ST18_FT4" && s.Reason == "is_customized" {
			foundCustTax = true
		}
	}
	if !foundCustAcc || !foundCustTax {
		t.Fatalf("expected customized rows to be skipped, got %+v", plan.SkippedCustomized)
	}
	foundHistorical := false
	for _, p := range plan.PreservedHistorical {
		if p.Kind == "tax_category" && p.Code == "ST18" && p.Reason == "historical_rate_preserved" {
			foundHistorical = true
		}
	}
	if !foundHistorical {
		t.Fatalf("expected ST18 historical rate to be preserved, got %+v", plan.PreservedHistorical)
	}
	if plan.UpToDate {
		t.Fatalf("plan with preserved historical rates must not be up to date")
	}
}

func TestBuildPackUpgradePlanAddsMissingStackedComponentsOnMatchingCategory(t *testing.T) {
	locale, _ := LatestLocalePackSnapshot("PK")
	state := fullPopulatedState(locale)
	// Remove the FT4 component from the non-customized stacked ST18_FT4 category.
	delete(state.TaxComponents["ST18_FT4"], "FT4")

	plan := BuildPackUpgradePlan(locale, state)
	if len(plan.AddedTaxComponents) != 1 {
		t.Fatalf("expected exactly 1 added tax component, got %+v", plan.AddedTaxComponents)
	}
	add := plan.AddedTaxComponents[0]
	if add.TaxCode != "ST18_FT4" || add.Component.Code != "FT4" || add.Component.GLRoleKey != "further_tax_payable" {
		t.Fatalf("unexpected added component: %+v", add)
	}
}

func TestBuildPackUpgradePlanSAPStrictlyOptIn(t *testing.T) {
	locale, _ := LatestLocalePackSnapshot("SA")
	state := fullPopulatedState(locale)

	// Non-SAP tenant: no SAP sync scopes or SAP policies are ever added.
	plan := BuildPackUpgradePlan(locale, state)
	if len(plan.AddedSAPSyncScopes) != 0 || len(plan.AddedSAPPolicies) != 0 {
		t.Fatalf("non-SAP tenant must not receive SAP additions: %+v / %+v", plan.AddedSAPSyncScopes, plan.AddedSAPPolicies)
	}
	if plan.SAPEntitled {
		t.Fatalf("SAPEntitled must be false for non-SAP state")
	}

	// SAP-entitled tenant: missing sync scopes + SAP policy definitions are planned.
	state.SAPEntitled = true
	plan = BuildPackUpgradePlan(locale, state)
	if len(plan.AddedSAPSyncScopes) != len(SAPDefaultSyncScopes()) {
		t.Fatalf("expected %d SAP sync scopes, got %d", len(SAPDefaultSyncScopes()), len(plan.AddedSAPSyncScopes))
	}
	if len(plan.AddedSAPPolicies) != len(tenantcatalog.SAPPolicyDefinitions()) {
		t.Fatalf("expected %d SAP policy definitions, got %d", len(tenantcatalog.SAPPolicyDefinitions()), len(plan.AddedSAPPolicies))
	}
	for _, pd := range plan.AddedSAPPolicies {
		if pd.Key != "sap.sync_enabled" {
			t.Fatalf("unexpected SAP policy definition %s", pd.Key)
		}
	}
}

func TestBuildPackUpgradePlanUpToDate(t *testing.T) {
	locale, _ := LatestLocalePackSnapshot("PK")
	state := fullPopulatedState(locale)
	plan := BuildPackUpgradePlan(locale, state)
	if !plan.UpToDate {
		t.Fatalf("expected up-to-date plan, got additions=%d/%d/%d backfill=%d/%d preserved=%d",
			len(plan.AddedAccounts), len(plan.AddedTaxCategories), len(plan.AddedPaymentMethods),
			len(plan.BackfillAccounts), len(plan.BackfillTaxCategories), len(plan.PreservedHistorical))
	}
}

func TestBuildPackUpgradePlanBackfillsMissingAccountProvenance(t *testing.T) {
	locale, _ := LatestLocalePackSnapshot("SA")
	state := fullPopulatedState(locale)
	// Simulate a legacy row with no role key / labels.
	acc := state.Accounts["2100"]
	acc.SystemRoleKey = ""
	acc.NameAR = ""
	acc.Labels = nil
	state.Accounts["2100"] = acc
	state.LocalePackContentHash = ""

	plan := BuildPackUpgradePlan(locale, state)
	found := false
	for _, code := range plan.BackfillAccounts {
		if code == "2100" {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected account 2100 to be scheduled for provenance backfill, got %+v", plan.BackfillAccounts)
	}
	if plan.UpToDate {
		t.Fatalf("plan with pending backfill must not be up to date")
	}
}

func TestSAPDefaultSyncScopesUniqueAndValid(t *testing.T) {
	seen := map[string]bool{}
	validDir := map[string]bool{"sap_to_nembus": true, "nembus_to_sap": true, "bidirectional": true, "disabled": true}
	validMode := map[string]bool{"staging": true, "auto_post": true}
	validQuarantine := map[string]bool{"quarantine_on_error": true, "reject": true, "allow": true}
	for _, sc := range SAPDefaultSyncScopes() {
		if sc.Domain == "" || seen[sc.Domain] {
			t.Fatalf("invalid or duplicate SAP sync scope domain %q", sc.Domain)
		}
		seen[sc.Domain] = true
		if !validDir[sc.Direction] || !validMode[sc.Mode] || !validQuarantine[sc.QuarantinePolicy] {
			t.Fatalf("invalid SAP sync scope template %+v", sc)
		}
	}
}

func TestPackUpgradePlanShape(t *testing.T) {
	locale, _ := LatestLocalePackSnapshot("SA")
	plan := BuildPackUpgradePlan(locale, PackTenantState{OrganizationID: 3, CountryCode: "SA"})
	if plan.LocalePackCode != "SA" || plan.CountryCode != "SA" || plan.OrganizationID != 3 {
		t.Fatalf("unexpected plan identity fields: %+v", plan)
	}
	if plan.AddedAccounts == nil || plan.AddedTaxCategories == nil || plan.AddedPaymentMethods == nil ||
		plan.SkippedCustomized == nil || plan.PreservedHistorical == nil {
		t.Fatalf("plan slices must be non-nil for stable JSON")
	}
}

func TestPackUpgradeOptInIntegrationActivation(t *testing.T) {
	locale, _ := LatestLocalePackSnapshot("SA")
	state := fullPopulatedState(locale)
	state.OrganizationID = 5

	// No request => nothing activated, and no integration artifacts planned.
	basePlan := BuildPackUpgradePlan(locale, state)
	if len(basePlan.AddedIntegrations) != 0 || len(basePlan.AddedPolicies) != 0 || len(basePlan.AddedSAPSyncScopes) != 0 {
		t.Fatalf("unexpected integration artifacts without opt-in: %+v", basePlan)
	}
	if !basePlan.UpToDate {
		t.Fatalf("fully populated state must be up to date, got %+v", basePlan)
	}

	// Request zatca only => only zatca policy activated, non-SAP.
	zatcaPlan := BuildPackUpgradePlan(locale, state, "zatca")
	if len(zatcaPlan.AddedIntegrations) != 1 || zatcaPlan.AddedIntegrations[0] != "zatca" {
		t.Fatalf("expected only zatca activated, got %+v", zatcaPlan.AddedIntegrations)
	}
	if zatcaPlan.SAPEntitled || len(zatcaPlan.AddedSAPSyncScopes) != 0 || len(zatcaPlan.AddedSAPPolicies) != 0 {
		t.Fatalf("zatca activation must not grant SAP artifacts: %+v", zatcaPlan)
	}
	foundZatcaPolicy := false
	for _, pd := range zatcaPlan.AddedPolicies {
		if pd.Key == "zatca.reporting_mode" {
			foundZatcaPolicy = true
		}
		if pd.Domain == "fbr" || pd.Domain == "sap" {
			t.Fatalf("unexpected policy %q in zatca-only activation", pd.Key)
		}
	}
	if !foundZatcaPolicy {
		t.Fatalf("zatca activation missing zatca.reporting_mode policy: %+v", zatcaPlan.AddedPolicies)
	}
	if zatcaPlan.UpToDate {
		t.Fatalf("plan with pending integration activation must not be up to date")
	}

	// Request fbr only => fbr policies, zero zatca/sap.
	fbrPlan := BuildPackUpgradePlan(locale, state, "fbr")
	if len(fbrPlan.AddedIntegrations) != 1 || fbrPlan.AddedIntegrations[0] != "fbr" {
		t.Fatalf("expected only fbr activated, got %+v", fbrPlan.AddedIntegrations)
	}
	for _, pd := range fbrPlan.AddedPolicies {
		if pd.Domain != "fbr" {
			t.Fatalf("unexpected non-fbr policy %q in fbr-only activation", pd.Key)
		}
	}

	// Request sap => SAP sync scopes + SAP policies only.
	sapPlan := BuildPackUpgradePlan(locale, state, "sap")
	if len(sapPlan.AddedIntegrations) != 1 || sapPlan.AddedIntegrations[0] != "sap" || !sapPlan.SAPEntitled {
		t.Fatalf("expected sap activation, got %+v", sapPlan)
	}
	if len(sapPlan.AddedSAPSyncScopes) == 0 {
		t.Fatalf("sap activation must plan sync scopes")
	}
	for _, pd := range sapPlan.AddedPolicies {
		if pd.Domain != "sap" {
			t.Fatalf("unexpected non-sap policy %q in sap-only activation", pd.Key)
		}
	}

	// Activation is additive: already enabled packs are preserved and never disabled.
	state.EnabledIntegrations = []string{"zatca"}
	keepPlan := BuildPackUpgradePlan(locale, state)
	if len(keepPlan.AddedIntegrations) != 0 || !HasIntegration(keepPlan.CurrentIntegrations, "zatca") {
		t.Fatalf("existing integration pack must be preserved: %+v", keepPlan)
	}
	if HasIntegration(keepPlan.CurrentIntegrations, "sap") || HasIntegration(keepPlan.CurrentIntegrations, "fbr") {
		t.Fatalf("unrequested packs must not be enabled: %+v", keepPlan.CurrentIntegrations)
	}
}

func TestValidateRequestedIntegrationsRejectsUnknown(t *testing.T) {
	if _, err := validateRequestedIntegrations([]string{"zatca", "fbr"}); err != nil {
		t.Fatalf("expected valid packs: %v", err)
	}
	if _, err := validateRequestedIntegrations([]string{"storefront"}); err == nil {
		t.Fatalf("expected unknown integration pack rejected")
	}
}
