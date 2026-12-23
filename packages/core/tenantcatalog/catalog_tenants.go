package tenantcatalog

func modTenants() GoldenModule {
	return GoldenModule{
		Code: "tenants", Name: "Tenant management", Description: "Tenant onboarding and master control plane", Icon: "building", Order: 2,
		Surface: "back_office", MasterOnly: true,
		Menus: []GoldenMenu{
			{Code: "tenant_list", Name: "Tenants", RoutePath: "/admin/tenants/list", Icon: "list", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_tenant", Name: "Onboard tenant", RoutePath: "/admin/tenants/new", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "tenant_config", Name: "Tenant configuration", RoutePath: "/admin/tenants/config", Icon: "sliders", Order: 2, Surface: "both"},
					{Code: "catalog_control", Name: "Master catalog control", RoutePath: "/admin/tenants/catalog", Icon: "layers", Order: 3, Surface: "back_office"},
				},
			},
		},
	}
}

func modOrganizations() GoldenModule {
	return GoldenModule{
		Code: "organizations", Name: "Organizations", Description: "Organizations, approvals and templates", Icon: "briefcase", Order: 3,
		Surface: "back_office",
		Menus: []GoldenMenu{
			{Code: "org_list", Name: "Organizations", RoutePath: "/admin/organizations/list", Icon: "briefcase", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_org", Name: "New organization", RoutePath: "/admin/organizations/new", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "org_detail", Name: "Organization detail", RoutePath: "/admin/organizations/:id", Icon: "file-text", Order: 2, Surface: "both", HiddenInNav: true},
				},
			},
			{Code: "org_approvals", Name: "Approvals", RoutePath: "/admin/organizations/approvals", Icon: "check-circle", Order: 2, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "approval_policies", Name: "Approval policies", RoutePath: "/admin/organizations/approval", Icon: "shield", Order: 1, Surface: "both"},
					{Code: "pending_approvals", Name: "Pending approvals", RoutePath: "/admin/organizations/approvals", Icon: "clock", Order: 2, Surface: "both"},
					{Code: "approval_history", Name: "Approval history", RoutePath: "/admin/organizations/history", Icon: "history", Order: 3, Surface: "both"},
					{Code: "my_requests", Name: "My requests", RoutePath: "/admin/organizations/requests", Icon: "inbox", Order: 4, Surface: "both"},
				},
			},
			{Code: "org_templates", Name: "Org templates", RoutePath: "/admin/organizations/template-settings", Icon: "layout", Order: 3, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "template_settings", Name: "Template settings", RoutePath: "/admin/organizations/templates/settings/:id", Icon: "sliders", Order: 1, Surface: "both", HiddenInNav: true},
				},
			},
		},
	}
}
