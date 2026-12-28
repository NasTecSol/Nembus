package tenantcatalog

// Profiles maps preset codes to module subsets of the golden catalog plus
// v4 profile-level UI customisation (surface landing routes, pinned shortcuts,
// label overrides and menu/submenu exclusions).
var Profiles = map[ProfileCode]Profile{
	ProfileRetail: {
		Code:        ProfileRetail,
		Label:       "Retail store",
		Description: "Single or multi-store retail POS with inventory and customers.",
		ModuleCodes: []string{
			"dashboard", "stores", "pos", "cashiers", "products", "inventory",
			"customers", "accounting", "reports", "notifications", "settings",
		},
		StoreTypes:          []string{"retail"},
		ExcludeMenus:        []string{"admin_dashboard", "report_suppliers"},
		ExcludeSubmenus:     []string{"add_membership_offer", "pos_zatca_documents"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/retail"},
		PinnedShortcuts:     []string{"pos_dashboard", "inventory_counts", "customers"},
		LabelOverrides:      map[string]string{"inventory_products": "Items"},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL"}, OrderModes: []string{"pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": false},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/retail"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "ocean-teal",
				ThemeTokens:         map[string]string{"--brand-primary": "#0284c7", "--brand-accent": "#06b6d4", "--sidebar-bg": "#0c2233", "--surface-tint": "#f0f9ff"},
				PrimaryLanguage:     "en",
				SupportedLanguages:  []string{"en", "ar"},
				TextDirection:       "ltr",
				DefaultLocale:       "en-US",
				DefaultCurrency:     "USD",
				FeatureFlags:        map[string]bool{"offline_sync": true, "mobile_kds": false, "table_service": false, "prescription_check": false, "variant_matrix": true, "wholesale_pricing": false},
				RolePermissions:     map[string][]string{"manager": {"inventory:update", "reports:view"}, "cashier": {"pos:create", "customers:view"}},
				PinnedShortcuts:     []string{"pos_dashboard", "inventory_counts", "customers"},
				LabelOverrides:      map[string]string{"inventory_products": "Items"},
				ExcludeMenus:        []string{"admin_dashboard", "report_suppliers"},
				ExcludeSubmenus:     []string{"add_membership_offer", "pos_zatca_documents"},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
	ProfileCoffee: {
		Code:        ProfileCoffee,
		Label:       "Coffee / restaurant",
		Description: "Cafe or restaurant with kitchen, menus, and POS.",
		ModuleCodes: []string{
			"dashboard", "stores", "pos", "cashiers", "products", "inventory",
			"customers", "restaurant", "promotions", "accounting", "reports", "notifications", "settings",
		},
		StoreTypes:          []string{"restaurant", "coffee_shop"},
		ExcludeMenus:        []string{"report_suppliers"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard/restaurant-menu", SurfaceMobile: "/mobile/restaurant"},
		PinnedShortcuts:     []string{"pos_dashboard", "restaurant_catalog", "restaurant_dining"},
		LabelOverrides:      map[string]string{"restaurant_catalog": "Menu", "inventory_products": "Ingredients"},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL"}, OrderModes: []string{"dine_in", "pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true, SupportsDineIn: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": false},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard/restaurant-menu", SurfaceMobile: "/mobile/restaurant"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "espresso-sage",
				ThemeTokens:         map[string]string{"--brand-primary": "#b45309", "--brand-accent": "#059669", "--sidebar-bg": "#1f1916", "--surface-tint": "#fffbeb"},
				PrimaryLanguage:     "en",
				SupportedLanguages:  []string{"en", "ar"},
				TextDirection:       "ltr",
				DefaultLocale:       "en-US",
				DefaultCurrency:     "USD",
				FeatureFlags:        map[string]bool{"offline_sync": true, "mobile_kds": true, "table_service": true, "prescription_check": false, "variant_matrix": false, "wholesale_pricing": false},
				RolePermissions:     map[string][]string{"manager": {"restaurant:update", "pos:update"}, "cashier": {"pos:create"}},
				PinnedShortcuts:     []string{"pos_dashboard", "restaurant_catalog", "restaurant_dining"},
				LabelOverrides:      map[string]string{"restaurant_catalog": "Menu", "inventory_products": "Ingredients"},
				ExcludeMenus:        []string{"report_suppliers"},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
	ProfileWholesale: {
		Code:        ProfileWholesale,
		Label:       "Wholesale & distribution",
		Description: "Wholesale, purchasing, suppliers, and warehouse stores.",
		ModuleCodes: []string{
			"dashboard", "organizations", "stores", "pos", "products", "inventory",
			"customers", "suppliers", "purchasing", "wholesale", "promotions", "sales",
			"accounting", "reports", "notifications", "settings", "crm",
		},
		StoreTypes:          []string{"wholesale", "warehouse"},
		ExcludeSubmenus:     []string{"pos_fingerprint"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/stock-counts"},
		PinnedShortcuts:     []string{"purchase_orders", "customers", "inventory_overview"},
		LabelOverrides:      map[string]string{"customers": "Trade customers"},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL", "WHOLESALE"}, OrderModes: []string{"pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": false},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/stock-counts"},
				SidebarDensity:      "compact",
				ThemePreset:         "nordic-indigo",
				ThemeTokens:         map[string]string{"--brand-primary": "#4338ca", "--brand-accent": "#6366f1", "--sidebar-bg": "#131736", "--surface-tint": "#eef2ff"},
				PrimaryLanguage:     "en",
				SupportedLanguages:  []string{"en", "ar"},
				TextDirection:       "ltr",
				DefaultLocale:       "en-US",
				DefaultCurrency:     "USD",
				FeatureFlags:        map[string]bool{"offline_sync": true, "mobile_kds": false, "table_service": false, "prescription_check": false, "variant_matrix": false, "wholesale_pricing": true},
				RolePermissions:     map[string][]string{"manager": {"purchasing:update", "wholesale:view"}, "warehouse": {"inventory:update", "purchasing:view"}},
				PinnedShortcuts:     []string{"purchase_orders", "customers", "inventory_overview"},
				LabelOverrides:      map[string]string{"customers": "Trade customers"},
				ExcludeSubmenus:     []string{"pos_fingerprint"},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
	ProfileEnterprise: {
		Code:        ProfileEnterprise,
		Label:       "Enterprise (full cloud)",
		Description: "Full module set including admin, ZATCA, and tenant management.",
		ModuleCodes: []string{
			"dashboard", "organizations", "users", "stores", "pos", "cashiers",
			"products", "inventory", "customers", "suppliers", "purchasing", "wholesale",
			"restaurant", "zatca", "promotions", "sales", "accounting", "reports",
			"admin", "notifications", "settings", "crm",
		},
		StoreTypes:          []string{"retail", "restaurant", "coffee_shop", "wholesale", "warehouse"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard/admin", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/sessions"},
		PinnedShortcuts:     []string{"admin_dashboard", "tenant_list", "zatca"},
		LabelOverrides:      map[string]string{},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL", "WHOLESALE"}, OrderModes: []string{"dine_in", "pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true, SupportsDineIn: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": true},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard/admin", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/sessions"},
				SidebarDensity:      "compact",
				ThemePreset:         "midnight-slate",
				ThemeTokens:         map[string]string{"--brand-primary": "#0f766e", "--brand-accent": "#38bdf8", "--sidebar-bg": "#0f172a", "--surface-tint": "#f0fdfa"},
				PrimaryLanguage:     "en",
				SupportedLanguages:  []string{"en", "ar"},
				TextDirection:       "ltr",
				DefaultLocale:       "en-US",
				DefaultCurrency:     "USD",
				FeatureFlags:        map[string]bool{"offline_sync": true, "mobile_kds": true, "table_service": true, "prescription_check": true, "variant_matrix": true, "wholesale_pricing": true},
				RolePermissions:     map[string][]string{"manager": {"reports:view", "admin:view"}, "accountant": {"accounting:read"}},
				PinnedShortcuts:     []string{"admin_dashboard", "tenant_list", "zatca"},
				LabelOverrides:      map[string]string{},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
	ProfileSaudiaFullEnterprise: {
		Code:        ProfileSaudiaFullEnterprise,
		Label:       "Saudia Full Enterprise",
		Description: "Saudi Arabia full enterprise suite covering retail, wholesale, warehouse, and restaurant operations with SAP ERP and ZATCA Phase 2 e-invoicing enabled.",
		ModuleCodes: []string{
			"dashboard", "organizations", "users", "stores", "pos", "cashiers",
			"products", "inventory", "customers", "suppliers", "purchasing", "wholesale",
			"restaurant", "zatca", "promotions", "sales", "accounting", "reports",
			"admin", "notifications", "settings", "crm",
		},
		StoreTypes:          []string{"wholesale", "retail", "warehouse", "restaurant"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard/admin", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/sessions"},
		PinnedShortcuts:     []string{"zatca", "purchase_orders", "admin_dashboard"},
		LabelOverrides:      map[string]string{},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL", "WHOLESALE"}, OrderModes: []string{"dine_in", "pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true, SupportsDineIn: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": true},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard/admin", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/sessions"},
				SidebarDensity:      "compact",
				ThemePreset:         "saudia-emerald",
				ThemeTokens:         map[string]string{"--brand-primary": "#047857", "--brand-accent": "#10b981", "--sidebar-bg": "#052e22", "--surface-tint": "#ecfdf5"},
				PrimaryLanguage:     "ar",
				SupportedLanguages:  []string{"ar", "en"},
				TextDirection:       "rtl",
				DefaultLocale:       "ar-SA",
				DefaultCurrency:     "SAR",
				FeatureFlags:        map[string]bool{"offline_sync": true, "mobile_kds": true, "table_service": true, "prescription_check": false, "variant_matrix": true, "wholesale_pricing": true},
				RolePermissions:     map[string][]string{"manager": {"reports:view", "admin:view"}, "accountant": {"accounting:read", "zatca:view"}},
				PinnedShortcuts:     []string{"zatca", "purchase_orders", "admin_dashboard"},
				LabelOverrides:      map[string]string{},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
	ProfileRetailWholesale: {
		Code:        ProfileRetailWholesale,
		Label:       "Retail + wholesale hybrid",
		Description: "Retail counter plus wholesale/trade pricing, purchasing and suppliers.",
		ModuleCodes: []string{
			"dashboard", "stores", "pos", "cashiers", "products", "inventory",
			"customers", "suppliers", "purchasing", "wholesale", "promotions", "sales",
			"accounting", "reports", "notifications", "settings",
		},
		StoreTypes:          []string{"retail", "wholesale", "warehouse"},
		ExcludeMenus:        []string{"admin_dashboard"},
		ExcludeSubmenus:     []string{"add_membership_offer", "pos_zatca_documents"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/retail"},
		PinnedShortcuts:     []string{"pos_dashboard", "purchase_orders", "inventory_overview", "customers"},
		LabelOverrides:      map[string]string{"inventory_products": "Items", "customers": "Trade customers"},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL", "WHOLESALE"}, OrderModes: []string{"pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": false},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/retail"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "cobalt-slate",
				ThemeTokens:         map[string]string{"--brand-primary": "#1d4ed8", "--brand-accent": "#3b82f6", "--sidebar-bg": "#111b33", "--surface-tint": "#eff6ff"},
				PrimaryLanguage:     "en",
				SupportedLanguages:  []string{"en", "ar"},
				TextDirection:       "ltr",
				DefaultLocale:       "en-US",
				DefaultCurrency:     "USD",
				FeatureFlags:        map[string]bool{"offline_sync": true, "mobile_kds": false, "table_service": false, "prescription_check": false, "variant_matrix": true, "wholesale_pricing": true},
				RolePermissions:     map[string][]string{"manager": {"purchasing:update"}, "cashier": {"pos:create"}},
				PinnedShortcuts:     []string{"pos_dashboard", "purchase_orders", "inventory_overview", "customers"},
				LabelOverrides:      map[string]string{"inventory_products": "Items", "customers": "Trade customers"},
				ExcludeMenus:        []string{"admin_dashboard"},
				ExcludeSubmenus:     []string{"add_membership_offer", "pos_zatca_documents"},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
	ProfileRestaurant: {
		Code:        ProfileRestaurant,
		Label:       "Restaurant (full service)",
		Description: "Dine-in restaurant with kitchen, menu catalog, tables and POS.",
		ModuleCodes: []string{
			"dashboard", "stores", "pos", "cashiers", "products", "inventory",
			"customers", "restaurant", "promotions", "sales", "accounting",
			"reports", "notifications", "settings",
		},
		StoreTypes:          []string{"restaurant"},
		ExcludeMenus:        []string{"report_suppliers"},
		ExcludeSubmenus:     []string{"pos_zatca_documents"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard/restaurant-menu", SurfaceMobile: "/mobile/kds"},
		PinnedShortcuts:     []string{"restaurant_catalog", "restaurant_dining", "restaurant_pos", "pos_dashboard"},
		LabelOverrides:      map[string]string{"restaurant": "Kitchen", "restaurant_catalog": "Menu", "inventory_products": "Ingredients"},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL"}, OrderModes: []string{"dine_in", "pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true, SupportsDineIn: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": false},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard/restaurant-menu", SurfaceMobile: "/mobile/kds"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "terracotta-noir",
				ThemeTokens:         map[string]string{"--brand-primary": "#c2410c", "--brand-accent": "#f59e0b", "--sidebar-bg": "#1c1917", "--surface-tint": "#fff7ed"},
				PrimaryLanguage:     "en",
				SupportedLanguages:  []string{"en", "ar"},
				TextDirection:       "ltr",
				DefaultLocale:       "en-US",
				DefaultCurrency:     "USD",
				FeatureFlags:        map[string]bool{"offline_sync": true, "mobile_kds": true, "table_service": true, "prescription_check": false, "variant_matrix": false, "wholesale_pricing": false},
				RolePermissions:     map[string][]string{"manager": {"restaurant:update", "pos:update"}, "cashier": {"pos:create"}},
				PinnedShortcuts:     []string{"restaurant_catalog", "restaurant_dining", "restaurant_pos", "pos_dashboard"},
				LabelOverrides:      map[string]string{"restaurant": "Kitchen", "restaurant_catalog": "Menu", "inventory_products": "Ingredients"},
				ExcludeMenus:        []string{"report_suppliers"},
				ExcludeSubmenus:     []string{"pos_zatca_documents"},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
	ProfilePharmacy: {
		Code:        ProfilePharmacy,
		Label:       "Pharmacy",
		Description: "Pharmacy with medicines catalog, batch expiry, suppliers and prescription-aware storefront.",
		ModuleCodes: []string{
			"dashboard", "stores", "pos", "cashiers", "products", "inventory",
			"customers", "suppliers", "purchasing", "promotions", "sales",
			"accounting", "reports", "notifications", "settings",
		},
		StoreTypes:          []string{"pharmacy", "retail"},
		ExcludeMenus:        []string{"admin_dashboard"},
		ExcludeSubmenus:     []string{"add_membership_offer", "pos_zatca_documents"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/stock-counts"},
		PinnedShortcuts:     []string{"pos_dashboard", "inventory_products", "inventory_overview", "customers"},
		LabelOverrides:      map[string]string{"inventory_products": "Medicines", "products": "Drug catalog", "product_categories": "Drug classes", "suppliers": "Distributors"},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL"}, OrderModes: []string{"pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true, RxRequired: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": false},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/stock-counts"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "clinical-mint",
				ThemeTokens:         map[string]string{"--brand-primary": "#0891b2", "--brand-accent": "#14b8a6", "--sidebar-bg": "#082f49", "--surface-tint": "#ecfeff"},
				PrimaryLanguage:     "en",
				SupportedLanguages:  []string{"en", "ar"},
				TextDirection:       "ltr",
				DefaultLocale:       "en-US",
				DefaultCurrency:     "USD",
				FeatureFlags:        map[string]bool{"offline_sync": true, "mobile_kds": false, "table_service": false, "prescription_check": true, "variant_matrix": false, "wholesale_pricing": false},
				RolePermissions:     map[string][]string{"manager": {"inventory:update"}, "accountant": {"reports:view"}},
				PinnedShortcuts:     []string{"pos_dashboard", "inventory_products", "inventory_overview", "customers"},
				LabelOverrides:      map[string]string{"inventory_products": "Medicines", "products": "Drug catalog", "product_categories": "Drug classes", "suppliers": "Distributors"},
				ExcludeMenus:        []string{"admin_dashboard"},
				ExcludeSubmenus:     []string{"add_membership_offer", "pos_zatca_documents"},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
	ProfileClothingGarment: {
		Code:        ProfileClothingGarment,
		Label:       "Clothing & garment",
		Description: "Apparel retail with size/colour variants, collections, brands and supplier purchasing.",
		ModuleCodes: []string{
			"dashboard", "stores", "pos", "cashiers", "products", "inventory",
			"customers", "suppliers", "purchasing", "promotions", "sales",
			"accounting", "reports", "notifications", "settings",
		},
		StoreTypes:          []string{"clothing", "retail"},
		ExcludeMenus:        []string{"admin_dashboard", "report_suppliers"},
		ExcludeSubmenus:     []string{"pos_zatca_documents"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/retail"},
		PinnedShortcuts:     []string{"pos_dashboard", "inventory_products", "product_categories", "promotions_list"},
		LabelOverrides:      map[string]string{"inventory_products": "Garments", "product_brands": "Labels", "product_categories": "Collections", "products_uom": "Size & fit"},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL"}, OrderModes: []string{"pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": false},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/retail"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "atelier-forest",
				ThemeTokens:         map[string]string{"--brand-primary": "#7c3aed", "--brand-accent": "#a855f7", "--sidebar-bg": "#1e1333", "--surface-tint": "#faf5ff"},
				PrimaryLanguage:     "en",
				SupportedLanguages:  []string{"en", "ar"},
				TextDirection:       "ltr",
				DefaultLocale:       "en-US",
				DefaultCurrency:     "USD",
				FeatureFlags:        map[string]bool{"offline_sync": true, "mobile_kds": false, "table_service": false, "prescription_check": false, "variant_matrix": true, "wholesale_pricing": false},
				RolePermissions:     map[string][]string{"manager": {"products:update"}, "cashier": {"pos:create"}},
				PinnedShortcuts:     []string{"pos_dashboard", "inventory_products", "product_categories", "promotions_list"},
				LabelOverrides:      map[string]string{"inventory_products": "Garments", "product_brands": "Labels", "product_categories": "Collections", "products_uom": "Size & fit"},
				ExcludeMenus:        []string{"admin_dashboard", "report_suppliers"},
				ExcludeSubmenus:     []string{"pos_zatca_documents"},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
	ProfileCafeRestaurantEnterprise: {
		Code:        ProfileCafeRestaurantEnterprise,
		Label:       "Full Cafe & Restaurant Enterprise",
		Description: "Full cafe and restaurant enterprise with central kitchen warehouse, KDS, dining tables, promotions, and ZATCA Phase 2.",
		ModuleCodes: []string{
			"dashboard", "organizations", "users", "stores", "pos", "cashiers",
			"products", "inventory", "customers", "suppliers", "purchasing",
			"restaurant", "zatca", "promotions", "sales", "accounting", "reports",
			"admin", "notifications", "settings", "crm",
		},
		StoreTypes:          []string{"coffee_shop", "restaurant", "warehouse"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard/restaurant-menu", SurfaceMobile: "/mobile/restaurant"},
		PinnedShortcuts:     []string{"pos_dashboard", "restaurant_catalog", "restaurant_dining", "zatca"},
		LabelOverrides:      map[string]string{"restaurant_catalog": "Menu", "inventory_products": "Ingredients"},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL"}, OrderModes: []string{"dine_in", "pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true, SupportsDineIn: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": true},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard/restaurant-menu", SurfaceMobile: "/mobile/restaurant"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "sage-roast",
				ThemeTokens:         map[string]string{"--brand-primary": "#059669", "--brand-accent": "#f59e0b", "--sidebar-bg": "#17211d", "--surface-tint": "#ecfdf5"},
				PrimaryLanguage:     "ar",
				SupportedLanguages:  []string{"ar", "en"},
				TextDirection:       "rtl",
				DefaultLocale:       "ar-SA",
				DefaultCurrency:     "SAR",
				FeatureFlags:        map[string]bool{"offline_sync": true, "mobile_kds": true, "table_service": true, "prescription_check": false, "variant_matrix": false, "wholesale_pricing": false},
				RolePermissions:     map[string][]string{"manager": {"restaurant:update", "pos:update", "reports:view"}, "cashier": {"pos:create", "customers:view"}},
				PinnedShortcuts:     []string{"pos_dashboard", "restaurant_catalog", "restaurant_dining", "zatca"},
				LabelOverrides:      map[string]string{"restaurant_catalog": "Menu", "inventory_products": "Ingredients"},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
	ProfileHybridRetailWarehouseCafe: {
		Code:        ProfileHybridRetailWarehouseCafe,
		Label:       "Hybrid Retail + Warehouse + Cafe",
		Description: "Combined retail counter, warehouse stock & purchasing, and in-store cafe with KDS and ZATCA.",
		ModuleCodes: []string{
			"dashboard", "organizations", "stores", "pos", "cashiers",
			"products", "inventory", "customers", "suppliers", "purchasing",
			"restaurant", "zatca", "promotions", "accounting", "reports",
			"notifications", "settings",
		},
		StoreTypes:          []string{"retail", "warehouse", "coffee_shop"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/retail"},
		PinnedShortcuts:     []string{"pos_dashboard", "inventory_counts", "restaurant_catalog", "purchase_orders"},
		LabelOverrides:      map[string]string{"restaurant_catalog": "Cafe Menu"},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL"}, OrderModes: []string{"dine_in", "pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true, SupportsDineIn: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": true},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/retail"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "harbor-sky",
				ThemeTokens:         map[string]string{"--brand-primary": "#0369a1", "--brand-accent": "#38bdf8", "--sidebar-bg": "#0b1e2d", "--surface-tint": "#f0f9ff"},
				PrimaryLanguage:     "en",
				SupportedLanguages:  []string{"en", "ar"},
				TextDirection:       "ltr",
				DefaultLocale:       "en-US",
				DefaultCurrency:     "SAR",
				FeatureFlags:        map[string]bool{"offline_sync": true, "mobile_kds": true, "table_service": true, "prescription_check": false, "variant_matrix": true, "wholesale_pricing": false},
				RolePermissions:     map[string][]string{"manager": {"inventory:update", "restaurant:update", "reports:view"}, "cashier": {"pos:create", "customers:view"}},
				PinnedShortcuts:     []string{"pos_dashboard", "inventory_counts", "restaurant_catalog", "purchase_orders"},
				LabelOverrides:      map[string]string{"restaurant_catalog": "Cafe Menu"},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
	ProfileHybridWarehouseRetailClothing: {
		Code:        ProfileHybridWarehouseRetailClothing,
		Label:       "Hybrid Warehouse + Retail + Online Clothing",
		Description: "Omnichannel clothing brand with central warehouse, retail POS, size/color variant matrix, headless online storefront, and ZATCA.",
		ModuleCodes: []string{
			"dashboard", "organizations", "stores", "pos", "cashiers",
			"products", "inventory", "customers", "suppliers", "purchasing",
			"zatca", "promotions", "sales", "accounting", "reports",
			"admin", "notifications", "settings", "crm",
		},
		StoreTypes:          []string{"warehouse", "retail", "clothing"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/retail"},
		PinnedShortcuts:     []string{"pos_dashboard", "products", "inventory_overview", "purchase_orders"},
		LabelOverrides:      map[string]string{"products": "Collections & Styles"},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL"}, OrderModes: []string{"pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": true},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/retail"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "velvet-iris",
				ThemeTokens:         map[string]string{"--brand-primary": "#6d28d9", "--brand-accent": "#ec4899", "--sidebar-bg": "#1a1030", "--surface-tint": "#faf5ff"},
				PrimaryLanguage:     "en",
				SupportedLanguages:  []string{"en", "ar"},
				TextDirection:       "ltr",
				DefaultLocale:       "en-US",
				DefaultCurrency:     "SAR",
				FeatureFlags:        map[string]bool{"offline_sync": true, "mobile_kds": false, "table_service": false, "prescription_check": false, "variant_matrix": true, "wholesale_pricing": false},
				RolePermissions:     map[string][]string{"manager": {"inventory:update", "products:update", "reports:view"}, "warehouse": {"inventory:update", "purchasing:view"}},
				PinnedShortcuts:     []string{"pos_dashboard", "products", "inventory_overview", "purchase_orders"},
				LabelOverrides:      map[string]string{"products": "Collections & Styles"},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
	ProfileSMERetail: {
		Code:        ProfileSMERetail,
		Label:       "SME Retail (Nembus Lite)",
		Description: "Task-driven Nembus Lite Retail SME catalog for mini-marts, groceries, and shops with Quick Bill, Customers (Credit/Udhaar) tab, Stock, and ZATCA.",
		ModuleCodes: []string{
			"dashboard", "stores", "pos", "cashiers", "products", "inventory",
			"customers", "suppliers", "purchasing", "reports", "notifications", "settings",
		},
		StoreTypes:          []string{"retail"},
		ExcludeMenus:        []string{"admin_dashboard"},
		ExcludeSubmenus:     []string{"add_membership_offer", "pos_zatca_documents"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/retail"},
		PinnedShortcuts:     []string{"pos_dashboard", "customers", "inventory_counts"},
		LabelOverrides: map[string]string{
			"inventory_products": "My Items",
			"inventory_counts":   "Check & Fix Stock",
			"customers":          "Customers (Who Owes Me)",
		},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL"}, OrderModes: []string{"pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true, SupportsDineIn: false,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": true},
			"sme_catalog":  SMEGoldenCatalogRetail(),
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile/retail"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "nembus-lite-retail",
				ThemeTokens: map[string]string{
					"--brand-primary":      "#009689",
					"--brand-accent":       "#10b981",
					"--sidebar-bg":         "#0f172b",
					"--surface-tint":       "#f5f6f8",
					"--color-surface":      "#ffffff",
					"--color-border":       "#e5e7eb",
					"--color-success":      "#10b981",
					"--color-warning":      "#f79009",
					"--color-danger":       "#ea2929",
					"--color-bill-printed": "#7c3aed",
					"--color-whatsapp":     "#16a34a",
				},
				PrimaryLanguage:    "en",
				SupportedLanguages: []string{"en", "ar"},
				TextDirection:      "ltr",
				DefaultLocale:      "en-US",
				DefaultCurrency:    "SAR",
				FeatureFlags: map[string]bool{
					"offline_sync":         false,
					"table_service":        false,
					"mobile_kds":           false,
					"customers_tab":        true,
					"whatsapp_receipts":    true,
					"owner_pin_override":   true,
					"progressive_add_item": true,
					"undo_snackbar":        true,
					"zatca":                true,
					"multi_branch":         false,
					"batch_expiry":         false,
					"sap_sync":             false,
				},
				RolePermissions: map[string][]string{
					"manager": {"inventory:update", "reports:view", "pos:update", "customers:update"},
					"cashier": {"pos:create", "customers:view"},
				},
				PinnedShortcuts: []string{"pos_dashboard", "customers", "inventory_counts"},
				LabelOverrides: map[string]string{
					"inventory_products": "My Items",
					"inventory_counts":   "Check & Fix Stock",
					"customers":          "Customers (Who Owes Me)",
				},
				ExcludeMenus:       []string{"admin_dashboard"},
				ExcludeSubmenus:    []string{"add_membership_offer", "pos_zatca_documents"},
				AllowTenantToggle:  true,
				AllowTenantReorder: true,
				AllowTenantRename:  true,
			},
		},
	},
	ProfileSMECafe: {
		Code:        ProfileSMECafe,
		Label:       "SME Cafe & Restaurant (Nembus Lite)",
		Description: "Task-driven Nembus Lite Cafe & Restaurant SME catalog with Quick Bill, Orders & Tables, Kitchen Screen (KDS), Menu & Modifiers, Spoilage, Stock, and ZATCA.",
		ModuleCodes: []string{
			"dashboard", "stores", "pos", "cashiers", "products", "inventory",
			"customers", "suppliers", "purchasing", "restaurant", "reports", "notifications", "settings",
		},
		StoreTypes:          []string{"coffee_shop", "restaurant"},
		ExcludeMenus:        []string{"admin_dashboard"},
		ExcludeSubmenus:     []string{"add_membership_offer", "pos_zatca_documents"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard/restaurant-menu", SurfaceMobile: "/mobile/restaurant"},
		PinnedShortcuts:     []string{"pos_dashboard", "restaurant_dining", "inventory_counts", "customers"},
		LabelOverrides: map[string]string{
			"inventory_products": "My Items",
			"inventory_counts":   "Check & Fix Stock",
			"restaurant_catalog": "Menu & Modifiers",
			"restaurant_dining":  "Orders & Tables",
		},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL"}, OrderModes: []string{"dine_in", "pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true, SupportsDineIn: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": true},
			"sme_catalog":  SMEGoldenCatalogCafe(),
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard/restaurant-menu", SurfaceMobile: "/mobile/restaurant"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "nembus-lite-cafe",
				ThemeTokens: map[string]string{
					"--brand-primary":      "#d97706",
					"--brand-accent":       "#10b981",
					"--sidebar-bg":         "#18181b",
					"--surface-tint":       "#fafaf9",
					"--color-surface":      "#ffffff",
					"--color-border":       "#e7e5e4",
					"--color-success":      "#10b981",
					"--color-warning":      "#f79009",
					"--color-danger":       "#ea2929",
					"--color-bill-printed": "#7c3aed",
					"--color-whatsapp":     "#16a34a",
				},
				PrimaryLanguage:    "en",
				SupportedLanguages: []string{"en", "ar"},
				TextDirection:      "ltr",
				DefaultLocale:      "en-US",
				DefaultCurrency:    "SAR",
				FeatureFlags: map[string]bool{
					"offline_sync":         false,
					"table_service":        true,
					"mobile_kds":           true,
					"customers_tab":        false,
					"whatsapp_receipts":    true,
					"owner_pin_override":   true,
					"progressive_add_item": true,
					"undo_snackbar":        true,
					"zatca":                true,
					"multi_branch":         false,
					"batch_expiry":         false,
					"sap_sync":             false,
				},
				RolePermissions: map[string][]string{
					"manager": {"inventory:update", "reports:view", "restaurant:update", "pos:update"},
					"cashier": {"pos:create", "customers:view"},
				},
				PinnedShortcuts: []string{"pos_dashboard", "restaurant_dining", "inventory_counts", "customers"},
				LabelOverrides: map[string]string{
					"inventory_products": "My Items",
					"inventory_counts":   "Check & Fix Stock",
					"restaurant_catalog": "Menu & Modifiers",
					"restaurant_dining":  "Orders & Tables",
				},
				ExcludeMenus:       []string{"admin_dashboard"},
				ExcludeSubmenus:    []string{"add_membership_offer", "pos_zatca_documents"},
				AllowTenantToggle:  true,
				AllowTenantReorder: true,
				AllowTenantRename:  true,
			},
		},
	},
	ProfileApparelBespokeAtelier: {
		Code:        ProfileApparelBespokeAtelier,
		Label:       "Apparel / Bespoke Atelier",
		Description: "Tailoring and made-to-measure atelier with work orders, fabric allocation, karigar workflow, and quality finishing.",
		ModuleCodes: []string{
			"dashboard", "stores", "pos", "cashiers", "products", "inventory",
			"customers", "suppliers", "purchasing", "sales", "accounting",
			"notifications", "settings", "manufacturing_specs",
		},
		StoreTypes:          []string{"retail", "warehouse", "online"},
		ExcludeMenus:        []string{"admin_dashboard"},
		ExcludeSubmenus:     []string{"add_membership_offer", "pos_zatca_documents"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile"},
		PinnedShortcuts:     []string{"pos_dashboard", "inventory_counts", "work_orders"},
		LabelOverrides: map[string]string{
			"inventory_products":   "Garments",
			"inventory_counts":     "Check & Fix Stock",
			"product_brands":       "Labels",
			"products_uom":         "Size & fit",
		},
		StorefrontCapabilities: StorefrontCapabilities{
			Enabled: true, CatalogRead: true,
			PriceLists: []string{"RETAIL"}, OrderModes: []string{"pickup", "delivery"},
			SupportsPickup: true, SupportsDelivery: true,
		},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": false},
			"sme_catalog":    SMEGoldenCatalogAtelier(),
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard", SurfaceMobile: "/mobile"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "atelier-plum",
				ThemeTokens: map[string]string{
					"--brand-primary":      "#a78bfa",
					"--brand-accent":       "#c4b5fd",
					"--sidebar-bg":         "#1e293b",
					"--surface-tint":       "#f8fafc",
					"--color-surface":      "#f1f5f9",
					"--color-border":       "#e2e8f0",
					"--color-success":      "#10b981",
					"--color-warning":      "#f79009",
					"--color-danger":       "#ea2929",
					"--color-bill-printed": "#a78bfa",
					"--color-whatsapp":     "#16a34a",
				},
				PrimaryLanguage:    "en",
				SupportedLanguages: []string{"en", "ar"},
				TextDirection:      "ltr",
				DefaultLocale:      "en-US",
				DefaultCurrency:    "SAR",
				FeatureFlags: map[string]bool{
					"offline_sync":         false,
					"table_service":        false,
					"mobile_kds":           false,
					"customers_tab":        true,
					"whatsapp_receipts":    true,
					"owner_pin_override":   true,
					"progressive_add_item": true,
					"azuza":                false,
					"multi_branch":         false,
					"batch_expiry":         false,
					"spec_approval":        true,
					"work_order_management": true,
				},
				RolePermissions: map[string][]string{
					"manager": {"inventory:update", "reports:view", "pos:update", "customers:update", "manufacturing_specs:view", "work_order_management"},
					"cashier": {"pos:create", "customers:view"},
					"karigar": {"work_order_management", "spec_approval"},
				},
				PinnedShortcuts: []string{"pos_dashboard", "inventory_counts", "work_orders"},
				LabelOverrides: map[string]string{
					"inventory_products":   "Garments",
					"inventory_counts":     "Check & Fix Stock",
					"product_brands":       "Labels",
					"products_uom":         "Size & fit",
				},
				AllowTenantToggle:  true,
				AllowTenantReorder: true,
				AllowTenantRename:  true,
			},
		},
	},
}

// init keeps user and role administration available in every tenant profile.
// Profile module lists remain tailored for all other modules.
func init() {
	for code, profile := range Profiles {
		if hasModuleCode(profile.ModuleCodes, "users") {
			continue
		}
		moduleCodes := append([]string(nil), profile.ModuleCodes...)
		insertAt := 0
		for i, moduleCode := range moduleCodes {
			if moduleCode == "dashboard" {
				insertAt = i + 1
				break
			}
		}
		moduleCodes = append(moduleCodes, "")
		copy(moduleCodes[insertAt+1:], moduleCodes[insertAt:])
		moduleCodes[insertAt] = "users"
		profile.ModuleCodes = moduleCodes
		Profiles[code] = profile
	}
}

func hasModuleCode(codes []string, want string) bool {
	for _, code := range codes {
		if code == want {
			return true
		}
	}
	return false
}

func ProfileByCode(code ProfileCode) (Profile, bool) {
	p, ok := Profiles[code]
	return p, ok
}

// OrderedProfileCodes returns the canonical order of the 6 published v1
// catalogues (2 generalized enterprise + 2 specialized hybrid + 2 specialized
// SME Nembus Lite catalogues) used by publish, seed packs, and the Master
// Catalog Studio. Legacy profile codes remain in Profiles for backwards-compatible
// lookup by existing tenants.
func OrderedProfileCodes() []ProfileCode {
	return []ProfileCode{
		ProfileSaudiaFullEnterprise,
		ProfileCafeRestaurantEnterprise,
		ProfileHybridRetailWarehouseCafe,
		ProfileHybridWarehouseRetailClothing,
		ProfileSMERetail,
		ProfileSMECafe,
		ProfileApparelBespokeAtelier,
	}
}

func ModuleCodeSet(profile ProfileCode) map[string]struct{} {
	p, ok := Profiles[profile]
	if !ok {
		return nil
	}
	out := make(map[string]struct{}, len(p.ModuleCodes))
	for _, c := range p.ModuleCodes {
		out[c] = struct{}{}
	}
	return out
}

// hasModule reports whether the profile enables the given golden module code.
// Domain defaults derive vertical behaviour from this instead of hardcoded
// profile lists so new v6 profiles inherit correct defaults automatically.
func hasModule(profile ProfileCode, moduleCode string) bool {
	_, ok := ModuleCodeSet(profile)[moduleCode]
	return ok
}

// UICustomization returns the typed profile UI customisation envelope, falling
// back to the Profile's top-level customisation fields when Metadata is absent.
func UICustomization(profile ProfileCode) (ProfileUICustomization, bool) {
	p, ok := Profiles[profile]
	if !ok {
		return ProfileUICustomization{}, false
	}
	if p.Metadata != nil {
		if v, ok := p.Metadata["ui_customization"]; ok {
			if ui, ok := v.(ProfileUICustomization); ok {
				return ui, true
			}
		}
	}
	return ProfileUICustomization{
		EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS, SurfaceMobile},
		DefaultLandingRoute: p.DefaultLandingRoute,
		PinnedShortcuts:     p.PinnedShortcuts,
		LabelOverrides:      p.LabelOverrides,
		ExcludeMenus:        p.ExcludeMenus,
		ExcludeSubmenus:     p.ExcludeSubmenus,
		AllowTenantToggle:   true,
		AllowTenantReorder:  true,
		AllowTenantRename:   true,
	}, true
}

// SurfaceMatches reports whether a catalog node tagged with node is visible on
// the requested surface. Untagged nodes are shared by every surface.
func SurfaceMatches(node, want Surface) bool {
	if want == "" || want == SurfaceBoth {
		return true
	}
	return node == "" || node == SurfaceBoth || node == want
}

func excluded(code, moduleCode string, set map[string]struct{}) bool {
	if len(set) == 0 {
		return false
	}
	if _, ok := set[code]; ok {
		return true
	}
	_, ok := set[moduleCode+"."+code]
	return ok
}

func stringSet(list []string) map[string]struct{} {
	if len(list) == 0 {
		return nil
	}
	out := make(map[string]struct{}, len(list))
	for _, s := range list {
		out[s] = struct{}{}
	}
	return out
}

// FilterModuleForProfile returns a copy of m with menus/submenus removed when
// they match the profile's ExcludeMenus / ExcludeSubmenus. Surface tags are
// preserved (no surface filtering) so provisioning can seed one navigation
// tree that both the back-office and POS UIs read.
func FilterModuleForProfile(m GoldenModule, p Profile) GoldenModule {
	exMenus := stringSet(p.ExcludeMenus)
	exSubs := stringSet(p.ExcludeSubmenus)
	if len(exMenus) == 0 && len(exSubs) == 0 {
		return m
	}
	fm := m
	fm.Menus = nil
	for _, mu := range m.Menus {
		if excluded(mu.Code, m.Code, exMenus) {
			continue
		}
		menuCopy := mu
		menuCopy.Submenus = nil
		for _, sm := range mu.Submenus {
			if excluded(sm.Code, m.Code, exSubs) {
				continue
			}
			menuCopy.Submenus = append(menuCopy.Submenus, sm)
		}
		fm.Menus = append(fm.Menus, menuCopy)
	}
	return fm
}

// FilterGolden returns modules (and nested menus/submenus) enabled for the
// profile, honouring ExcludeMenus / ExcludeSubmenus and Surface tags.
func FilterGolden(profile ProfileCode) []GoldenModule {
	return FilterGoldenSurface(profile, SurfaceBoth)
}

// FilterGoldenSurface returns the profile slice for one surface
// (SurfaceBackOffice or SurfacePOS), applying profile exclusions and surface
// tags so each UI renders a tailored, fully reachable navigation tree.
func FilterGoldenSurface(profile ProfileCode, want Surface) []GoldenModule {
	p, ok := Profiles[profile]
	if !ok {
		return nil
	}
	allowed := ModuleCodeSet(profile)
	if len(allowed) == 0 {
		return nil
	}
	exMenus := stringSet(p.ExcludeMenus)
	exSubs := stringSet(p.ExcludeSubmenus)
	var out []GoldenModule
	for _, m := range GoldenCatalog() {
		if _, ok := allowed[m.Code]; !ok {
			continue
		}
		if !SurfaceMatches(m.Surface, want) {
			continue
		}
		fm := m
		fm.Menus = nil
		for _, mu := range m.Menus {
			if !SurfaceMatches(mu.Surface, want) || excluded(mu.Code, m.Code, exMenus) {
				continue
			}
			menuCopy := mu
			menuCopy.Submenus = nil
			for _, sm := range mu.Submenus {
				if !SurfaceMatches(sm.Surface, want) || excluded(sm.Code, m.Code, exSubs) {
					continue
				}
				menuCopy.Submenus = append(menuCopy.Submenus, sm)
			}
			fm.Menus = append(fm.Menus, menuCopy)
		}
		out = append(out, fm)
	}
	return out
}
