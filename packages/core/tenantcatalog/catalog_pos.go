package tenantcatalog

func modPos() GoldenModule {
	return GoldenModule{
		Code: "pos", Name: "Point of sale", Description: "POS terminal, transactions, invoices and cash collection", Icon: "shopping-cart", Order: 6,
		Surface: "both",
		Menus: []GoldenMenu{
			{Code: "pos_dashboard", Name: "POS dashboard", RoutePath: "/pos-dashboard", Icon: "monitor", Order: 1, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "pos_pos", Name: "POS home", RoutePath: "/pos-dashboard/pos", Icon: "home", Order: 1, Surface: "both"},
					{Code: "pos_checkout", Name: "Checkout", RoutePath: "/pos-dashboard/checkout", Icon: "credit-card", Order: 2, Surface: "both"},
					{Code: "pos_items_grid", Name: "Items grid", RoutePath: "/pos-dashboard/items-grid", Icon: "grid", Order: 3, Surface: "both"},
					{Code: "pos_items_list", Name: "Items list", RoutePath: "/pos-dashboard/items-list", Icon: "list", Order: 4, Surface: "both"},
					{Code: "pos_bills", Name: "Bills", RoutePath: "/pos-dashboard/bills", Icon: "receipt", Order: 5, Surface: "both"},
					{Code: "pos_cashcollection", Name: "Cash collection", RoutePath: "/pos-dashboard/cashcollection", Icon: "banknote", Order: 6, Surface: "both"},
					{Code: "pos_fingerprint", Name: "Fingerprint", RoutePath: "/pos-dashboard/fingerprint", Icon: "fingerprint", Order: 7, Surface: "both"},
					{Code: "pos_zatca_documents", Name: "ZATCA documents", RoutePath: "/pos-dashboard/zatca-documents", Icon: "file-invoice", Order: 8, Surface: "both"},
					{Code: "pos_customers", Name: "POS customers", RoutePath: "/pos-dashboard/customers", Icon: "user-circle", Order: 9, Surface: "both"},
					{Code: "pos_customer_history", Name: "Customer history", RoutePath: "/pos-dashboard/customers/history", Icon: "history", Order: 10, Surface: "both"},
					{Code: "pos_customer_new", Name: "New customer", RoutePath: "/pos-dashboard/customers/new", Icon: "plus", Order: 11, Surface: "both"},
					{Code: "pos_sessions_active", Name: "Active sessions", RoutePath: "/pos-dashboard/sessions/active", Icon: "clock", Order: 12, Surface: "both"},
					{Code: "pos_sessions_history", Name: "Session history", RoutePath: "/pos-dashboard/sessions/history", Icon: "history", Order: 13, Surface: "both"},
				},
			},
			{Code: "pos_home", Name: "POS home", RoutePath: "/pos-dashboard/pos", Icon: "shopping-cart", Order: 2, Surface: "both"},
			{Code: "pos_terminals", Name: "Terminals", RoutePath: "/pos/terminals/list", Icon: "monitor", Order: 3, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "add_terminal", Name: "Add terminal", RoutePath: "/pos/terminals/new", Icon: "plus", Order: 1, Surface: "both"},
				},
			},
			{Code: "pos_transactions", Name: "Transactions", RoutePath: "/pos/transactions/list", Icon: "receipt", Order: 4, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "new_transaction", Name: "New transaction", RoutePath: "/pos/transactions/new", Icon: "plus", Order: 1, Surface: "both"},
					{Code: "void_transaction", Name: "Void transaction", RoutePath: "/pos/transactions/void", Icon: "x-circle", Order: 2, Surface: "both"},
				},
			},
			{Code: "pos_invoices", Name: "Invoices", RoutePath: "/pos/invoices/list", Icon: "file-text", Order: 5, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "create_invoice", Name: "Create invoice", RoutePath: "/pos/invoices/create", Icon: "plus", Order: 1, Surface: "both"},
				},
			},
			{Code: "pos_reports", Name: "POS reports", RoutePath: "/pos/reports/daily", Icon: "bar-chart", Order: 6, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "cashier_report", Name: "Cashier report", RoutePath: "/pos/reports/cashier", Icon: "users", Order: 1, Surface: "both"},
				},
			},
			{Code: "cash_collection", Name: "Cash collection", RoutePath: "/cash-collection", Icon: "banknote", Order: 7, Surface: "both",
				Submenus: []GoldenSubmenu{
					{Code: "cash_detail", Name: "Cash detail", RoutePath: "/cash-collection/cash-detail/:id", Icon: "file-text", Order: 1, Surface: "both", HiddenInNav: true},
				},
			},
			{Code: "order_receipt", Name: "Order receipt", RoutePath: "/order-receipt", Icon: "receipt", Order: 8, Surface: "pos"},
			{Code: "customer_display", Name: "Customer display", RoutePath: "/customer-display", Icon: "monitor", Order: 9, Surface: "pos"},
			{Code: "mobile_workspaces", Name: "Mobile workspaces", RoutePath: "/mobile", Icon: "smartphone", Order: 10, Surface: "mobile",
				Submenus: []GoldenSubmenu{
					{Code: "mobile_retail", Name: "Mobile retail", RoutePath: "/mobile/retail", Icon: "shopping-bag", Order: 1, Surface: "mobile"},
					{Code: "mobile_restaurant", Name: "Mobile restaurant", RoutePath: "/mobile/restaurant", Icon: "utensils", Order: 2, Surface: "mobile"},
					{Code: "mobile_kds", Name: "Mobile KDS", RoutePath: "/mobile/kds", Icon: "chef-hat", Order: 3, Surface: "mobile"},
					{Code: "mobile_sessions", Name: "Mobile sessions", RoutePath: "/mobile/sessions", Icon: "clock", Order: 4, Surface: "mobile"},
					{Code: "mobile_stock_counts", Name: "Mobile stock counts", RoutePath: "/mobile/stock-counts", Icon: "clipboard-list", Order: 5, Surface: "mobile"},
				},
			},
		},
	}
}
