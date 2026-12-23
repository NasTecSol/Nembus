package tenantcatalog

func modStores() GoldenModule {
	return GoldenModule{
		Code: "stores", Name: "Stores", Description: "Stores, config and locations", Icon: "store", Order: 5,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "store_list", Name: "Stores", RoutePath: "/stores/list", Icon: "store", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_store", Name: "Add store", RoutePath: "/stores/add-store", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "store_config", Name: "Store configuration", RoutePath: "/stores/config", Icon: "sliders", Order: 2, Surface: "both"},
				},
			},
			{Code: "store_locations", Name: "Locations", RoutePath: "/stores/locations/list", Icon: "map-pin", Order: 2, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_location", Name: "Add location", RoutePath: "/stores/locations/new", Icon: "plus", Order: 1, Surface: "both"},
				},
			},
		},
	}
}
