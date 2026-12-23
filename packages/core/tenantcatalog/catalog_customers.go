package tenantcatalog

func modCustomers() GoldenModule {
	return GoldenModule{
		Code: "customers", Name: "Customers", Description: "Customers, history and accounts", Icon: "user-circle", Order: 10,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "customers", Name: "Customers", RoutePath: "/customers/list", Icon: "user-circle", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_customer", Name: "New customer", RoutePath: "/customers/new", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "customer_history", Name: "Customer history", RoutePath: "/customers/history", Icon: "history", Order: 2, Surface: "both"},
				},
			},
		},
	}
}
