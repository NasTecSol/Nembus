package tenantcatalog

func modSettings() GoldenModule {
	return GoldenModule{
		Code: "settings", Name: "Settings", Description: "Tenant settings", Icon: "settings", Order: 22,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "settings", Name: "Settings", RoutePath: "/settings", Icon: "settings", Order: 1, Surface: "both"},
		},
	}
}
