package tenantcatalog

import (
	"strings"
	"testing"
)

func isIntegrationIdentifier(id string) bool {
	lower := strings.ToLower(id)
	return strings.HasPrefix(lower, "zatca.") || strings.HasPrefix(lower, "fbr.") ||
		strings.HasPrefix(lower, "sap.") || strings.Contains(lower, "zatca") ||
		strings.Contains(lower, "fbr") || strings.Contains(lower, "sap")
}

func integrationPacksUsedByBundle(dd DomainBundle) map[string]bool {
	used := map[string]bool{}
	for _, pol := range dd.PolicyDefinitions {
		if pack, ok := IntegrationPackForPermissionCode(pol.Domain + ":view"); ok && (pol.Domain == pack) {
			used[pack] = true
		}
		switch pol.Domain {
		case "zatca", "fbr", "sap":
			used[pol.Domain] = true
		}
	}
	for _, ap := range dd.ApprovalPolicies {
		switch ap.Domain {
		case "zatca", "fbr", "sap", "sap_invoice":
			if ap.Domain == "sap_invoice" {
				used[IntegrationPackSAP] = true
			} else {
				used[ap.Domain] = true
			}
		}
	}
	for _, evt := range dd.NotificationEventTypes {
		for _, pack := range IntegrationPackOrder() {
			if evt.Category == pack || strings.HasPrefix(evt.ID, pack+".") {
				used[pack] = true
			}
		}
	}
	for _, tpl := range dd.NotificationTemplates {
		for _, pack := range IntegrationPackOrder() {
			if strings.HasPrefix(tpl.EventTypeID, pack+".") || strings.Contains(tpl.Key, pack) {
				used[pack] = true
			}
		}
	}
	for _, nr := range dd.NotificationRules {
		for _, pack := range IntegrationPackOrder() {
			if strings.HasPrefix(nr.EventTypeID, pack+".") || strings.Contains(nr.Key, pack) {
				used[pack] = true
			}
		}
	}
	for _, rt := range dd.RoleTemplates {
		for _, perm := range rt.Permissions {
			if pack, ok := IntegrationPackForPermissionCode(perm); ok {
				used[pack] = true
			}
		}
	}
	return used
}

// TestZeroIntegrationLeakWhenDisabled is the M2 isolation gate: with no
// IntegrationPack enabled, every profile in the catalog must have zero
// zatca/fbr/sap modules, permissions, policies, approvals, events, templates,
// rules, or integration metadata enabled.
func TestZeroIntegrationLeakWhenDisabled(t *testing.T) {
	integrationModules := map[string]bool{}
	for _, m := range IntegrationModuleCodes() {
		integrationModules[m] = true
	}
	for code, p := range Profiles {
		// Profile declaration itself must not own integration modules.
		for _, m := range p.ModuleCodes {
			if integrationModules[m] {
				t.Fatalf("profile %s ModuleCodes includes integration module %s", code, m)
			}
		}
		// Metadata integration flags must all be false.
		raw, ok := p.Metadata["integrations"]
		if !ok {
			t.Fatalf("profile %s missing integrations metadata", code)
		}
		ints, ok := raw.(map[string]bool)
		if !ok {
			t.Fatalf("profile %s integrations metadata has unexpected type %T", code, raw)
		}
		for _, pack := range IntegrationPackOrder() {
			if ints[pack] {
				t.Fatalf("profile %s integration %s must be opt-in false by default", code, pack)
			}
		}

		// Filtered navigation must not include any integration module.
		for _, mod := range FilterGolden(code) {
			if integrationModules[mod.Code] {
				t.Fatalf("profile %s default FilterGolden leaks integration module %s", code, mod.Code)
			}
		}

		// Default domain bundle must contain zero integration artifacts.
		dd := DomainBundleForProfile(code)
		if used := integrationPacksUsedByBundle(dd); len(used) != 0 {
			t.Fatalf("profile %s default domain bundle leaks integration packs %v", code, used)
		}
		for _, pol := range dd.PolicyDefinitions {
			if isIntegrationIdentifier(pol.Key) || isIntegrationDomain(pol.Domain) {
				t.Fatalf("profile %s leaked policy definition %s (domain %s)", code, pol.Key, pol.Domain)
			}
		}
		for _, ap := range dd.ApprovalPolicies {
			if isIntegrationIdentifier(ap.Key) || isIntegrationDomain(ap.Domain) {
				t.Fatalf("profile %s leaked approval policy %s (domain %s)", code, ap.Key, ap.Domain)
			}
		}
		for _, evt := range dd.NotificationEventTypes {
			if isIntegrationIdentifier(evt.ID) || isIntegrationDomain(evt.Category) {
				t.Fatalf("profile %s leaked notification event %s (category %s)", code, evt.ID, evt.Category)
			}
		}
		for _, tpl := range dd.NotificationTemplates {
			if isIntegrationIdentifier(tpl.Key) || isIntegrationIdentifier(tpl.EventTypeID) {
				t.Fatalf("profile %s leaked notification template %s", code, tpl.Key)
			}
		}
		for _, nr := range dd.NotificationRules {
			if isIntegrationIdentifier(nr.Key) || isIntegrationIdentifier(nr.EventTypeID) {
				t.Fatalf("profile %s leaked notification rule %s", code, nr.Key)
			}
		}
		for _, rt := range dd.RoleTemplates {
			for _, perm := range rt.Permissions {
				if IsIntegrationPermissionCode(perm) {
					t.Fatalf("profile %s role %s leaked integration permission %s", code, rt.Code, perm)
				}
			}
		}
		for _, tc := range dd.TaxCategories {
			if tc.Code == "VAT15-INCL" {
				t.Fatalf("profile %s leaked ZATCA VAT15-INCL tax category without ZATCA pack", code)
			}
		}
	}
}

