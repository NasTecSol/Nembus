package tenantcatalog

// ZATCAPolicyDefinitions returns ZATCA-only policy definitions. Seed ONLY when
// the tenant explicitly opts into the ZATCA IntegrationPack.
func ZATCAPolicyDefinitions() []PolicyDefinitionTemplate {
	return []PolicyDefinitionTemplate{
		{Key: "zatca.reporting_mode", Domain: "zatca", Name: "ZATCA Reporting Mode", Description: "disabled, simulation, or production", ValueType: "string", DefaultValue: "disabled", OverrideLevel: "org"},
	}
}

// FBRPolicyDefinitions returns FBR-only policy definitions. Seed ONLY when the
// tenant explicitly opts into the FBR IntegrationPack.
func FBRPolicyDefinitions() []PolicyDefinitionTemplate {
	return []PolicyDefinitionTemplate{
		{Key: "fbr.reporting_mode", Domain: "fbr", Name: "FBR Reporting Mode", Description: "disabled, sandbox, or production", ValueType: "string", DefaultValue: "disabled", OverrideLevel: "org"},
		{Key: "fbr.filing_frequency", Domain: "fbr", Name: "FBR Filing Frequency", Description: "monthly or quarterly sales tax return", ValueType: "string", DefaultValue: "monthly", OverrideLevel: "org"},
	}
}

// SAPPolicyDefinitions returns SAP-only policy definitions. Seed ONLY when the
// tenant explicitly opts into the SAP IntegrationPack.
func SAPPolicyDefinitions() []PolicyDefinitionTemplate {
	return []PolicyDefinitionTemplate{
		{Key: "sap.sync_enabled", Domain: "sap", Name: "SAP Sync Enabled", Description: "Enable SAP invoice/document staging", ValueType: "boolean", DefaultValue: false, OverrideLevel: "org"},
	}
}

// IntegrationPolicyDefinitions returns the policy definitions owned by the
// enabled integration packs (canonical order).
func IntegrationPolicyDefinitions(enabled []string) []PolicyDefinitionTemplate {
	set := normalizeIntegrationSet(enabled)
	var out []PolicyDefinitionTemplate
	if set[IntegrationPackZATCA] {
		out = append(out, ZATCAPolicyDefinitions()...)
	}
	if set[IntegrationPackFBR] {
		out = append(out, FBRPolicyDefinitions()...)
	}
	if set[IntegrationPackSAP] {
		out = append(out, SAPPolicyDefinitions()...)
	}
	return out
}

// SAPApprovalPolicies returns SAP-only approval policies. Seed ONLY when the
// tenant explicitly opts into the SAP IntegrationPack. Non-SAP tenants must
// have zero SAP approval policies.
func SAPApprovalPolicies() []ApprovalPolicyTemplate {
	return []ApprovalPolicyTemplate{
		{
			Key: "approval.sap_invoice", Domain: "sap_invoice", Action: "submit",
			IsEnabled: true, RequiresApproval: true,
			RequiredPermission: "approvals:review", ApproverRoleCode: "accountant",
			Rules: map[string]any{"gate_posting": true},
		},
	}
}

// IntegrationApprovalPolicies returns approval policies owned by enabled packs.
func IntegrationApprovalPolicies(enabled []string) []ApprovalPolicyTemplate {
	set := normalizeIntegrationSet(enabled)
	var out []ApprovalPolicyTemplate
	if set[IntegrationPackSAP] {
		out = append(out, SAPApprovalPolicies()...)
	}
	return out
}

// ZATCANotificationEventTypes returns ZATCA-only notification event types.
func ZATCANotificationEventTypes() []NotificationEventTypeTemplate {
	return []NotificationEventTypeTemplate{
		{Key: "evt.zatca_failure", ID: "zatca.failure", Category: "zatca", Description: "ZATCA invoice reporting or clearance failed"},
	}
}

// FBRNotificationEventTypes returns FBR-only notification event types.
func FBRNotificationEventTypes() []NotificationEventTypeTemplate {
	return []NotificationEventTypeTemplate{
		{Key: "evt.fbr_failure", ID: "fbr.failure", Category: "fbr", Description: "FBR invoice reporting or validation failed"},
	}
}

// SAPNotificationEventTypes returns SAP-only notification event types.
func SAPNotificationEventTypes() []NotificationEventTypeTemplate {
	return []NotificationEventTypeTemplate{
		{Key: "evt.sap_quarantine", ID: "sap.quarantine", Category: "sap", Description: "SAP document moved to quarantine"},
	}
}

