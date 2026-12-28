package tenantcatalog

func modAdmin() GoldenModule {
	return GoldenModule{
		Code: "admin", Name: "Administration", Description: "UI modules, audit logs and policies", Icon: "settings", Order: 18,
		Surface: "back_office",
		Menus: []GoldenMenu{
			{Code: "ui_modules", Name: "UI modules", RoutePath: "/admin/ui-modules/permissions", Icon: "layout", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "module_list", Name: "Module list", RoutePath: "/admin/list", Icon: "list", Order: 1, Surface: "both"},
					{Code: "menus_manage", Name: "Menu management", RoutePath: "/admin/menus", Icon: "menu", Order: 2, Surface: "both"},
					{Code: "submenu_manage", Name: "Submenu management", RoutePath: "/admin/ui-modules/submenu", Icon: "list", Order: 3, Surface: "both"},
					{Code: "permissions_manage", Name: "Permission management", RoutePath: "/admin/ui-modules/permissions", Icon: "shield", Order: 4, Surface: "both"},
				},
			},
			{Code: "audit_logs", Name: "Audit logs", RoutePath: "/admin/audit-logs/view", Icon: "file-text", Order: 2, Surface: "both"},
			{Code: "org_policies", Name: "Organization policies", RoutePath: "/admin/policies", Icon: "sliders", Order: 3, Surface: "both"},
			{Code: "general_settings", Name: "General settings", RoutePath: "/admin/general", Icon: "settings", Order: 4, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "tax_config", Name: "Tax configuration", RoutePath: "/admin/tax", Icon: "percent", Order: 1, Surface: "both"},
				},
			},
			{Code: "storefront_apps", Name: "Storefront apps", RoutePath: "/admin/storefront-apps", Icon: "smartphone", Order: 5, Surface: "both"},
			{Code: "pack_upgrades", Name: "Pack upgrades", RoutePath: "/admin/pack-upgrades", Icon: "arrow-up-circle", Order: 6, Surface: "both"},
		},
	}
}