// TestIntegrationPackIsolationMatrix enables each pack individually and with
// all three enabled, asserting strict per-pack isolation across every profile.
func TestIntegrationPackIsolationMatrix(t *testing.T) {
	packArtifacts := map[string]func(DomainBundle) bool{
		IntegrationPackZATCA: func(dd DomainBundle) bool {
			for _, pol := range dd.PolicyDefinitions {
				if pol.Key == "zatca.reporting_mode" {
					return true
				}
			}
			return false
		},
		IntegrationPackFBR: func(dd DomainBundle) bool {
			for _, pol := range dd.PolicyDefinitions {
				if pol.Key == "fbr.reporting_mode" {
					return true
				}
			}
			return false
		},
		IntegrationPackSAP: func(dd DomainBundle) bool {
			for _, pol := range dd.PolicyDefinitions {
				if pol.Key == "sap.sync_enabled" {
					return true
				}
			}
			return false
		},
	}

	for code := range Profiles {
		for _, enabledPack := range IntegrationPackOrder() {
			dd := DomainBundleForProfileWithIntegrations(code, []string{enabledPack})
			used := integrationPacksUsedByBundle(dd)
			if len(used) != 1 || !used[enabledPack] {
				t.Fatalf("profile %s with %s enabled has integration artifacts %v, want only %s", code, enabledPack, used, enabledPack)
			}
			if !packArtifacts[enabledPack](dd) {
				t.Fatalf("profile %s with %s enabled missing expected pack policy definition", code, enabledPack)
			}

			// SAP-only artifacts appear only when SAP is enabled.
			var hasSAPApproval, hasSAPEvent, hasSAPRule bool
			for _, ap := range dd.ApprovalPolicies {
				if ap.Key == "approval.sap_invoice" {
					hasSAPApproval = true
				}
			}
			for _, evt := range dd.NotificationEventTypes {
				if evt.ID == "sap.quarantine" {
					hasSAPEvent = true
				}
			}
			for _, nr := range dd.NotificationRules {
				if nr.Key == "nrule.sap_quarantine" {
					hasSAPRule = true
				}
			}
			wantSAP := enabledPack == IntegrationPackSAP
			if hasSAPApproval != wantSAP || hasSAPEvent != wantSAP || hasSAPRule != wantSAP {
				t.Fatalf("profile %s pack=%s SAP artifacts approval=%v event=%v rule=%v, want %v",
					code, enabledPack, hasSAPApproval, hasSAPEvent, hasSAPRule, wantSAP)
			}

			// ZATCA-only tax category present only when ZATCA enabled.
			var hasVATIncl bool
			for _, tc := range dd.TaxCategories {
				if tc.Code == "VAT15-INCL" {
					hasVATIncl = true
				}
			}
			if hasVATIncl != (enabledPack == IntegrationPackZATCA) {
				t.Fatalf("profile %s pack=%s VAT15-INCL=%v", code, enabledPack, hasVATIncl)
			}

			// Golden navigation composes only the enabled pack module.
			mods := FilterGoldenWithIntegrations(code, []string{enabledPack})
			for _, m := range mods {
				if pack, ok := IntegrationPackForModule(m.Code); ok && pack != enabledPack {
					t.Fatalf("profile %s pack=%s FilterGoldenWithIntegrations leaks %s module %s", code, enabledPack, pack, m.Code)
				}
			}
			var sawEnabled bool
			for _, m := range mods {
				if pack, ok := IntegrationPackForModule(m.Code); ok && pack == enabledPack {
					sawEnabled = true
				}
			}
			if code == ProfileEnterprise && !sawEnabled {
				t.Fatalf("enterprise with %s enabled missing its integration module", enabledPack)
			}
		}

		// All three packs enabled composes every pack with no resolution errors.
		all := DomainBundleForProfileWithIntegrations(code, IntegrationPackOrder())
		used := integrationPacksUsedByBundle(all)
		for _, pack := range IntegrationPackOrder() {
			if !used[pack] {
				t.Fatalf("profile %s with all packs enabled missing %s artifacts", code, pack)
			}
		}
	}
}

