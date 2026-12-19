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
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard"},
		PinnedShortcuts:     []string{"pos_dashboard", "inventory_counts", "customers"},
		LabelOverrides:      map[string]string{"inventory_products": "Items"},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": false},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "slate-light",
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
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard/restaurant-menu"},
		PinnedShortcuts:     []string{"pos_dashboard", "restaurant_catalog", "restaurant_dining"},
		LabelOverrides:      map[string]string{"restaurant_catalog": "Menu", "inventory_products": "Ingredients"},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": false},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard/restaurant-menu"},
				SidebarDensity:      "comfortable",
				ThemePreset:         "slate-light",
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
			"accounting", "reports", "notifications", "settings",
		},
		StoreTypes:          []string{"wholesale", "warehouse"},
		ExcludeSubmenus:     []string{"pos_fingerprint"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard"},
		PinnedShortcuts:     []string{"purchase_orders", "customers", "inventory_overview"},
		LabelOverrides:      map[string]string{"customers": "Trade customers"},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": true, "zatca": false},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard", SurfacePOS: "/pos-dashboard"},
				SidebarDensity:      "compact",
				ThemePreset:         "slate-light",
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
			"admin", "notifications", "settings",
		},
		StoreTypes:          []string{"retail", "restaurant", "coffee_shop", "wholesale", "warehouse"},
		DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard/admin", SurfacePOS: "/pos-dashboard"},
		PinnedShortcuts:     []string{"admin_dashboard", "tenant_list", "zatca"},
		LabelOverrides:      map[string]string{},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": true, "zatca": true},
			"ui_customization": ProfileUICustomization{
				EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS},
				DefaultLandingRoute: map[Surface]string{SurfaceBackOffice: "/dashboard/admin", SurfacePOS: "/pos-dashboard"},
				SidebarDensity:      "compact",
				ThemePreset:         "slate-light",
				PinnedShortcuts:     []string{"admin_dashboard", "tenant_list", "zatca"},
				LabelOverrides:      map[string]string{},
				AllowTenantToggle:   true,
				AllowTenantReorder:  true,
				AllowTenantRename:   true,
			},
		},
	},
}

func ProfileByCode(code ProfileCode) (Profile, bool) {
	p, ok := Profiles[code]
	return p, ok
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
		EnabledSurfaces:     []Surface{SurfaceBackOffice, SurfacePOS},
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

func surfaceMatches(node, want Surface) bool {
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
		if !surfaceMatches(m.Surface, want) {
			continue
		}
		fm := m
		fm.Menus = nil
		for _, mu := range m.Menus {
			if !surfaceMatches(mu.Surface, want) || excluded(mu.Code, m.Code, exMenus) {
				continue
			}
			menuCopy := mu
			menuCopy.Submenus = nil
			for _, sm := range mu.Submenus {
				if !surfaceMatches(sm.Surface, want) || excluded(sm.Code, m.Code, exSubs) {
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
