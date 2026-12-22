package tenantcatalog

func modDashboard() GoldenModule {
	return GoldenModule{
		Code: "dashboard", Name: "Dashboard", Description: "Overview and analytics", Icon: "dashboard", Order: 1,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "dashboard_home", Name: "Overview", RoutePath: "/dashboard", Icon: "home", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "store_dashboard", Name: "Store dashboard", RoutePath: "/dashboard/stores", Icon: "store", Order: 1, Surface: "both"},
				},
			},
			{Code: "admin_dashboard", Name: "Admin dashboard", RoutePath: "/dashboard/admin", Icon: "shield", Order: 2, Surface: "both"},
			{Code: "sales_analytics", Name: "Sales analytics", RoutePath: "/dashboard/analytics/sales", Icon: "trending-up", Order: 3, Surface: "both"},
			{Code: "inventory_analytics", Name: "Inventory analytics", RoutePath: "/dashboard/analytics/inventory", Icon: "package", Order: 4, Surface: "both"},
		},
	}
}
