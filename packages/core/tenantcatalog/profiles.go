package tenantcatalog

// Profiles maps preset codes to module subsets of the golden catalog.
var Profiles = map[ProfileCode]Profile{
	ProfileRetail: {
		Code:        ProfileRetail,
		Label:       "Retail store",
		Description: "Single or multi-store retail POS with inventory and customers.",
		ModuleCodes: []string{
			"dashboard", "stores", "pos", "cashiers", "products", "inventory",
			"customers", "accounting", "reports", "settings",
		},
		StoreTypes: []string{"retail"},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": false},
		},
	},
	ProfileCoffee: {
		Code:        ProfileCoffee,
		Label:       "Coffee / restaurant",
		Description: "Cafe or restaurant with kitchen, menus, and POS.",
		ModuleCodes: []string{
			"dashboard", "stores", "pos", "cashiers", "products", "inventory",
			"customers", "restaurant", "accounting", "reports", "settings",
		},
		StoreTypes: []string{"restaurant", "coffee_shop"},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": false, "zatca": false},
		},
	},
	ProfileWholesale: {
		Code:        ProfileWholesale,
		Label:       "Wholesale & distribution",
		Description: "Wholesale, purchasing, suppliers, and warehouse stores.",
		ModuleCodes: []string{
			"dashboard", "organizations", "stores", "pos", "products", "inventory",
			"customers", "suppliers", "purchasing", "wholesale", "accounting", "reports", "settings",
		},
		StoreTypes: []string{"wholesale", "warehouse"},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": true, "zatca": false},
		},
	},
	ProfileEnterprise: {
		Code:        ProfileEnterprise,
		Label:       "Enterprise (full cloud)",
		Description: "Full module set including admin, ZATCA, and tenant management.",
		ModuleCodes: []string{
			"dashboard", "organizations", "users", "stores", "pos", "cashiers",
			"products", "inventory", "customers", "suppliers", "purchasing", "wholesale",
			"restaurant", "zatca", "accounting", "reports", "admin", "settings",
		},
		StoreTypes: []string{"retail", "restaurant", "coffee_shop", "wholesale", "warehouse"},
		Metadata: map[string]any{
			"integrations": map[string]bool{"sap": true, "zatca": true},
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

// FilterGolden returns modules (and nested menus) enabled for the profile.
func FilterGolden(profile ProfileCode) []GoldenModule {
	allowed := ModuleCodeSet(profile)
	if len(allowed) == 0 {
		return nil
	}
	var out []GoldenModule
	for _, m := range GoldenCatalog() {
		if _, ok := allowed[m.Code]; !ok {
			continue
		}
		out = append(out, m)
	}
	return out
}