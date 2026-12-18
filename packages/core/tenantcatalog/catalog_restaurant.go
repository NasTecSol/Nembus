package tenantcatalog

func modRestaurant() GoldenModule {
	return GoldenModule{
		Code: "restaurant", Name: "Restaurant", Description: "Kitchen, menu catalog and dining tables", Icon: "utensils", Order: 14,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "restaurant", Name: "Kitchen", RoutePath: "/restaurant/kitchen", Icon: "utensils", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "kitchen_settings", Name: "Kitchen settings", RoutePath: "/restaurant/kitchen-settings", Icon: "sliders", Order: 1, Surface: "both"},
					{Code: "active_orders", Name: "Active orders", RoutePath: "/pos-dashboard/active-orders", Icon: "clock", Order: 2, Surface: "both"},
				},
			},
			{Code: "restaurant_catalog", Name: "Menu catalog", RoutePath: "/restaurant/catalog/menu", Icon: "book-open", Order: 2, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "menu_categories", Name: "Menu categories", RoutePath: "/restaurant/catalog/menu-categories", Icon: "folder", Order: 1, Surface: "both"},
					{Code: "menu_modifiers", Name: "Menu modifiers", RoutePath: "/restaurant/catalog/menu-modifiers", Icon: "sliders", Order: 2, Surface: "both"},
					{Code: "recipes", Name: "Recipes", RoutePath: "/restaurant/catalog/recipes", Icon: "book", Order: 3, Surface: "both"},
					{Code: "catalog_promotion", Name: "Catalog promotion", RoutePath: "/restaurant/catalog/promotion/create", Icon: "percent", Order: 4, Surface: "both"},
				},
			},
			{Code: "restaurant_dining", Name: "Dining & tables", RoutePath: "/restaurant/dining/table", Icon: "layout", Order: 3, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "restaurant_tables", Name: "Restaurant tables", RoutePath: "/pos-dashboard/restaurant-tables", Icon: "grid", Order: 1, Surface: "both"},
				},
			},
			{Code: "restaurant_pos", Name: "Restaurant POS", RoutePath: "/pos-dashboard/restaurant-menu", Icon: "monitor", Order: 4, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "restaurant_checkout", Name: "Restaurant checkout", RoutePath: "/pos-dashboard/restaurant-checkout", Icon: "credit-card", Order: 1, Surface: "both"},
				},
			},
		},
	}
}