func TestSAPOnlyArtifactsAreExplicit(t *testing.T) {
	if len(SAPPolicyDefinitions()) == 0 {
		t.Fatal("SAPPolicyDefinitions should not be empty")
	}
	if len(SAPApprovalPolicies()) == 0 {
		t.Fatal("SAPApprovalPolicies should not be empty")
	}
	if len(SAPNotificationEventTypes()) == 0 {
		t.Fatal("SAPNotificationEventTypes should not be empty")
	}
	if len(SAPNotificationTemplates()) == 0 {
		t.Fatal("SAPNotificationTemplates should not be empty")
	}
	if len(SAPNotificationRules()) == 0 {
		t.Fatal("SAPNotificationRules should not be empty")
	}
	if !IsSAPPermissionCode("sap:view") || !IsSAPPermissionCode("sap:access") {
		t.Fatal("expected sap permission codes to be recognized")
	}
	if IsSAPPermissionCode("sales:view") {
		t.Fatal("non-sap permission misclassified")
	}
	if !IsIntegrationModule("zatca") || !IsIntegrationModule("fbr") || !IsIntegrationModule("sap") {
		t.Fatal("expected zatca/fbr/sap modules to be classified as integration modules")
	}
	if IsIntegrationModule("sales") {
		t.Fatal("non-integration module misclassified")
	}
}

// TestAllRoleAndTemplateReferencesResolve checks 100% of role keys and
// permission/event/role references resolve in the default and fully enabled
// domain bundles for every profile.
func TestAllRoleAndTemplateReferencesResolve(t *testing.T) {
	moduleAccess := map[string]bool{}
	for _, m := range GoldenCatalog() {
		moduleAccess[m.Code+":access"] = true
	}
	definedPerms := map[string]bool{}
	for _, p := range DomainPermissions() {
		definedPerms[p.Code] = true
	}
	check := func(profile ProfileCode, dd DomainBundle) {
		roles := map[string]bool{}
		for _, rt := range dd.RoleTemplates {
			if rt.Key == "" || rt.Code == "" || rt.Name == "" {
				t.Fatalf("profile %s role template missing key/code/name: %+v", profile, rt)
			}
			if roles[rt.Code] {
				t.Fatalf("profile %s duplicate role code %s", profile, rt.Code)
			}
			roles[rt.Code] = true
			for _, perm := range rt.Permissions {
				if !definedPerms[perm] && !moduleAccess[perm] {
					t.Fatalf("profile %s role %s references undefined permission %s", profile, rt.Code, perm)
				}
			}
		}
		events := map[string]bool{}
		for _, e := range dd.NotificationEventTypes {
			events[e.ID] = true
		}
		for _, tpl := range dd.NotificationTemplates {
			if !events[tpl.EventTypeID] {
				t.Fatalf("profile %s template %s references unknown event %s", profile, tpl.Key, tpl.EventTypeID)
			}
		}
		for _, nr := range dd.NotificationRules {
			if !events[nr.EventTypeID] {
				t.Fatalf("profile %s notification rule %s references unknown event %s", profile, nr.Key, nr.EventTypeID)
			}
			if nr.TargetRoleCode != "" && !roles[nr.TargetRoleCode] {
				t.Fatalf("profile %s notification rule %s references unknown role %s", profile, nr.Key, nr.TargetRoleCode)
			}
		}
		for _, ap := range dd.ApprovalPolicies {
			if ap.ApproverRoleCode != "" && !roles[ap.ApproverRoleCode] {
				t.Fatalf("profile %s approval policy %s references unknown role %s", profile, ap.Key, ap.ApproverRoleCode)
			}
		}
	}
	for code := range Profiles {
		check(code, DomainBundleForProfile(code))
		check(code, DomainBundleForProfileWithIntegrations(code, IntegrationPackOrder()))
	}
}
