package tenantcatalog

// ProfileCode selects a subset of the golden navigation catalog for a new tenant.
type ProfileCode string

const (
	ProfileRetail     ProfileCode = "retail"
	ProfileCoffee     ProfileCode = "coffee_shop"
	ProfileWholesale  ProfileCode = "wholesale"
	ProfileEnterprise ProfileCode = "enterprise"
)

// GoldenModule is one navigable module in the master superset catalog.
type GoldenModule struct {
	Code        string
	Name        string
	Description string
	Icon        string
	Order       int
	Menus       []GoldenMenu
}

type GoldenMenu struct {
	Code      string
	Name      string
	RoutePath string
	Icon      string
	Order     int
	Submenus  []GoldenSubmenu
}

type GoldenSubmenu struct {
	Code      string
	Name      string
	RoutePath string
	Icon      string
	Order     int
}

// Profile returns enabled module codes and integration flags for a tenant preset.
type Profile struct {
	Code        ProfileCode
	Label       string
	Description string
	ModuleCodes []string
	StoreTypes  []string
	Metadata    map[string]any
}