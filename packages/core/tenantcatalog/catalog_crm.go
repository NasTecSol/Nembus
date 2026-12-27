package tenantcatalog

// modCRM returns the opt-in CRM module for the GoldenCatalog.
// It is intentionally NOT included in lean SME profiles (sme_retail, sme_cafe).
// Profiles opt in by including "crm" in ModuleCodes.
func modCRM() GoldenModule {
	return GoldenModule{
		Code:        "crm",
		Name:        "CRM",
		Description: "Customer relationship management: leads, segments, loyalty, and outreach (opt-in).",
		Icon:        "users",
		Order:       24,
		Surface:     "both",
		Menus: []GoldenMenu{
			{
				Code: "crm", Name: "CRM", RoutePath: "/crm", Icon: "users", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "crm_overview", Name: "Overview", RoutePath: "/crm/overview", Icon: "layout-dashboard", Order: 1, Surface: "both"},
					{Code: "crm_customers", Name: "Customers", RoutePath: "/crm/customers", Icon: "user", Order: 2, Surface: "both"},
					{Code: "crm_loyalty", Name: "Loyalty", RoutePath: "/crm/loyalty", Icon: "star", Order: 3, Surface: "both"},
				},
			},
		},
	}
}
