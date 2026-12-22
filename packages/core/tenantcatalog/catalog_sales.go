package tenantcatalog

func modSales() GoldenModule {
	return GoldenModule{
		Code: "sales", Name: "Sales", Description: "Sales orders and customers orders", Icon: "file-text", Order: 20,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "sales_orders", Name: "Sales orders", RoutePath: "/sales-orders/list", Icon: "file-text", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "create_sales_order", Name: "New sales order", RoutePath: "/sales-orders/new", Icon: "plus", Order: 1, Surface: "both"},
				},
			},
		},
	}
}
