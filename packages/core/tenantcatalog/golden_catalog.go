package tenantcatalog

// GoldenCatalog is the master superset of navigable modules aligned with
// apps/frontend dashboard-layout and feature lazy routes.
func GoldenCatalog() []GoldenModule {
	return []GoldenModule{
		modDashboard(),
		modTenants(),
		modOrganizations(),
		modUsers(),
		modStores(),
		modPOS(),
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
		modSettings(),
	}
}

func modDashboard() GoldenModule {
	return GoldenModule{
		Code: "dashboard", Name: "Dashboard", Description: "Overview and analytics", Icon: "dashboard", Order: 1,
		Menus: []GoldenMenu{
			{Code: "dashboard_home", Name: "Overview", RoutePath: "/dashboard", Icon: "home", Order: 1},
		},
	}
}

func modTenants() GoldenModule {
	return GoldenModule{
		Code: "tenants", Name: "Tenant management", Icon: "building", Order: 2, MasterOnly: true,
		Menus: []GoldenMenu{
			{Code: "tenant_list", Name: "Tenants", RoutePath: "/admin/tenants/list", Icon: "list", Order: 1,
				Submenus: []GoldenSubmenu{
					{Code: "add_tenant", Name: "Onboard tenant", RoutePath: "/admin/tenants/new", Icon: "plus", Order: 2},
				},
			},
		},
	}
}

func modOrganizations() GoldenModule {
	return GoldenModule{
		Code: "organizations", Name: "Organizations", Icon: "briefcase", Order: 3,
		Menus: []GoldenMenu{
			{Code: "org_list", Name: "Organizations", RoutePath: "/admin/organizations/list", Icon: "briefcase", Order: 1},
		},
	}
}

func modUsers() GoldenModule {
	return GoldenModule{
		Code: "users", Name: "Users & roles", Icon: "users", Order: 4,
		Menus: []GoldenMenu{
			{Code: "user_list", Name: "Users", RoutePath: "/admin/users/list", Icon: "users", Order: 1},
			{Code: "role_list", Name: "Roles", RoutePath: "/admin/roles/list", Icon: "shield", Order: 2},
		},
	}
}

func modStores() GoldenModule {
	return GoldenModule{
		Code: "stores", Name: "Stores", Icon: "store", Order: 5,
		Menus: []GoldenMenu{
			{Code: "store_list", Name: "Stores", RoutePath: "/stores/list", Icon: "store", Order: 1},
		},
	}
}

func modPOS() GoldenModule {
	return GoldenModule{
		Code: "pos", Name: "Point of sale", Icon: "shopping-cart", Order: 6,
		Menus: []GoldenMenu{
			{Code: "pos_home", Name: "POS", RoutePath: "/pos", Icon: "shopping-cart", Order: 1},
			{Code: "pos_dashboard", Name: "POS dashboard", RoutePath: "/pos-dashboard", Icon: "monitor", Order: 2},
		},
	}
}

func modCashiers() GoldenModule {
	return GoldenModule{
		Code: "cashiers", Name: "Cashiers", Icon: "user-check", Order: 7,
		Menus: []GoldenMenu{
			{Code: "cashiers", Name: "Cashiers", RoutePath: "/cashiers", Icon: "user-check", Order: 1},
		},
	}
}

func modProducts() GoldenModule {
	return GoldenModule{
		Code: "products", Name: "Products", Icon: "box", Order: 8,
		Menus: []GoldenMenu{
			{Code: "products", Name: "Catalog", RoutePath: "/products", Icon: "box", Order: 1},
		},
	}
}

func modInventory() GoldenModule {
	return GoldenModule{
		Code: "inventory", Name: "Inventory", Icon: "package", Order: 9,
		Menus: []GoldenMenu{
			{Code: "inventory_home", Name: "Inventory", RoutePath: "/inventory", Icon: "package", Order: 1,
				Submenus: []GoldenSubmenu{
					{Code: "stock_levels", Name: "Stock levels", RoutePath: "/inventory/overview/levels", Icon: "layers", Order: 1},
				},
			},
		},
	}
}

