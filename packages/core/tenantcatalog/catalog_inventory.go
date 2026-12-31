package tenantcatalog

func modInventory() GoldenModule {
	return GoldenModule{
		Code: "inventory", Name: "Inventory", Description: "Stock overview, movements and counts", Icon: "package", Order: 9,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "inventory_home", Name: "Inventory", RoutePath: "/inventory", Icon: "package", Order: 1, Surface: "both"},
			{Code: "inventory_overview", Name: "Stock overview", RoutePath: "/inventory/overview/levels", Icon: "layers", Order: 2, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "stock_levels", Name: "Stock levels", RoutePath: "/inventory/overview/levels", Icon: "layers", Order: 1, Surface: "both"},
					{Code: "low_stock", Name: "Low stock", RoutePath: "/inventory/overview/low-stock", Icon: "alert-triangle", Order: 2, Surface: "both"},
					{Code: "stock_alerts_digest", Name: "Stock alerts & digest", RoutePath: "/inventory/overview/alerts", Icon: "bell-ring", Order: 3, Surface: "both"},
					{Code: "movement_history", Name: "Movement history", RoutePath: "/inventory/overview/history", Icon: "history", Order: 4, Surface: "both"},
					{Code: "record_movement", Name: "Record movement", RoutePath: "/inventory/overview/new", Icon: "plus", Order: 5, Surface: "both"},
					{Code: "stock_movement_list", Name: "Stock movements", RoutePath: "/inventory/overview/stock-movement", Icon: "list", Order: 6, Surface: "both"},
				},
			},
			{Code: "inventory_counts", Name: "Stock counts", RoutePath: "/inventory/counts/list", Icon: "clipboard", Order: 3, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "create_count", Name: "Create count", RoutePath: "/inventory/counts/new", Icon: "plus", Order: 1, Surface: "both"},
				},
			},
			{Code: "inventory_products", Name: "Items", RoutePath: "/products/list", Icon: "box", Order: 4, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_product", Name: "Add product", RoutePath: "/inventory/add-product", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "product_detail", Name: "Product detail", RoutePath: "/inventory/product-detail/:id", Icon: "file-text", Order: 2, Surface: "both", HiddenInNav: true},
				},
			},
		},
	}
}
