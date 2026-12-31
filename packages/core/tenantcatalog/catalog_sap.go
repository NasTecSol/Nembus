package tenantcatalog

// modSAP is the isolated SAP Integration module. It is owned exclusively by
// the SAP IntegrationPack and MUST NOT be added to non-SAP profiles or
// non-SAP enterprise defaults. Runtime access is additionally gated by
// RequireIntegrationEntitlement("sap") middleware.
func modSAP() GoldenModule {
	return GoldenModule{
		Code:        "sap",
		Name:        "SAP Integration",
		Description: "SAP Business One integration control plane (staging, sync scope, approvals, health)",
		Icon:        "plug",
		Order:       23,
		Surface:     "both",
		Menus: []GoldenMenu{
			{
				Code:      "sap_control_panel",
				Name:      "SAP Control Panel",
				RoutePath: "/sap/control-panel",
				Icon:      "plug",
				Order:     1,
				Surface:   "both",
				Submenus: []GoldenSubmenu{
					{Code: "sap_sync_scope", Name: "Sync Scope Matrix", RoutePath: "/sap/control-panel/sync-scope", Icon: "git-branch", Order: 1, Surface: "both"},
					{Code: "sap_approvals", Name: "SAP Approvals", RoutePath: "/sap/control-panel/approvals", Icon: "shield-check", Order: 2, Surface: "both"},
					{Code: "sap_health", Name: "Agent Health & Quarantine", RoutePath: "/sap/control-panel/health", Icon: "activity", Order: 3, Surface: "both"},
				},
			},
		},
	}
}