func modCustomers() GoldenModule {
	return GoldenModule{
		Code: "customers", Name: "Customers", Icon: "user-circle", Order: 10,
		Menus: []GoldenMenu{
			{Code: "customers", Name: "Customers", RoutePath: "/customers", Icon: "user-circle", Order: 1},
		},
	}
}

func modSuppliers() GoldenModule {
	return GoldenModule{
		Code: "suppliers", Name: "Suppliers", Icon: "truck", Order: 11,
		Menus: []GoldenMenu{
			{Code: "suppliers", Name: "Suppliers", RoutePath: "/suppliers", Icon: "truck", Order: 1},
		},
	}
}

func modPurchasing() GoldenModule {
	return GoldenModule{
		Code: "purchasing", Name: "Purchasing", Icon: "file-text", Order: 12,
		Menus: []GoldenMenu{
			{Code: "purchasing", Name: "Purchasing", RoutePath: "/purchasing", Icon: "file-text", Order: 1},
			{Code: "purchase_orders", Name: "Purchase orders", RoutePath: "/purchase-orders", Icon: "file-text", Order: 2},
		},
	}
}

func modWholesale() GoldenModule {
	return GoldenModule{
		Code: "wholesale", Name: "Wholesale", Icon: "truck", Order: 13,
		Menus: []GoldenMenu{
			{Code: "wholesale", Name: "Wholesale", RoutePath: "/wholesale", Icon: "truck", Order: 1},
		},
	}
}

func modRestaurant() GoldenModule {
	return GoldenModule{
		Code: "restaurant", Name: "Restaurant", Icon: "utensils", Order: 14,
		Menus: []GoldenMenu{
			{Code: "restaurant", Name: "Restaurant", RoutePath: "/restaurant", Icon: "utensils", Order: 1},
		},
	}
}

func modZatca() GoldenModule {
	return GoldenModule{
		Code: "zatca", Name: "ZATCA e-invoicing", Icon: "file-invoice", Order: 15,
		Menus: []GoldenMenu{
			{Code: "zatca", Name: "ZATCA", RoutePath: "/zatca", Icon: "file-invoice", Order: 1},
		},
	}
}

func modAccounting() GoldenModule {
	return GoldenModule{
		Code: "accounting", Name: "Accounting", Description: "Chart of Accounts, Journal Entries, Trial Balance, and GL Mappings", Icon: "book", Order: 16,
		Menus: []GoldenMenu{
			{Code: "chart_of_accounts", Name: "Chart of Accounts", RoutePath: "/accounting/chart-of-accounts", Icon: "list", Order: 1},
			{Code: "journal_entries", Name: "Journal Entries", RoutePath: "/accounting/journal-entries", Icon: "file-text", Order: 2},
			{Code: "trial_balance", Name: "Trial Balance", RoutePath: "/accounting/trial-balance", Icon: "scale", Order: 3},
			{Code: "gl_mappings", Name: "GL Mappings", RoutePath: "/accounting/gl-mappings", Icon: "git-merge", Order: 4},
		},
	}
}

func modReports() GoldenModule {
	return GoldenModule{
		Code: "reports", Name: "Reports", Icon: "bar-chart", Order: 16,
		Menus: []GoldenMenu{
			{Code: "reports", Name: "Reports", RoutePath: "/reports", Icon: "bar-chart", Order: 1},
		},
	}
}

func modAdmin() GoldenModule {
	return GoldenModule{
		Code: "admin", Name: "Administration", Icon: "settings", Order: 17,
		Menus: []GoldenMenu{
			{Code: "ui_modules", Name: "UI modules", RoutePath: "/admin/ui-modules", Icon: "layout", Order: 1},
			{Code: "audit_logs", Name: "Audit logs", RoutePath: "/admin/audit-logs", Icon: "file-text", Order: 2},
			{Code: "org_policies", Name: "Organization policies", RoutePath: "/admin/policies", Icon: "sliders", Order: 3},
		},
	}
}

func modSettings() GoldenModule {
	return GoldenModule{
		Code: "settings", Name: "Settings", Icon: "settings", Order: 18,
		Menus: []GoldenMenu{
			{Code: "settings", Name: "Settings", RoutePath: "/settings", Icon: "settings", Order: 1},
		},
	}
}