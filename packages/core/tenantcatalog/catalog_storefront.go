package tenantcatalog

// modStorefront returns the storefront module configuration for the GoldenCatalog.
// It surfaces /storefront/apps, /storefront/settings, and /storefront/catalog
// routes, wired into the profile-dependent module subset.
func modStorefront() GoldenModule {
	return GoldenModule{
		Code: "storefront",
		Name: "Storefront",
		Description: "Headless storefront commerce API, bootstrap, catalog, auth, account, cart, checkout and orders; " +
			"with X-Storefront-Key authentication and /v1/* namespace consolidation.",
		Icon: "globe",
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "storefront_apps", Name: "Storefront Apps", RoutePath: "/storefront/apps", Icon: "apps", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "apps_crud", Name: "CRUD", RoutePath: "/storefront/apps/crud", Icon: "edit", Order: 1, Surface: "both"},
					{Code: "apps_rotate_revoke", Name: "Rotate/Revoke", RoutePath: "/storefront/apps/rotate-revoke", Icon: "sync", Order: 2, Surface: "both"},
				},
			},
			{Code: "storefront_settings", Name: "Settings", RoutePath: "/storefront/settings", Icon: "settings", Order: 2, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "settings_price_list", Name: "Price List Preview", RoutePath: "/storefront/settings/price-list", Icon: "dollar-sign", Order: 1, Surface: "both"},
					{Code: "settings_is_sellable", Name: "Is Sellable Toggle", RoutePath: "/storefront/settings/sellable", Icon: "checkered", Order: 2, Surface: "both"},
				},
			},
			{Code: "storefront_catalog", Name: "Catalog", RoutePath: "/storefront/catalog", Icon: "box", Order: 3, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "catalog_browse", Name: "Browse Products", RoutePath: "/storefront/catalog/browse", Icon: "search", Order: 1, Surface: "both"},
				},
			},
		},
	}
}

// SurfaceStorefront reports whether the storefront module is enabled for the
// given profile. It is enabled by default on apparel/atelier/wholesale profiles
// and opt-in on SME retail/cafe profiles.
func SurfaceStorefront(profile ProfileCode) bool {
	switch profile {
	case ProfileApparelBespokeAtelier, ProfileClothingGarment, ProfileWholesale, ProfileHybridWarehouseRetailClothing:
		return true
	case ProfileSMERetail, ProfileSMECafe:
		return false // opt-in only
	default:
		// For other profiles, check if storefront capabilities are explicitly enabled
		return hasModule(profile, "storefront")
	}
}