// IntegrationNotificationEventTypes returns event types owned by enabled packs.
func IntegrationNotificationEventTypes(enabled []string) []NotificationEventTypeTemplate {
	set := normalizeIntegrationSet(enabled)
	var out []NotificationEventTypeTemplate
	if set[IntegrationPackZATCA] {
		out = append(out, ZATCANotificationEventTypes()...)
	}
	if set[IntegrationPackFBR] {
		out = append(out, FBRNotificationEventTypes()...)
	}
	if set[IntegrationPackSAP] {
		out = append(out, SAPNotificationEventTypes()...)
	}
	return out
}

// ZATCANotificationTemplates returns ZATCA-only notification templates.
func ZATCANotificationTemplates() []NotificationTemplateDef {
	return []NotificationTemplateDef{
		{Key: "tpl.zatca_fail.en", EventTypeID: "zatca.failure", ChannelType: "in_app", Locale: "en", SubjectTemplate: "ZATCA submission failed", BodyTemplate: "Invoice {{invoice}} failed ZATCA validation."},
	}
}

// FBRNotificationTemplates returns FBR-only notification templates.
func FBRNotificationTemplates() []NotificationTemplateDef {
	return []NotificationTemplateDef{
		{Key: "tpl.fbr_fail.en", EventTypeID: "fbr.failure", ChannelType: "in_app", Locale: "en", SubjectTemplate: "FBR submission failed", BodyTemplate: "Invoice {{invoice}} failed FBR validation."},
	}
}

// SAPNotificationTemplates returns SAP-only notification templates.
func SAPNotificationTemplates() []NotificationTemplateDef {
	return []NotificationTemplateDef{
		{Key: "tpl.sap_quar.en", EventTypeID: "sap.quarantine", ChannelType: "in_app", Locale: "en", SubjectTemplate: "SAP document quarantined", BodyTemplate: "Document {{doc_id}} requires SAP review."},
	}
}

// IntegrationNotificationTemplates returns templates owned by enabled packs.
func IntegrationNotificationTemplates(enabled []string) []NotificationTemplateDef {
	set := normalizeIntegrationSet(enabled)
	var out []NotificationTemplateDef
	if set[IntegrationPackZATCA] {
		out = append(out, ZATCANotificationTemplates()...)
	}
	if set[IntegrationPackFBR] {
		out = append(out, FBRNotificationTemplates()...)
	}
	if set[IntegrationPackSAP] {
		out = append(out, SAPNotificationTemplates()...)
	}
	return out
}

// ZATCANotificationRules returns ZATCA-only notification rules.
func ZATCANotificationRules() []NotificationRuleTemplate {
	return []NotificationRuleTemplate{
		{Key: "nrule.zatca_failure", EventTypeID: "zatca.failure", AudienceType: "role", TargetRoleCode: "accountant", Channels: []string{"in_app"}, Conditions: map[string]any{}, IsActive: true},
	}
}

// FBRNotificationRules returns FBR-only notification rules.
func FBRNotificationRules() []NotificationRuleTemplate {
	return []NotificationRuleTemplate{
		{Key: "nrule.fbr_failure", EventTypeID: "fbr.failure", AudienceType: "role", TargetRoleCode: "accountant", Channels: []string{"in_app"}, Conditions: map[string]any{}, IsActive: true},
	}
}

// SAPNotificationRules returns SAP-only notification rules. Seed ONLY when the
// tenant explicitly opts into the SAP IntegrationPack.
func SAPNotificationRules() []NotificationRuleTemplate {
	return []NotificationRuleTemplate{
		{Key: "nrule.sap_quarantine", EventTypeID: "sap.quarantine", AudienceType: "role", TargetRoleCode: "accountant", Channels: []string{"in_app"}, Conditions: map[string]any{}, IsActive: true},
	}
}

// IntegrationNotificationRules returns rules owned by enabled packs.
func IntegrationNotificationRules(enabled []string) []NotificationRuleTemplate {
	set := normalizeIntegrationSet(enabled)
	var out []NotificationRuleTemplate
	if set[IntegrationPackZATCA] {
		out = append(out, ZATCANotificationRules()...)
	}
	if set[IntegrationPackFBR] {
		out = append(out, FBRNotificationRules()...)
	}
	if set[IntegrationPackSAP] {
		out = append(out, SAPNotificationRules()...)
	}
	return out
}

// isIntegrationDomain reports whether a policy/approval domain is owned by an
// integration pack. Used by isolation tests and provisioners.
func isIntegrationDomain(domain string) bool {
	switch domain {
	case "zatca", "fbr", "sap", "sap_invoice":
		return true
	default:
		return false
	}
}
