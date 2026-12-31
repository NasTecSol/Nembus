package tenantcatalog

// VerticalProfiles returns vertical profile definitions decoupled from
// LocalePack and IntegrationPack. ModuleCodes mirror the existing Profile
// module set; CoAOverlay contains additive accounts attached to standard
// parent system_role_key.
func VerticalProfiles() map[ProfileCode]VerticalProfile {
	out := make(map[ProfileCode]VerticalProfile, len(Profiles))
	for code, p := range Profiles {
		out[code] = VerticalProfile{
			Code:        code,
			Name:        p.Label,
			Description: p.Description,
			ModuleCodes: append([]string{}, p.ModuleCodes...),
			CoAOverlay:  verticalCoAOverlay(code),
		}
	}
	return out
}

func VerticalProfileByCode(code ProfileCode) (VerticalProfile, bool) {
	v, ok := VerticalProfiles()[code]
	return v, ok
}

// VerticalCoAOverlayFor returns the additive CoA overlay for a vertical code.
// Exposed for matrix tests and provisioning composition.
func VerticalCoAOverlayFor(code ProfileCode) []LocaleChartOfAccount {
	return verticalCoAOverlay(code)
}

// verticalCoAOverlay returns additive CoA accounts for a vertical. These
// attach to standard parent system_role_key accounts from the LocalePack.
func verticalCoAOverlay(code ProfileCode) []LocaleChartOfAccount {
	switch code {
	case ProfileRetail, ProfileRetailWholesale, ProfileHybridRetailWarehouseCafe, ProfileHybridWarehouseRetailClothing, ProfileSMERetail:
		return retailCoAOverlay()
	case ProfileWholesale:
		return wholesaleCoAOverlay()
	case ProfileRestaurant, ProfileCoffee, ProfileCafeRestaurantEnterprise, ProfileSMECafe:
		return restaurantCoAOverlay()
	case ProfileApparelBespokeAtelier:
		return manufacturingCoAOverlay()
	default:
		// Manufacturing / enterprise / general profiles.
		return manufacturingCoAOverlay()
	}
}

func retailCoAOverlay() []LocaleChartOfAccount {
	return []LocaleChartOfAccount{
		{Key: "ov.retail.inventory_retail", Code: "1201", Name: "Retail Inventory", Type: "asset", ParentSystemRoleKey: "inventory", SystemRoleKey: "inventory_retail"},
		{Key: "ov.retail.cogs_retail", Code: "5001", Name: "Retail COGS", Type: "expense", ParentSystemRoleKey: "cogs", SystemRoleKey: "cogs_retail"},
	}
}

func wholesaleCoAOverlay() []LocaleChartOfAccount {
	return []LocaleChartOfAccount{
		{Key: "ov.wholesale.inventory_wholesale", Code: "1202", Name: "Wholesale Inventory", Type: "asset", ParentSystemRoleKey: "inventory", SystemRoleKey: "inventory_wholesale"},
		{Key: "ov.wholesale.cogs_wholesale", Code: "5002", Name: "Wholesale COGS", Type: "expense", ParentSystemRoleKey: "cogs", SystemRoleKey: "cogs_wholesale"},
	}
}

func restaurantCoAOverlay() []LocaleChartOfAccount {
	return []LocaleChartOfAccount{
		{Key: "ov.restaurant.food_cost", Code: "5010", Name: "Food Cost", Type: "expense", ParentSystemRoleKey: "cogs", SystemRoleKey: "food_cost"},
		{Key: "ov.restaurant.spoilage", Code: "5011", Name: "Spoilage & Waste", Type: "expense", ParentSystemRoleKey: "cogs", SystemRoleKey: "spoilage"},
	}
}

func manufacturingCoAOverlay() []LocaleChartOfAccount {
	return []LocaleChartOfAccount{
		{Key: "ov.mfg.raw_materials", Code: "1210", Name: "Raw Materials Inventory", Type: "asset", ParentSystemRoleKey: "inventory", SystemRoleKey: "raw_materials_inventory"},
		{Key: "ov.mfg.wip", Code: "1211", Name: "Work In Progress", Type: "asset", ParentSystemRoleKey: "inventory", SystemRoleKey: "wip_inventory"},
		{Key: "ov.mfg.finished_goods", Code: "1212", Name: "Finished Goods Inventory", Type: "asset", ParentSystemRoleKey: "inventory", SystemRoleKey: "finished_goods_inventory"},
	}
}
