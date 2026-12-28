package tenantcatalog

import "testing"

func TestNonSAPDomainBundleHasNoSAPArtifacts(t *testing.T) {
	profiles := []ProfileCode{ProfileRetail, ProfileWholesale, ProfileRestaurant, ProfileCoffee, ProfileEnterprise, ProfileSaudiaFullEnterprise}
	for _, p := range profiles {
		dd := DomainBundleForProfile(p)
		for _, pol := range dd.PolicyDefinitions {
			if pol.Key == "sap.sync_enabled" || pol.Domain == "sap" {
				t.Fatalf("profile %s: unexpected SAP policy definition %s", p, pol.Key)
			}
		}
		for _, ap := range dd.ApprovalPolicies {
			if ap.Domain == "sap_invoice" || ap.Key == "approval.sap_invoice" {
				t.Fatalf("profile %s: unexpected SAP approval policy %s", p, ap.Key)
			}
		}
		for _, nr := range dd.NotificationRules {
			if nr.EventTypeID == "sap.quarantine" || nr.Key == "nrule.sap_quarantine" {
				t.Fatalf("profile %s: unexpected SAP notification rule %s", p, nr.Key)
			}
		}
		for _, evt := range dd.NotificationEventTypes {
			if evt.ID == "sap.quarantine" {
				t.Fatalf("profile %s: unexpected SAP event type %s", p, evt.ID)
			}
		}
		for _, tpl := range dd.NotificationTemplates {
			if tpl.EventTypeID == "sap.quarantine" || tpl.Key == "tpl.sap_quar.en" {
				t.Fatalf("profile %s: unexpected SAP notification template %s", p, tpl.Key)
			}
		}
		for _, rt := range dd.RoleTemplates {
			for _, perm := range rt.Permissions {
				if IsSAPPermissionCode(perm) {
					t.Fatalf("profile %s role %s: unexpected SAP permission %s", p, rt.Code, perm)
				}
			}
		}
	}
}

func TestSAPOnlyBundlesAreExplicit(t *testing.T) {
	if len(SAPPolicyDefinitions()) == 0 {
		t.Fatal("SAPPolicyDefinitions should not be empty")
	}
	if len(SAPApprovalPolicies()) == 0 {
		t.Fatal("SAPApprovalPolicies should not be empty")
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
}
