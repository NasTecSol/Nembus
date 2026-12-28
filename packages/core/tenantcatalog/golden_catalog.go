package tenantcatalog

// GoldenCatalog is the master superset of navigable modules aligned with
// apps/frontend Back-Office (cloud) and POS route trees (Catalog v4).
// Every RoutePath is validated against the live frontend route tree by route_parity_test.go.
func GoldenCatalog() []GoldenModule {
	return []GoldenModule{
		modDashboard(),
		modTenants(),
		modOrganizations(),
		modUsers(),
		modStores(),
		modPos(),
		modCashiers(),
		modProducts(),
		modInventory(),
		modCustomers(),
		modSuppliers(),
		modPurchasing(),
		modWholesale(),
		modRestaurant(),
		modZatca(),
		modAccounting(),
		modReports(),
		modAdmin(),
		modPromotions(),
		modSales(),
		modNotifications(),
		modSettings(),
		modManufacturingSpecs(),
		modStorefront(),
		modCRM(),
		modSAP(),
	}
}
